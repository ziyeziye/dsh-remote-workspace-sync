/**
 * Transport-free unit test for the compare/plan/apply engine.
 * A fake remote adapter is backed by a second temp directory, so the test
 * exercises real local filesystem traversal, hashing, backups and write paths.
 *
 * Run: node tests/sync-unit.mjs
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, rmdir as removeDir, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  walkLocalTree,
  hashLocalFile,
  readLocalFile,
  localStat,
  backupLocalFile,
  ensureLocalDir,
  deleteLocalFile,
  writeLocalFile,
  isExcluded,
} from '../lib/local.js'
import { collectTrees, diffTrees, buildPlan, applyPlan, describePlan } from '../lib/sync.js'

const work = await mkdtemp(path.join(tmpdir(), 'rws-unit-'))
const localRoot = path.join(work, 'local')
const remoteRoot = path.join(work, 'remote')
const excludes = ['.git', 'node_modules', '.dsh-remote-sync-backup']

function fakeRemote(root) {
  const abs = (rel) => path.join(root, ...rel.split('/').filter(Boolean))
  return {
    async listTree({ excludes: ex, maxEntries, signal }) {
      return walkLocalTree(root, { excludes: ex, maxEntries, signal })
    },
    async hashFiles(rels) {
      const map = new Map()
      for (const rel of rels) {
        try {
          map.set(rel, await hashLocalFile(root, rel))
        } catch {
          /* missing */
        }
      }
      return map
    },
    async stat(rel) {
      return localStat(root, rel)
    },
    async ensureDir(rel) {
      await ensureLocalDir(root, rel)
    },
    async writeFile(rel, data) {
      await writeLocalFile(root, rel, data)
    },
    async readFile(rel, maxBytes) {
      return readLocalFile(root, rel, { maxBytes })
    },
    async unlink(rel) {
      return deleteLocalFile(root, rel)
    },
    async rmdir(rel) {
      try {
        await removeDir(abs(rel))
        return true
      } catch {
        return false
      }
    },
    async backupFile(rel, backupBase) {
      const segments = backupBase.split('/').filter(Boolean)
      const index = segments.indexOf('.dsh-remote-sync-backup')
      const backupRoot = path.join(root, ...segments.slice(index))
      return backupLocalFile(root, backupRoot, rel)
    },
  }
}

async function write(rel, text, base = localRoot) {
  const target = path.join(base, ...rel.split('/'))
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, text)
}

async function exists(rel, base) {
  try {
    await readFile(path.join(base, ...rel.split('/')))
    return true
  } catch {
    return false
  }
}

async function setupFixtures() {
  await rm(localRoot, { recursive: true, force: true })
  await rm(remoteRoot, { recursive: true, force: true })
  await mkdir(localRoot, { recursive: true })
  await mkdir(remoteRoot, { recursive: true })

  await write('same.txt', 'same')
  await write('local-only.txt', 'local only')
  await write('size-diff.txt', 'local-version')
  await write('src/app.js', 'console.log(1)\n')
  await write('src/nested/deep.txt', 'deep')
  await write('conflict.txt', 'local conflict')
  await write('type-mismatch', 'i am a file locally')
  await write('mtime-only.txt', 'identical content')

  await write('remote-only.txt', 'remote only', remoteRoot)
  await write('same.txt', 'same', remoteRoot)
  await write('size-diff.txt', 'remote-version-longer', remoteRoot)
  await write('remote-dir/keep.txt', 'remote dir', remoteRoot)
  await write('conflict.txt', 'remote conflict!', remoteRoot)
  await write('type-mismatch/inner.txt', 'remote dir version', remoteRoot)
  await write('mtime-only.txt', 'identical content', remoteRoot)
  const old = Date.now() / 1000 - 3600
  await utimes(path.join(remoteRoot, 'mtime-only.txt'), old, old)
}

await setupFixtures()
const remote = fakeRemote(remoteRoot)

