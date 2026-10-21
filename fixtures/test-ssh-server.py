#!/usr/bin/env python3
"""
test-ssh-server.py -- loopback-only SSH/SFTP fixture server for the
remote-workspace-sync plugin E2E tests. Run it from a checkout of the plugin
repository (see fixtures/README.md).

Safety contract:
  * binds 127.0.0.1 (loopback) only, unless --allow-non-loopback is passed;
  * throwaway test credentials (default dsh / dsh-test), never real ones;
  * remote root defaults to fixtures/.state/remote-root, refused if it is a
    filesystem root or the current user's home directory;
  * SFTP is chrooted to --root: any path that resolves outside it is denied;
  * exec is a real subprocess and is NOT sandboxed -- run only for tests.

Start (first stdout line is one JSON object describing the listener):
  python fixtures/test-ssh-server.py --port 2222
Stop cleanly:
  write "quit\\n" to stdin, or send SIGINT/SIGTERM, or kill the printed pid.
  With --port 0 an ephemeral port is used and reported in the JSON line.
"""
from __future__ import annotations

import argparse
import base64
import errno
import functools
import hashlib
import hmac
import ipaddress
import json
import os
import posixpath
import re
import shutil
import signal
import socket
import stat as statmod
import subprocess
import sys
import threading
import time

try:
    import paramiko
except ImportError:  # pragma: no cover - environment problem, fail loudly
    print(
        json.dumps(
            {
                "event": "error",
                "message": "paramiko is not installed; run: python -m pip install paramiko",
            }
        ),
        flush=True,
    )
    raise SystemExit(2)

HERE = os.path.dirname(os.path.abspath(__file__))
STATE_DIR = os.path.join(HERE, ".state")
DEFAULT_ROOT = os.path.join(STATE_DIR, "remote-root")
DEFAULT_KEY_DIR = os.path.join(STATE_DIR, "host_keys")

EXIT_OK = 0
EXIT_USAGE = 2


def log(event: str, **fields) -> None:
    """Emit one JSON line on stdout (first line is the listening record)."""
    rec = {"event": event}
    rec.update(fields)
    print(json.dumps(rec, ensure_ascii=False), flush=True)


def die(message: str, code: int = EXIT_USAGE) -> "None":
    log("error", message=message)
    raise SystemExit(code)


def open_key_file(path: str) -> None:
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


# --------------------------------------------------------------------------
# host keys
# --------------------------------------------------------------------------
def key_fingerprint(key: paramiko.PKey) -> dict:
    blob = key.asbytes()
    digest = hashlib.sha256(blob).digest()
    return {
        "keyType": key.get_name(),
        "fingerprintSha256": "SHA256:" + base64.b64encode(digest).decode().rstrip("="),
        "fingerprintHex": digest.hex(),
    }


def write_public_key(path: str, key: paramiko.PKey) -> None:
    with open(path, "w", encoding="ascii") as fh:
        fh.write("{} {} dsh-fixture\n".format(key.get_name(), key.get_base64()))


def generate_host_key(path: str, key_type: str) -> paramiko.PKey:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    if key_type == "rsa":
        key = paramiko.RSAKey.generate(2048)
        key.write_private_key_file(path)
    elif key_type == "ecdsa":
        key = paramiko.ECDSAKey.generate(bits=256)
        key.write_private_key_file(path)
    elif key_type == "ed25519":
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

        priv = Ed25519PrivateKey.generate()
        pem = priv.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.OpenSSH,
            encryption_algorithm=serialization.NoEncryption(),
        )
        with open(path, "wb") as fh:
            fh.write(pem)
    else:  # pragma: no cover - argparse choices prevent this
        raise ValueError("unsupported key type: " + key_type)
    open_key_file(path)
    key = load_host_key(path)
    write_public_key(path + ".pub", key)
    return key


def load_host_key(path: str) -> paramiko.PKey:
    errors = []
    for cls in (paramiko.Ed25519Key, paramiko.ECDSAKey, paramiko.RSAKey):
        try:
            return cls.from_private_key_file(path)
        except Exception as exc:  # noqa: BLE001 - try the next key class
            errors.append("{}: {}".format(cls.__name__, exc))
    raise paramiko.SSHException(
        "cannot parse host key {}: {}".format(path, "; ".join(errors))
    )


