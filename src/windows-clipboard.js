'use strict'

const { execFile } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')

const run = promisify(execFile)
const lifetime = 24 * 60 * 60 * 1000

// Some clients prefer Windows' legacy bitmap, which can discard the alpha
// channel. Offer the encoded PNG and a file drop, without advertising a bitmap.
// The command is constant. No source text, filename or image enters the script.
const publishPng = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$file = $env:SNAPCODE_PNG
$bytes = [IO.File]::ReadAllBytes($file)
$data = [Windows.Forms.DataObject]::new()
$data.SetData('PNG', $false, [IO.MemoryStream]::new($bytes))
$data.SetData('image/png', $false, [IO.MemoryStream]::new($bytes))
$data.SetData([Windows.Forms.DataFormats]::FileDrop, $false, [string[]]@($file))
[Windows.Forms.Clipboard]::SetDataObject($data, $true, 5, 50)
`

async function publish(file) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  await run(exe, ['-NoProfile', '-NonInteractive', '-STA', '-Command', publishPng], {
    cwd: path.dirname(exe), windowsHide: true, timeout: 10000,
    env: { ...process.env, SNAPCODE_PNG: file }
  })
}

async function prune(folder) {
  const cutoff = Date.now() - lifetime
  const entries = await fs.readdir(folder, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile() || !/^Snapcode-[0-9a-f-]{36}\.png$/.test(entry.name)) continue
    const file = path.join(folder, entry.name)
    try {
      if ((await fs.lstat(file)).mtimeMs < cutoff) await fs.unlink(file)
    } catch {
      // Another window may have removed the file or the recipient may still be using it.
    }
  }
}

/** @param {Uint8Array} bytes */
async function copyWindowsPng(bytes, folder = path.join(os.tmpdir(), 'snapcode-pro-clipboard'), write = publish) {
  await fs.mkdir(folder, { recursive: true, mode: 0o700 })
  if (!(await fs.lstat(folder)).isDirectory()) throw new Error('Invalid clipboard directory.')
  const file = path.join(folder, `Snapcode-${randomUUID()}.png`)
  const handle = await fs.open(file, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(bytes)
    } finally {
      await handle.close()
    }
    await write(file)
  } catch (error) {
    await fs.unlink(file).catch(() => {})
    throw error
  }
  // FileDrop clients open the path later, sometimes after VS Code has closed.
  await prune(folder).catch(() => {})
}

module.exports = { copyWindowsPng }