const collected = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
const diff = await diffTrees({ ...collected, remote, localRoot })
const kinds = Object.fromEntries(diff.entries.map((entry) => [entry.path, entry.kind]))
assert.equal(kinds['local-only.txt'], 'local-only')
assert.equal(kinds['remote-only.txt'], 'remote-only')
assert.equal(kinds['size-diff.txt'], 'different')
assert.equal(kinds['conflict.txt'], 'different')
assert.equal(kinds['type-mismatch'], 'type-mismatch')
assert.ok(!('mtime-only.txt' in kinds), 'identical content with different mtime must be same')
assert.equal(diff.stats.localOnly, 3, 'local-only.txt plus the src subtree')
assert.equal(diff.stats.remoteOnly, 3, 'remote-only.txt, remote-dir/keep.txt and the file inside the type-mismatch dir')

for (const direction of ['push', 'pull']) {
  await setupFixtures()
  const current = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  const currentDiff = await diffTrees({ ...current, remote, localRoot })
  const plan = buildPlan(currentDiff.entries, direction, { deleteExtras: true, backup: true })
  const text = describePlan(plan, { lang: 'zh' })
  assert.ok(text.lines.length > 0)
  const result = await applyPlan({ plan, remote, localRoot, remoteDir: '/srv/app' })
  assert.ok(result.ok, `${direction} apply failed: ${JSON.stringify(result.failed)}`)
  const after = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  const afterDiff = await diffTrees({ ...after, remote, localRoot })
  const remaining = afterDiff.entries.filter(
    (entry) => entry.kind !== 'type-mismatch' && !entry.path.startsWith('type-mismatch/'),
  )
  assert.deepEqual(remaining, [], `${direction} left unexpected diffs: ${JSON.stringify(remaining)}`)
  assert.ok(result.backupDir, 'expected backup dir')
  if (direction === 'push') {
    assert.ok((await readdir(remoteRoot)).includes('.dsh-remote-sync-backup'), 'push must back up the remote target')
    assert.equal(await exists('remote-only.txt', remoteRoot), false, 'push must delete remote-only file')
    assert.equal(await readFile(path.join(remoteRoot, 'conflict.txt'), 'utf8'), 'local conflict')
  } else {
    assert.equal(await exists('remote-only.txt', localRoot), true, 'pull must create remote-only file locally')
    assert.equal(await readFile(path.join(localRoot, 'conflict.txt'), 'utf8'), 'remote conflict!')
    assert.equal(await readFile(path.join(localRoot, 'size-diff.txt'), 'utf8'), 'remote-version-longer')
  }
}

// deleteExtras disabled: target-only files are preserved and planned as skips.
await setupFixtures()
{
  const current = await collectTrees({ localRoot, remote, excludes, maxEntries: 1000 })
  const currentDiff = await diffTrees({ ...current, remote, localRoot })
  const plan = buildPlan(currentDiff.entries, 'push', { deleteExtras: false, backup: true })
  assert.ok(plan.summary.skip >= 2)
  await applyPlan({ plan, remote, localRoot, remoteDir: '/srv/app' })
  assert.equal(await exists('remote-only.txt', remoteRoot), true)
}

// Excludes: node_modules and .git must never enter the tree.
await write('node_modules/pkg/index.js', 'x')
await write('.git/config', 'x')
const filtered = await walkLocalTree(localRoot, { excludes })
assert.ok(![...filtered.entries.keys()].some((rel) => rel.startsWith('node_modules/')))
assert.ok(![...filtered.entries.keys()].some((rel) => rel.startsWith('.git/')))
assert.equal(isExcluded('node_modules/a.js', excludes), true)
assert.equal(isExcluded('src/node_modules/a.js', excludes), true)
assert.equal(isExcluded('src/app.js', excludes), false)

await rm(work, { recursive: true, force: true })
console.log('sync engine unit test: PASS')
