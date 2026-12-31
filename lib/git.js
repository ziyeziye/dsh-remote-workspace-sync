/** Read the workspace's git working-tree changes (for "upload changed files"). */
import { execFile } from 'node:child_process'

function runGit(args, cwd, timeoutMs) {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

function gitFailure(error, stderr) {
  const message = String(stderr || error?.message || '').trim()
  if (error?.code === 'ENOENT') return { available: false, reason: 'GIT_NOT_INSTALLED', message, entries: [] }
  if (/not a git repository/i.test(message)) return { available: false, reason: 'NOT_A_GIT_REPO', message, entries: [] }
  if (error?.killed || error?.code === 'ETIMEDOUT') {
    return { available: false, reason: 'GIT_TIMEOUT', message: message || 'git 命令超时', entries: [] }
  }
  return { available: false, reason: 'GIT_FAILED', message, entries: [] }
}

/**
 * Parse `git status --porcelain=v1 -z --untracked-files=all` output.
 * Each entry is `XY path\0`; rename/copy entries are followed by the original
 * path token, which is skipped. Paths are relative to the repository root;
 * pass the workspace `prefix` (from `git rev-parse --show-prefix`) to turn them
 * into workspace-relative paths and drop entries outside the workspace.
 */
export function parseGitStatusPorcelain(output, { prefix = '' } = {}) {
  const entries = []
  const tokens = String(output || '').split('\0')
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (!token) continue
    const status = token.slice(0, 2)
    const rel = token.slice(3)
    if (!rel) continue
    // Rename/copy entries carry the original path as the next NUL token.
    if (status[0] === 'R' || status[0] === 'C') index += 1
    let path = rel
    if (prefix) {
      if (!path.startsWith(prefix)) continue
      path = path.slice(prefix.length)
    }
    if (!path) continue
    entries.push({
      path,
      status: status.trim() || '??',
      staged: status[0] !== ' ' && status[0] !== '?',
      unstaged: status[1] !== ' ' && status[1] !== '?',
    })
  }
  return entries
}

/**
 * Ask git for changed paths under `cwd`, limited to that directory and
 * converted to workspace-relative paths. Always resolves with a structured
 * result: missing git or a non-repository workspace is reported instead of
 * throwing, so the UI can hide/disable the action.
 */
export async function listGitChangedFiles(cwd, { timeoutMs = 15000 } = {}) {
  if (typeof cwd !== 'string' || !cwd) {
    return { available: false, reason: 'WORKSPACE_DIR_UNAVAILABLE', message: '工作区目录不可用', entries: [] }
  }
  const prefixResult = await runGit(['rev-parse', '--show-prefix'], cwd, timeoutMs)
  if (prefixResult.error) return gitFailure(prefixResult.error, prefixResult.stderr)
  const prefix = prefixResult.stdout.trim()
  const statusResult = await runGit(
    ['-c', 'core.quotepath=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'],
    cwd,
    timeoutMs,
  )
  if (statusResult.error) return gitFailure(statusResult.error, statusResult.stderr)
  const entries = parseGitStatusPorcelain(statusResult.stdout, { prefix })
  return { available: true, entries, count: entries.length, prefix }
}
