'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { copyWindowsPng } = require('../src/windows-clipboard')

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'
)

async function fixture(t) {
  const root = await fs.realpath(os.tmpdir())
  const folder = await fs.mkdtemp(path.join(root, 'snapcode-clipboard-测试 '))
  t.after(async () => {
    assert.equal(await fs.realpath(folder), folder)
    assert.equal(path.dirname(folder), root)
    await fs.rm(folder, { recursive: true, force: true })
  })

  // Inspect the exact file a paste target would receive without touching the OS clipboard.
  const published = []
  async function copy(failure) {
    const previous = published.length
    await copyWindowsPng(Uint8Array.from(png), folder, async file => {
      assert.equal(path.dirname(file), folder)
      assert.equal(path.extname(file), '.png')
      assert.deepEqual(await fs.readFile(file), png)
      published.push(file)
      if (failure) throw failure
    })
    assert.equal(published.length, previous + 1)
    return published.at(-1)
  }
  return { folder, copy, published }
}

test('each copy publishes the original PNG under a unique path and keeps recent copies', async t => {
  const { copy } = await fixture(t)
  const first = await copy()
  const second = await copy()
  assert.notEqual(first, second)
  assert.deepEqual(await fs.readFile(first), png)
  assert.deepEqual(await fs.readFile(second), png)
})

test('a failed clipboard update removes only its own file', async t => {
  const { folder, copy, published } = await fixture(t)
  const first = await copy()
  const failure = new Error('Clipboard busy')
  await assert.rejects(copy(failure), failure)
  assert.equal(published.length, 2)
  assert.notEqual(published[1], first)
  assert.deepEqual(await fs.readdir(folder), [path.basename(first)])
  assert.deepEqual(await fs.readFile(first), png)
})

test('a later copy removes expired clipboard PNGs and leaves unrelated old files alone', async t => {
  const { folder, copy } = await fixture(t)
  const expired = await copy()
  const unrelated = path.join(folder, 'Snapcode-personal.png')
  await fs.writeFile(unrelated, 'keep me')
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000)
  await fs.utimes(expired, old, old)
  await fs.utimes(unrelated, old, old)

  const fresh = await copy()
  await assert.rejects(fs.stat(expired), { code: 'ENOENT' })
  assert.equal(await fs.readFile(unrelated, 'utf8'), 'keep me')
  assert.deepEqual(await fs.readFile(fresh), png)
})
