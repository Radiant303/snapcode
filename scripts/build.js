'use strict'

const { copyFileSync, readFileSync } = require('node:fs')
const { buildSync } = require('esbuild')
const { icon } = require('../package.json')

// vsce can package oversized icons that Marketplace rejects on upload.
const png = readFileSync(icon)
if (png.length < 33 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    png.toString('ascii', 12, 16) !== 'IHDR') {
  throw new Error(`Expected a PNG icon at ${icon}`)
}
const width = png.readUInt32BE(16)
const height = png.readUInt32BE(20)
if (width > 1024 || height > 1024) {
  throw new Error(`${icon} is ${width}×${height}. Marketplace icons must fit within 1024×1024 pixels.`)
}

// Keep Node filesystem imports out of the web extension entry point.
buildSync({
  entryPoints: ['src/extension.js', 'src/desktop.js'],
  external: ['vscode'],
  platform: 'node',
  format: 'cjs',
  loader: { '.html': 'text' },
  bundle: true,
  target: 'es2021',
  sourcemap: true,
  outdir: 'dist'
})
buildSync({
  entryPoints: ['webview/index.js'],
  loader: { '.css': 'text' },
  bundle: true,
  minify: true,
  target: 'chrome102',
  sourcemap: true,
  outfile: 'dist/index.js'
})
copyFileSync('node_modules/highlight.js/LICENSE', 'dist/highlight.LICENSE')
