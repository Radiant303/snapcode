'use strict'

const { chromium } = require('playwright-core')
const { openPreview } = require('./browser')
const { dedent } = require('../webview/indent')

function measureIndent(text) {
  const times = []
  for (let i = 0; i < 14; i++) {
    const start = performance.now()
    for (let j = 0; j < 250; j++) dedent(text)
    if (i >= 3) times.push((performance.now() - start) / 250)
  }
  return times.sort((a, b) => a - b)[5].toFixed(4)
}

// Runs inside Chromium so the timings include layout and exclude Playwright IPC.
async function measurePreview() {
  const code = document.getElementById('code')
  const button = document.getElementById('save')
  const line = '    const value = input.map(item => item.price * 1.25) // 总价'
  const sample = Array(150).fill(line).join('\n')
  const tokens = ['  ', 'const ', 'x', ' = ', 'items', '.', 'map', '(', 'v', ' => ',
    'v', '.', 'id', ')', '; ', '// ', '数据', ' ', 'id', ' ']
  const row = tokens.map((token, i) =>
    '<span style="color:' + (i % 4 === 1 ? '#abc' : '#aaa') + '">' + token + '</span>').join('')
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', Array(150).fill(tokens.join('')).join('\n'))
  clipboardData.setData('text/html', '<div>' + ('<div>' + row + '</div>').repeat(150) + '</div>')

  function send(data) {
    window.dispatchEvent(new MessageEvent('message', { data }))
  }
  function select(text) {
    send({ type: 'selection', text, language: 'typescript', tabSize: 4 })
    return code.offsetHeight
  }
  function paste() {
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData }))
    return code.offsetHeight
  }
  async function save() {
    if (button.disabled) throw new Error('Preview unavailable')
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('PNG export timed out')), 5000)
      window.onSave = () => { clearTimeout(timeout); resolve() }
      button.click()
    })
    send({ type: 'saveFinished' })
  }
  async function median(action, batch = 1) {
    const times = []
    for (let i = 0; i < 14; i++) {
      const start = performance.now()
      for (let j = 0; j < batch; j++) await action(i)
      if (i >= 3) times.push((performance.now() - start) / batch)
    }
    return times.sort((a, b) => a - b)[5].toFixed(4)
  }
  const changed = await median(i => select(sample + i))
  const repeated = await median(() => select(sample), 10)
  const rich = await median(paste)
  if (code.textContent !== Array(150).fill(tokens.join('').trimStart()).join('\n') ||
      !code.childElementCount) throw new Error('Rich paste did not render correctly')
  select(Array(42).fill(line).join('\n'))
  return { changed, repeated, rich, png: await median(save) }
}

async function run() {
  console.log('Median milliseconds per operation after three warmups (11 samples)')
  console.table({
    '500 unindented lines': measureIndent('const value = 10\n'.repeat(500)),
    '500 mixed-indent lines': measureIndent('  if (x) {\r\n\tcall()\r\n'.repeat(250))
  })
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
  try {
    const { page, errors } = await openPreview(browser)
    const result = await page.evaluate(measurePreview)
    if (errors.length) throw new Error(errors.join('\n'))
    console.table(result)
  } finally {
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
