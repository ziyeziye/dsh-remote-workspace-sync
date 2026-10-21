/**
 * Secret storage for the Remote Workspace Sync plugin.
 *
 * Secrets belong to one server profile: passwords and key passphrases live in
 * the Harness credential service under credential refs, never in config.json
 * and never on the wire to the browser.
 */
function sanitizeId(value) {
  return String(value || 'unknown')
    .replace(/[^A-Za-z0-9]/g, '_')
    .toUpperCase()
}

export function secretRef(serverId, field) {
  return `REMOTE_SYNC_SERVER_${sanitizeId(serverId)}_${field}`
}

/** Pre-server-profile naming kept only for migration/back-compat. */
export function legacySecretRef(workspaceId, field) {
  return `REMOTE_SYNC_${sanitizeId(workspaceId)}_${field}`
}

function parseRefValue(found) {
  if (!found) return ''
  if (typeof found === 'string') return found
  return typeof found.value === 'string' ? found.value : ''
}

export async function readSecrets(credentials, serverId) {
  const out = {}
  for (const [field, key] of [
    ['password', 'PASSWORD'],
    ['passphrase', 'PASSPHRASE'],
  ]) {
    try {
      const found = await credentials.resolve(secretRef(serverId, key))
      const value = parseRefValue(found)
      if (value) out[field] = value
    } catch {
      /* a missing credential provider must not break config reads */
    }
  }
  return out
}

export async function readLegacySecrets(credentials, workspaceId) {
  const out = {}
  for (const [field, key] of [
    ['password', 'PASSWORD'],
    ['passphrase', 'PASSPHRASE'],
  ]) {
    try {
      const found = await credentials.resolve(legacySecretRef(workspaceId, key))
      const value = parseRefValue(found)
      if (value) out[field] = value
    } catch {
      /* ignore */
    }
  }
  return out
}

export async function hasSecret(credentials, serverId, field) {
  try {
    const info = await credentials.describe(secretRef(serverId, field === 'password' ? 'PASSWORD' : 'PASSPHRASE'))
    return Boolean(info?.configured)
  } catch {
    return false
  }
}

/**
 * Apply a secret patch: a non-empty string stores the value, an empty string
 * (or `clear*: true`) removes it. Returns the fields that changed.
 */
export async function writeSecrets(credentials, serverId, patch = {}) {
  const changed = []
  const pairs = [
    ['password', 'PASSWORD'],
    ['passphrase', 'PASSPHRASE'],
  ]
  for (const [field, key] of pairs) {
    const ref = secretRef(serverId, key)
    const clearFlag = field === 'password' ? patch.clearPassword : patch.clearPassphrase
    const value = patch[field]
    try {
      if (clearFlag) {
        await credentials.unset(ref)
        changed.push(field)
      } else if (typeof value === 'string') {
        if (value === '') {
          await credentials.unset(ref)
          changed.push(field)
        } else {
          await credentials.set(ref, value)
          changed.push(field)
        }
      }
    } catch (error) {
      throw Object.assign(new Error(`保存${field === 'password' ? '密码' : '私钥口令'}失败: ${error.message}`), {
        code: 'SECRET_SAVE_FAILED',
      })
    }
  }
  return changed
}

export async function clearSecrets(credentials, serverId) {
  for (const key of ['PASSWORD', 'PASSPHRASE']) {
    try {
      await credentials.unset(secretRef(serverId, key))
    } catch {
      /* ignore */
    }
  }
}

/** Move old per-workspace refs onto a freshly-created server profile. */
export async function migrateLegacySecrets(credentials, workspaceId, serverId) {
  const legacy = await readLegacySecrets(credentials, workspaceId)
  if (!legacy.password && !legacy.passphrase) return false
  await writeSecrets(credentials, serverId, legacy)
  for (const key of ['PASSWORD', 'PASSPHRASE']) {
    try {
      await credentials.unset(legacySecretRef(workspaceId, key))
    } catch {
      /* ignore */
    }
  }
  return true
}
