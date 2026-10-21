/**
 * Line-based text comparison for the per-file diff viewer.
 *
 * `-` lines exist only in the local file, `+` lines exist only in the remote
 * file, ` ` lines are identical. Very large files are compared on their first
 * MAX_LINES lines and the result is flagged as truncated.
 */
const MAX_LINES = 2000
const MAX_OUTPUT_LINES = 3000

export function isBinaryBuffer(buffer) {
  return Boolean(buffer && buffer.includes(0))
}

function splitLines(text) {
  if (text === '') return []
  const normalized = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function lcsOperations(a, b) {
  const n = a.length
  const m = b.length
  const width = m + 1
  const dp = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = i * width
    const nextRow = (i + 1) * width
    for (let j = m - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) dp[row + j] = dp[nextRow + j + 1] + 1
      else dp[row + j] = Math.max(dp[nextRow + j], dp[row + j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: 'same', text: a[i], localLine: i + 1, remoteLine: j + 1 })
      i += 1
      j += 1
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      ops.push({ type: 'del', text: a[i], localLine: i + 1 })
      i += 1
    } else {
      ops.push({ type: 'add', text: b[j], remoteLine: j + 1 })
      j += 1
    }
  }
  while (i < n) {
    ops.push({ type: 'del', text: a[i], localLine: i + 1 })
    i += 1
  }
  while (j < m) {
    ops.push({ type: 'add', text: b[j], remoteLine: j + 1 })
    j += 1
  }
  return ops
}

function compressOps(ops) {
  if (ops.length <= MAX_OUTPUT_LINES) return { lines: ops, truncated: false }
  const half = Math.floor(MAX_OUTPUT_LINES / 2)
  const omitted = ops.length - half * 2
  const lines = [
    ...ops.slice(0, half),
    { type: 'marker', text: `… ${omitted} more diff lines not shown …` },
    ...ops.slice(ops.length - half),
  ]
  return { lines, truncated: true }
}

/**
 * @param {string} localText
 * @param {string} remoteText
 * @returns {{lines:Array, stats:object, truncated:boolean, localLines:number, remoteLines:number}}
 */
export function diffText(localText, remoteText) {
  const allLocal = splitLines(localText || '')
  const allRemote = splitLines(remoteText || '')
  const localTruncated = allLocal.length > MAX_LINES
  const remoteTruncated = allRemote.length > MAX_LINES
  const local = localTruncated ? allLocal.slice(0, MAX_LINES) : allLocal
  const remote = remoteTruncated ? allRemote.slice(0, MAX_LINES) : allRemote
  const ops = lcsOperations(local, remote)
  const compressed = compressOps(ops)
  const stats = { added: 0, removed: 0, same: 0 }
  for (const op of ops) {
    if (op.type === 'add') stats.added += 1
    else if (op.type === 'del') stats.removed += 1
    else if (op.type === 'same') stats.same += 1
  }
  return {
    lines: compressed.lines,
    stats,
    truncated: compressed.truncated || localTruncated || remoteTruncated,
    localLines: allLocal.length,
    remoteLines: allRemote.length,
    comparedLines: { local: local.length, remote: remote.length },
  }
}
