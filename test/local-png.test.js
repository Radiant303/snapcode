'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { writeLocalPng } = require('../src/local-png')

const bytes = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 255)

async function fixture(t) {
  const root = await fs.realpath(os.tmpdir())
  const dir = await fs.mkdtemp(path.join(root, 'snapcode-png-'))
  const name = '代码 示例.png'
  const file = path.join(dir, name)
  t.after(async () => {
    assert.equal(await fs.realpath(dir), dir)
    assert.equal(path.dirname(dir), root)
    await fs.rm(dir, { recursive: true, force: true })
  })
  async function checkFiles() {
    assert.deepEqual(await fs.readdir(dir), [name])
  }
  return { file, checkFiles }
}

test('saves a new PNG with a Unicode filename and no temporary files', async t => {
  const { file, checkFiles } = await fixture(t)
  await writeLocalPng(file, bytes)
  assert.deepEqual(await fs.readFile(file), Buffer.from(bytes))
  await checkFiles()
})

test('replaces an existing, longer file without retaining stale bytes', async t => {
  const { file, checkFiles } = await fixture(t)
  await fs.writeFile(file, 'previous file with more bytes')
  await writeLocalPng(file, bytes)
  assert.deepEqual(await fs.readFile(file), Buffer.from(bytes))
  await checkFiles()
})

test('preserves a read-only file and cleans up the temporary image', async t => {
  const { file, checkFiles } = await fixture(t)
  await fs.writeFile(file, 'original')
  await fs.chmod(file, 0o444)
  try {
    await assert.rejects(writeLocalPng(file, bytes), { code: 'EACCES' })
    assert.equal(await fs.readFile(file, 'utf8'), 'original')
    await checkFiles()
  } finally {
    await fs.chmod(file, 0o600)
  }
})

test('rejects a directory as the destination without leaving a temporary file', async t => {
  const { file, checkFiles } = await fixture(t)
  await fs.mkdir(file)
  await assert.rejects(writeLocalPng(file, bytes), { code: 'EINVAL' })
  assert.ok((await fs.stat(file)).isDirectory())
  await checkFiles()
})
