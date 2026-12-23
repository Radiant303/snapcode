'use strict'

const fs = require('node:fs')

const origin = 'https://snapcode.test'
const pageHtml = fs.readFileSync('webview/index.html', 'utf8')
  .replace('{{cspSource}}', origin).replace('{{script}}', origin + '/index.js')

async function openPreview(browser) {
  const page = await browser.newPage({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (['error', 'warning'].includes(message.type())) errors.push(message.text())
  })
  await page.route('**/*', route => {
    switch (route.request().url()) {
      case origin + '/': return route.fulfill({ contentType: 'text/html', body: pageHtml })
      case origin + '/index.js': return route.fulfill({ path: 'dist/index.js' })
      default:
        errors.push('Unexpected request ' + route.request().url())
        return route.abort()
    }
  })
  await page.addInitScript(() => {
    window.stateWrites = 0
    window.acquireVsCodeApi = () => ({
      getState: () => JSON.parse(sessionStorage.getItem('state')),
      setState: state => {
        window.stateWrites++
        sessionStorage.setItem('state', JSON.stringify(state))
      },
      postMessage: message => {
        window.lastMessage = message
        if (message.type === 'save') window.onSave?.(message.buffer)
      }
    })
    document.addEventListener('DOMContentLoaded', () => {
      document.body.className = 'vscode-dark'
      document.body.style.setProperty('--vscode-editor-background', '#282c34')
      document.body.style.setProperty('--vscode-editor-font-size', '15px')
      document.body.style.setProperty('--vscode-editor-font-family', 'Consolas, "Courier New", monospace')
    })
  })
  await page.goto(origin)
  return { page, errors }
}

module.exports = { openPreview, origin, pageHtml }
