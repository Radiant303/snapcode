'use strict'

const crypto = require('node:crypto')
const { constants } = require('node:fs')
const fs = require('node:fs/promises')
const path = require('node:path')

async function checkTarget(filePath) {
  const target = await fs.lstat(filePath).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!target) return
  if (!target.isFile()) {
    throw Object.assign(new Error('Choose a regular file, not a folder or link.'), { code: 'EINVAL' })
  }
  if (!(target.mode & 0o222)) {
    throw Object.assign(new Error('The file is read-only.'), { code: 'EACCES' })
  }

  // Rename checks directory permissions. Verify actual write access separately,
  // without requesting read access or creating/truncating the destination.
  const handle = await fs.open(filePath, constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0))
  await handle.close()
}

/**
 * @param {string} filePath
 * @param {Uint8Array} bytes
 */
async function writeLocalPng(filePath, bytes) {
  const temp = path.join(path.dirname(filePath), `.snapcode-${crypto.randomUUID()}.tmp`)
  // Only clean up a path we successfully created ourselves.
  const file = await fs.open(temp, 'wx', 0o600)
  try {
    try {
      await file.writeFile(bytes)
    } finally {
      await file.close()
    }
    await checkTarget(filePath)
    await fs.rename(temp, filePath)
  } catch (error) {
    await fs.unlink(temp).catch(() => {}) // Preserve the original failure.
    throw error
  }
}

module.exports = { writeLocalPng }
