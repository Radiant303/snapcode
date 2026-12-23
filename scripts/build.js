'use strict'

const { copyFileSync } = require('node:fs')
const { buildSync } = require('esbuild')

// The extension host only provides the vscode module in a browser worker.
buildSync({
  entryPoints: ['src/extension.js'],
  external: ['vscode'],
  format: 'cjs',
  loader: { '.html': 'text' },
  bundle: true,
  target: 'es2021',
  sourcemap: true,
  outfile: 'dist/extension.js'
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