def load_or_create_host_key(path: str, key_type: str) -> paramiko.PKey:
    if os.path.isfile(path):
        return load_host_key(path)
    log("generating_host_key", path=path, keyType=key_type)
    return generate_host_key(path, key_type)


def load_authorized_keys(paths) -> list:
    keys = []
    for path in paths:
        target = os.path.expanduser(path)
        try:
            if os.path.isdir(target):
                for name in sorted(os.listdir(target)):
                    if name.endswith(".pub"):
                        blob = paramiko.PublicBlob.from_file(os.path.join(target, name))
                        keys.append(
                            paramiko.PKey.from_type_string(blob.key_type, blob.key_blob)
                        )
                continue
            blob = paramiko.PublicBlob.from_file(target)
            keys.append(paramiko.PKey.from_type_string(blob.key_type, blob.key_blob))
        except Exception as exc:  # noqa: BLE001 - configuration error, fail loudly
            die("cannot load authorized key {!r}: {}".format(path, exc))
    return keys


# --------------------------------------------------------------------------
# POSIX-style remote path mapping (chrooted to --root)
# --------------------------------------------------------------------------
class PathMapper:
    """Maps SFTP-visible paths to host paths and enforces the chroot.

    path_mode == "posix":
        SFTP paths are POSIX absolute paths. On Windows the drive letter is
        encoded MSYS-style ("D:\\x\\y" <-> "/d/x/y"), which is exactly what
        Git Bash reports for `pwd`, so exec and SFTP agree on one remote root.
    path_mode == "native":
        SFTP paths are host paths with forward slashes ("D:/x/y"), for hosts
        without a POSIX shell (cmd/PowerShell exec).
    """

    def __init__(self, real_root: str, path_mode: str):
        self.real_root = os.path.normpath(os.path.abspath(real_root))
        self.root_real = os.path.realpath(self.real_root)
        self.mode = path_mode
        self.virtual_root = self.to_virtual(self.real_root)

    # -- conversions -------------------------------------------------------
    def to_virtual(self, real_path: str) -> str:
        real_path = os.path.normpath(os.path.abspath(real_path))
        if self.mode == "native" or os.name != "nt":
            return real_path.replace(os.sep, "/")
        drive, rest = os.path.splitdrive(real_path)
        if not drive:
            raise ValueError("path has no drive: " + real_path)
        return "/" + drive[0].lower() + rest.replace(os.sep, "/")

    def to_real(self, virtual_path: str) -> str:
        if self.mode == "native" or os.name != "nt":
            real = virtual_path.replace("/", os.sep) if os.name == "nt" else virtual_path
            return os.path.normpath(real)
        match = re.match(r"^/([A-Za-z])(?:/(.*))?$", virtual_path)
        if not match:
            raise ValueError("invalid virtual path: " + virtual_path)
        drive = match.group(1).upper() + ":"
        rest = (match.group(2) or "").replace("/", os.sep)
        return os.path.normpath(drive + os.sep + rest)

    # -- normalisation + chroot -------------------------------------------
    def _normalize(self, vpath) -> str:
        raw = (vpath or ".").strip() or "."
        if raw == "~":
            raw = self.virtual_root
        elif raw.startswith("~/") or raw.startswith("~\\"):
            raw = self.virtual_root.rstrip("/") + "/" + raw[2:]
        if self.mode == "native":
            if not re.match(r"^[A-Za-z]:[\\/]", raw) and not raw.startswith("/"):
                raw = self.virtual_root.rstrip("/") + "/" + raw
            raw = raw.replace("\\", "/")
        else:
            if not raw.startswith("/"):
                raw = self.virtual_root.rstrip("/") + "/" + raw
            raw = "/" + raw.lstrip("/")
        raw = posixpath.normpath(raw)
        return raw

    def is_inside(self, real_path: str) -> bool:
        try:
            resolved = os.path.realpath(real_path)
            base = os.path.normcase(self.root_real)
            candidate = os.path.normcase(resolved)
            return os.path.commonpath([base, candidate]) == base
        except (ValueError, OSError):
            return False

    def canonicalize(self, vpath) -> str:
        virtual = self._normalize(vpath)
        real = self.to_real(virtual)
        if not self.is_inside(real):
            raise PermissionError(
                errno.EACCES, "path escapes fixture root: {}".format(vpath)
            )
        return virtual

    def real_for(self, vpath) -> str:
        return self.to_real(self.canonicalize(vpath))


# --------------------------------------------------------------------------
# SFTP
# --------------------------------------------------------------------------
def sftp_guard(fn):
    """Convert host errors into SFTP status codes instead of killing the session."""

    @functools.wraps(fn)
    def wrapper(self, *args, **kwargs):
        try:
            return fn(self, *args, **kwargs)
        except PermissionError as exc:
            self._fixture_log("sftp_denied", method=fn.__name__, error=str(exc))
            return paramiko.SFTP_PERMISSION_DENIED
        except FileNotFoundError as exc:
            self._fixture_log("sftp_no_such_file", method=fn.__name__, error=str(exc))
            return paramiko.SFTP_NO_SUCH_FILE
        except NotADirectoryError as exc:
            self._fixture_log("sftp_no_such_file", method=fn.__name__, error=str(exc))
            return paramiko.SFTP_NO_SUCH_FILE
        except IsADirectoryError as exc:
            self._fixture_log("sftp_is_a_directory", method=fn.__name__, error=str(exc))
            return paramiko.SFTP_FAILURE
        except OSError as exc:
            self._fixture_log(
                "sftp_os_error",
                method=fn.__name__,
                errno=exc.errno,
                error=str(exc),
            )
            return paramiko.SFTPServer.convert_errno(exc.errno or errno.EIO)
        except (ValueError, TypeError) as exc:
            self._fixture_log("sftp_bad_request", method=fn.__name__, error=str(exc))
            return paramiko.SFTP_FAILURE

    return wrapper


class FixtureFileHandle(paramiko.SFTPHandle):
    """SFTP file handle backed by a real host file object."""

    def __init__(self, flags: int, fileobj, real_path: str, virtual_path: str):
        super().__init__(flags)
        access = flags & (os.O_RDWR | os.O_WRONLY)
        self.readfile = fileobj if access != os.O_WRONLY else None
        self.writefile = fileobj if access in (os.O_WRONLY, os.O_RDWR) else None
        self.real_path = real_path
        self.virtual_path = virtual_path

    def stat(self):
        fileobj = self.readfile or self.writefile
        if fileobj is None or fileobj.closed:
            return paramiko.SFTP_FAILURE
        try:
            st = os.fstat(fileobj.fileno())
        except OSError as exc:
            return paramiko.SFTPServer.convert_errno(exc.errno or errno.EIO)
        attr = paramiko.SFTPAttributes.from_stat(st)
        attr.filename = self.virtual_path
        return attr

    def chattr(self, attr):
        try:
            paramiko.SFTPServer.set_file_attr(self.real_path, attr)
        except OSError as exc:
            return paramiko.SFTPServer.convert_errno(exc.errno or errno.EIO)
        return paramiko.SFTP_OK

    def close(self):
        try:
            super().close()
        except OSError:
            pass


class FixtureSFTPServer(paramiko.SFTPServerInterface):
    def __init__(self, server, config):
        super().__init__(server)
        self.cfg = config
        self.mapper = config.mapper

    def _fixture_log(self, event: str, **fields) -> None:
        log(event, **fields)

    def _attrs(self, path, follow: bool):
        virtual = self.mapper.canonicalize(path)
        real = self.mapper.to_real(virtual)
        st = os.stat(real) if follow else os.lstat(real)
        attr = paramiko.SFTPAttributes.from_stat(st)
        attr.filename = posixpath.basename(virtual.rstrip("/")) or virtual
        return attr

    # -- metadata ----------------------------------------------------------
    @sftp_guard
    def stat(self, path):
        return self._attrs(path, follow=True)

    @sftp_guard
    def lstat(self, path):
        return self._attrs(path, follow=False)

    @sftp_guard
    def list_folder(self, path):
        virtual = self.mapper.canonicalize(path)
        real = self.mapper.to_real(virtual)
        if not os.path.isdir(real):
            raise NotADirectoryError(errno.ENOTDIR, "not a directory", virtual)
        entries = []
        # Real SFTP servers include "." and ".."; ssh2 filters them by default.
        for name in (".", ".."):
            target = real if name == "." else os.path.dirname(real)
            if name == ".." and not self.mapper.is_inside(target):
                target = real
            try:
                st = os.stat(target)
            except OSError:
                st = os.stat(real)
            attr = paramiko.SFTPAttributes.from_stat(st)
            attr.filename = name
            entries.append(attr)
        for name in sorted(os.listdir(real)):
            full = os.path.join(real, name)
            try:
                st = os.lstat(full)
            except OSError as exc:
                self._fixture_log("sftp_lstat_failed", name=name, error=str(exc))
                continue
            attr = paramiko.SFTPAttributes.from_stat(st)
            attr.filename = name
            entries.append(attr)
        return entries

    # -- data --------------------------------------------------------------
    @sftp_guard
    def open(self, path, flags, attr):
        virtual = self.mapper.canonicalize(path)
        real = self.mapper.to_real(virtual)
        if os.path.isdir(real):
            raise IsADirectoryError(errno.EISDIR, "is a directory", virtual)
        py_flags = flags
        if os.name == "nt" and hasattr(os, "O_BINARY"):
            py_flags |= os.O_BINARY
        mode = 0o666
        if attr is not None and getattr(attr, "st_mode", None):
            mode = attr.st_mode & 0o777
        fd = os.open(real, py_flags, mode)
        access = flags & (os.O_RDWR | os.O_WRONLY)
        read_mode = bool(access in (0, os.O_RDWR))
        write_mode = bool(access in (os.O_WRONLY, os.O_RDWR))
        if read_mode and write_mode:
            py_mode = "r+b"
        elif write_mode:
            py_mode = "wb"
        else:
            py_mode = "rb"
        fileobj = os.fdopen(fd, py_mode)
        self._fixture_log("sftp_open", path=virtual, mode=py_mode, flags=flags)
        return FixtureFileHandle(flags, fileobj, real, virtual)

    # -- mutations ---------------------------------------------------------
    @sftp_guard
    def remove(self, path):
        real = self.mapper.real_for(path)
        try:
            os.remove(real)
        except PermissionError:
            os.chmod(real, statmod.S_IWRITE | statmod.S_IREAD)
            os.remove(real)
        self._fixture_log("sftp_remove", path=path)
        return paramiko.SFTP_OK

    @sftp_guard
    def rename(self, oldpath, newpath):
        old_real = self.mapper.real_for(oldpath)
        new_real = self.mapper.real_for(newpath)
        try:
            os.replace(old_real, new_real)
        except PermissionError:
            os.chmod(new_real, statmod.S_IWRITE | statmod.S_IREAD)
            os.replace(old_real, new_real)
        self._fixture_log("sftp_rename", oldpath=oldpath, newpath=newpath)
        return paramiko.SFTP_OK

    @sftp_guard
    def mkdir(self, path, attr):
        real = self.mapper.real_for(path)
        mode = 0o777
        if attr is not None and getattr(attr, "st_mode", None):
            mode = attr.st_mode & 0o777
        os.mkdir(real, mode)
        self._fixture_log("sftp_mkdir", path=path)
        return paramiko.SFTP_OK

    @sftp_guard
    def rmdir(self, path):
        real = self.mapper.real_for(path)
        os.rmdir(real)
        self._fixture_log("sftp_rmdir", path=path)
        return paramiko.SFTP_OK

    @sftp_guard
    def chattr(self, path, attr):
        real = self.mapper.real_for(path)
        paramiko.SFTPServer.set_file_attr(real, attr)
        return paramiko.SFTP_OK

    # -- paths / links -----------------------------------------------------
    @sftp_guard
    def canonicalize(self, path):
        return self.mapper.canonicalize(path)

    @sftp_guard
    def readlink(self, path):
        real = self.mapper.real_for(path)
        target = os.readlink(real)
        for prefix in ("\\\\?\\", "\\??\\"):
            if target.startswith(prefix):
                target = target[len(prefix):]
        if os.path.isabs(target) or re.match(r"^[A-Za-z]:[\\/]", target):
            return self.mapper.to_virtual(target)
        return target.replace(os.sep, "/")

    @sftp_guard
    def symlink(self, target_path, path):
        real = self.mapper.real_for(path)
        if target_path.startswith("/") or re.match(r"^[A-Za-z]:[\\/]", target_path):
            target = self.mapper.real_for(target_path)
        else:
            target = os.path.join(os.path.dirname(real), target_path)
        if not self.mapper.is_inside(os.path.dirname(os.path.realpath(target))):
            raise PermissionError(errno.EACCES, "symlink target escapes fixture root")
        os.symlink(target, real, target_is_directory=os.path.isdir(target))
        self._fixture_log("sftp_symlink", target_path=target_path, path=path)
        return paramiko.SFTP_OK


# --------------------------------------------------------------------------
# SSH server interface (password / optional publickey auth, exec)
# --------------------------------------------------------------------------
class FixtureServerInterface(paramiko.ServerInterface):
    def __init__(self, config):
        self.cfg = config

    def check_channel_request(self, kind, chanid):
        if kind == "session":
            return paramiko.OPEN_SUCCEEDED
        return paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    def check_channel_exec_request(self, channel, command):
        cmd = command.decode("utf-8", "replace") if isinstance(command, (bytes, bytearray)) else str(command)
        thread = threading.Thread(
            target=self._exec_on_channel, args=(channel, cmd), daemon=True
        )
        thread.start()
        return True

    def check_channel_shell_request(self, channel):
        return False

    def check_channel_pty_request(self, channel, term, width, height, pixelwidth, pixelheight, modes):
        return False

    def check_auth_password(self, username, password):
        user_ok = hmac.compare_digest(str(username), self.cfg.user)
        pass_ok = hmac.compare_digest(str(password), self.cfg.password)
        if user_ok and pass_ok:
            log("auth_success", method="password", user=username)
            return paramiko.AUTH_SUCCESSFUL
        log("auth_failed", method="password", user=str(username))
        return paramiko.AUTH_FAILED

    def check_auth_publickey(self, username, key):
        if not hmac.compare_digest(str(username), self.cfg.user):
            log("auth_failed", method="publickey", user=str(username))
            return paramiko.AUTH_FAILED
        for allowed in self.cfg.authorized_keys:
            if allowed.get_name() == key.get_name() and allowed.get_base64() == key.get_base64():
                log("auth_success", method="publickey", user=username, keyType=key.get_name())
                return paramiko.AUTH_SUCCESSFUL
        log("auth_failed", method="publickey", user=str(username), keyType=key.get_name())
        return paramiko.AUTH_FAILED

    def check_auth_interactive(self, username, submethods):
        return paramiko.AUTH_FAILED

    def get_allowed_auths(self, username):
        return "password,publickey" if self.cfg.authorized_keys else "password"

    # -- exec --------------------------------------------------------------
    def _exec_on_channel(self, channel, command):
        cfg = self.cfg
        argv = cfg.build_argv(command)
        started = time.time()
        log(
            "exec",
            command=command,
            argv=argv,
            cwd=cfg.mapper.virtual_root,
            shell=cfg.shell_path,
        )
        stdout = b""
        stderr = b""
        code = 127
        try:
            proc = subprocess.run(
                argv,
                cwd=cfg.real_root,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                timeout=cfg.exec_timeout,
                env=cfg.exec_env,
            )
            stdout = proc.stdout or b""
            stderr = proc.stderr or b""
            code = proc.returncode if proc.returncode is not None else 1
        except subprocess.TimeoutExpired as exc:
            stdout = exc.stdout or b""
            stderr = (exc.stderr or b"") + (
                "\n[fixture] exec timed out after {}s\n".format(cfg.exec_timeout)
            ).encode()
            code = 124
        except Exception as exc:  # noqa: BLE001 - report, never crash the server
            stderr = "[fixture] exec failed: {!r}\n".format(exc).encode()
            code = 127
        try:
            if stdout:
                channel.sendall(stdout)
            if stderr:
                channel.sendall_stderr(stderr)
            channel.send_exit_status(code)
        except Exception as exc:  # noqa: BLE001 - client may have gone away
            log("exec_channel_error", error=str(exc))
        finally:
            try:
                channel.close()
            except Exception:
                pass
            log(
                "exec_done",
                command=command,
                exitCode=code,
                ms=int((time.time() - started) * 1000),
                stdoutBytes=len(stdout),
                stderrBytes=len(stderr),
            )


# --------------------------------------------------------------------------
# shell discovery
# --------------------------------------------------------------------------
def _which_git_bash() -> str:
    for name in ("bash", "sh"):
        found = shutil.which(name)
        if found:
            return found
    candidates = []
    for env in ("ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"):
        base = os.environ.get(env)
        if base:
            candidates += [
                os.path.join(base, "Git", "bin", "bash.exe"),
                os.path.join(base, "Git", "usr", "bin", "bash.exe"),
            ]
    for name in ("git",):
        found = shutil.which(name)
        if found:
            root = os.path.dirname(os.path.dirname(found))
            candidates += [
                os.path.join(root, "bin", "bash.exe"),
                os.path.join(root, "usr", "bin", "bash.exe"),
            ]
    local = os.environ.get("LOCALAPPDATA")
    if local:
        candidates.append(os.path.join(local, "Programs", "Git", "bin", "bash.exe"))
    for candidate in candidates:
        if os.path.isfile(candidate):
            return candidate
    return ""


def resolve_shell(spec: str) -> dict:
    """Return {path, kind, argv(command)} for --shell/--path-mode resolution."""
    spec = (spec or "auto").strip()
    kind = None
    path = None
    if spec == "auto":
        if os.name == "nt":
            path = _which_git_bash()
            if path:
                kind = "posix"
            else:
                path = shutil.which("cmd") or os.path.join(
                    os.environ.get("SystemRoot", r"C:\Windows"), "System32", "cmd.exe"
                )
                kind = "cmd"
        else:
            path = shutil.which("sh") or "/bin/sh"
            kind = "posix"
    elif spec in ("bash", "sh", "zsh", "dash", "ash", "cmd", "powershell", "pwsh"):
        found = shutil.which(spec)
        if not found and spec == "bash":
            found = _which_git_bash()
        if not found:
            die("shell {!r} not found on PATH".format(spec))
        path = found
        kind = "posix" if spec in ("bash", "sh", "zsh", "dash", "ash") else (
            "cmd" if spec == "cmd" else "powershell"
        )
    else:
        candidate = os.path.abspath(os.path.expanduser(spec))
        if not os.path.isfile(candidate):
            die("shell path does not exist: " + candidate)
        path = candidate
        base = os.path.basename(candidate).lower()
        if base.startswith(("bash", "sh", "zsh", "dash", "ash")):
            kind = "posix"
        elif base.startswith("cmd"):
            kind = "cmd"
        elif base.startswith(("powershell", "pwsh")):
            kind = "powershell"
        else:
            die("cannot infer shell kind for " + candidate)

    if kind == "posix":
        argv = lambda command: [path, "-c", command]  # noqa: E731
    elif kind == "cmd":
        argv = lambda command: [path, "/d", "/s", "/c", command]  # noqa: E731
    else:
        argv = lambda command: [  # noqa: E731
            path,
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            command,
        ]
    return {"path": path, "kind": kind, "argv": argv}


# --------------------------------------------------------------------------
# runtime config
# --------------------------------------------------------------------------
class Config:
    pass


def validate_root(root: str, allow_unsafe: bool) -> str:
    root = os.path.abspath(os.path.expanduser(root))
    drive, tail = os.path.splitdrive(root)
    if not allow_unsafe:
        if tail in ("", os.sep):
            die("refusing filesystem/drive root {!r}; pass --allow-unsafe-root".format(root))
        home = os.path.abspath(os.path.expanduser("~"))
        if os.path.normcase(root) == os.path.normcase(home):
            die("refusing user home directory {!r}; pass --allow-unsafe-root".format(root))
        if os.path.dirname(root) == root:
            die("refusing filesystem root {!r}; pass --allow-unsafe-root".format(root))
    os.makedirs(root, exist_ok=True)
    return root


def loopback_host(host: str, allow_non_loopback: bool) -> str:
    if host in ("localhost",):
        return "127.0.0.1"
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        die("--host must be a literal loopback IP address (got {!r})".format(host))
    if not addr.is_loopback and not allow_non_loopback:
        die(
            "refusing to bind non-loopback address {}; this fixture exposes test "
            "credentials. Pass --allow-non-loopback only on a trusted network.".format(host)
        )
    return str(addr)


def stdin_can_stop(config: Config) -> bool:
    """True if stdin is a tty or a pipe (not NUL/dev-null)."""
    try:
        if sys.stdin is None:
            return False
        if sys.stdin.isatty():
            return True
        if os.name == "nt":
            import ctypes
            import msvcrt

            handle = msvcrt.get_osfhandle(sys.stdin.fileno())
            return ctypes.windll.kernel32.GetFileType(handle) == 3  # FILE_TYPE_PIPE
        mode = os.fstat(sys.stdin.fileno()).st_mode
        return statmod.S_ISFIFO(mode) or statmod.S_ISSOCK(mode)
    except Exception:  # noqa: BLE001 - stdin probing must never break startup
        return False


def watch_stdin(stop_event: threading.Event) -> None:
    try:
        for line in sys.stdin:
            if line.strip().lower() in ("quit", "exit", "stop", "shutdown"):
                log("stdin_stop")
                stop_event.set()
                return
    except Exception:  # noqa: BLE001
        return


def write_pid_file(path: str, port: int) -> None:
    path = os.path.abspath(path)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump({"pid": os.getpid(), "port": port}, fh)
        fh.write("\n")


def parse_args(argv=None) -> tuple:
    parser = argparse.ArgumentParser(
        description="Loopback SSH/SFTP fixture server for remote-workspace-sync tests."
    )
    parser.add_argument("--host", default="127.0.0.1", help="loopback bind address (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=2222, help="TCP port, 0 = ephemeral (default 2222)")
    parser.add_argument("--root", default=DEFAULT_ROOT, help="remote root directory (chroot)")
    parser.add_argument("--user", default="dsh", help="test username (default dsh)")
    parser.add_argument("--password", default="dsh-test", help="test password (default dsh-test)")
    parser.add_argument("--host-key", default=None, help="persisted private host key path")
    parser.add_argument(
        "--key-type",
        choices=("rsa", "ed25519", "ecdsa"),
        default="rsa",
        help="host key type, generated on first run (default rsa)",
    )
    parser.add_argument(
        "--shell",
        default="auto",
        help="exec shell: auto|bash|sh|cmd|powershell|<path> (default auto)",
    )
    parser.add_argument(
        "--path-mode",
        choices=("auto", "posix", "native"),
        default="auto",
        help="SFTP/exec path style: posix (/d/work on Windows) vs native (D:/work)",
    )
    parser.add_argument("--exec-timeout", type=float, default=120.0, help="exec timeout seconds")
    parser.add_argument(
        "--idle-timeout",
        type=float,
        default=0.0,
        help="exit after N idle seconds with no connections (0 = never)",
    )
    parser.add_argument(
        "--authorized-key",
        action="append",
        default=[],
        help="public key file allowed for publickey auth (repeatable)",
    )
    parser.add_argument("--pid-file", default=None, help="write {pid,port} JSON here")
    parser.add_argument("--allow-non-loopback", action="store_true", help="disable loopback guard")
    parser.add_argument("--allow-unsafe-root", action="store_true", help="allow /, drive root or home as --root")
    return parser.parse_args(argv)


def build_config(args) -> Config:
    cfg = Config()
    cfg.host = loopback_host(args.host, args.allow_non_loopback)
    cfg.port = args.port
    cfg.user = args.user
    cfg.password = args.password
    cfg.exec_timeout = max(1.0, float(args.exec_timeout))
    cfg.idle_timeout = max(0.0, float(args.idle_timeout))
    cfg.pid_file = args.pid_file
    cfg.real_root = validate_root(args.root, args.allow_unsafe_root)

    shell = resolve_shell(args.shell)
    if args.path_mode == "auto":
        if os.name != "nt":
            path_mode = "posix"
        else:
            path_mode = "posix" if shell["kind"] == "posix" else "native"
    else:
        path_mode = args.path_mode
    if os.name == "nt" and path_mode == "posix" and shell["kind"] != "posix":
        die(
            "--path-mode posix requires a POSIX shell (bash/sh) so that exec sees "
            "POSIX paths; use --path-mode native with cmd/PowerShell"
        )
    cfg.shell_path = shell["path"]
    cfg.shell_kind = shell["kind"]
    cfg.build_argv = shell["argv"]
    cfg.path_mode = path_mode
    cfg.mapper = PathMapper(cfg.real_root, path_mode)

    key_path = args.host_key or os.path.join(DEFAULT_KEY_DIR, "host_" + args.key_type)
    cfg.host_key_path = os.path.abspath(os.path.expanduser(key_path))
    cfg.key_type = args.key_type
    cfg.authorized_keys = load_authorized_keys(args.authorized_key)

    env = dict(os.environ)
    env["DSH_FIXTURE"] = "1"
    env["DSH_FIXTURE_ROOT"] = cfg.mapper.virtual_root
    cfg.exec_env = env
    return cfg


def main(argv=None) -> int:
    args = parse_args(argv)
    cfg = build_config(args)
    os.makedirs(STATE_DIR, exist_ok=True)
    try:
        host_key = load_or_create_host_key(cfg.host_key_path, cfg.key_type)
    except paramiko.SSHException as exc:
        die("host key problem: " + str(exc))

    stop_event = threading.Event()
    state = {"active": 0, "last": time.time(), "lock": threading.Lock(), "transports": []}

    listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    if os.name != "nt":
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        listener.bind((cfg.host, cfg.port))
    except OSError as exc:
        die("cannot bind {}:{}: {}".format(cfg.host, cfg.port, exc))
    listener.listen(16)
    listener.settimeout(0.25)
    cfg.port = listener.getsockname()[1]

    if cfg.pid_file:
        try:
            write_pid_file(cfg.pid_file, cfg.port)
        except OSError as exc:
            log("pid_file_error", path=cfg.pid_file, error=str(exc))

    fp = key_fingerprint(host_key)
    log(
        "listening",
        host=cfg.host,
        port=cfg.port,
        user=cfg.user,
        password=cfg.password,
        root=cfg.mapper.virtual_root,
        localRoot=cfg.real_root,
        method="password,publickey" if cfg.authorized_keys else "password",
        shell=cfg.shell_path,
        shellKind=cfg.shell_kind,
        pathMode=cfg.path_mode,
        hostKey=cfg.host_key_path,
        keyType=fp["keyType"],
        fingerprintSha256=fp["fingerprintSha256"],
        fingerprintHex=fp["fingerprintHex"],
        pid=os.getpid(),
        pidFile=cfg.pid_file,
    )

    def _on_signal(signum, _frame):
        log("signal", signal=signum)
        stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, _on_signal)
        except (ValueError, OSError):
            pass
    if not args.__dict__.get("_no_stdin", False) and stdin_can_stop(cfg):
        threading.Thread(target=watch_stdin, args=(stop_event,), daemon=True).start()

    def handle_connection(client_sock, peer):
        transport = None
        with state["lock"]:
            state["active"] += 1
            state["last"] = time.time()
        try:
            transport = paramiko.Transport(client_sock)
            transport.add_server_key(host_key)
            transport.set_subsystem_handler(
                "sftp", paramiko.SFTPServer, FixtureSFTPServer, cfg
            )
            transport.start_server(server=FixtureServerInterface(cfg))
            with state["lock"]:
                state["transports"].append(transport)
            log("connection_open", peer="{}:{}".format(*peer[:2]), client=transport.remote_version)
            while transport.is_active() and not stop_event.is_set():
                time.sleep(0.2)
        except paramiko.SSHException as exc:
            log("connection_handshake_error", peer="{}:{}".format(*peer[:2]), error=str(exc))
        except Exception as exc:  # noqa: BLE001 - one bad client must not kill the server
            log("connection_error", peer="{}:{}".format(*peer[:2]), error=repr(exc))
        finally:
            try:
                if transport is not None:
                    transport.close()
            except Exception:
                pass
            try:
                client_sock.close()
            except Exception:
                pass
            with state["lock"]:
                state["active"] = max(0, state["active"] - 1)
                state["last"] = time.time()
                if transport in state["transports"]:
                    state["transports"].remove(transport)
            log("connection_closed", peer="{}:{}".format(*peer[:2]))

    exit_code = EXIT_OK
    try:
        while not stop_event.is_set():
            try:
                client_sock, peer = listener.accept()
            except socket.timeout:
                with state["lock"]:
                    idle = state["active"] == 0 and (
                        time.time() - state["last"]
                    ) > cfg.idle_timeout if cfg.idle_timeout else False
                if idle:
                    log("idle_timeout", seconds=cfg.idle_timeout)
                    break
                continue
            except OSError:
                break
            threading.Thread(
                target=handle_connection,
                args=(client_sock, peer),
                daemon=True,
            ).start()
    except KeyboardInterrupt:
        log("keyboard_interrupt")
    finally:
        stop_event.set()
        try:
            listener.close()
        except OSError:
            pass
        with state["lock"]:
            transports = list(state["transports"])
            state["transports"].clear()
        for transport in transports:
            try:
                transport.close()
            except Exception:
                pass
        if cfg.pid_file:
            try:
                os.remove(cfg.pid_file)
            except OSError:
                pass
        log("stopped", port=cfg.port, pid=os.getpid())
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
