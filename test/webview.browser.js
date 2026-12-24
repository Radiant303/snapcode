'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { chromium } = require('playwright-core')

const { openPreview, origin, pageHtml } = require('./browser')
const screenshotDir = process.env.SNAPCODE_ARTIFACTS

test('webview loads, highlights, restores, and exports a transparent 2× PNG', async t => {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
  t.after(() => browser.close())
  const { page, errors } = await openPreview(browser)

  const send = data => page.evaluate(data => window.dispatchEvent(new MessageEvent('message', { data })), data)
  const paste = (text, html) => page.evaluate(({ text, html }) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    if (html) clipboardData.setData('text/html', html)
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData }))
  }, { text, html })

  assert.equal(page.url(), origin + '/')
  assert.equal(await page.title(), 'Snapcode Pro')
  assert.deepEqual(errors, [])
  assert.equal(await page.evaluate(() => window.lastMessage.type), 'ready')
  const button = page.getByRole('button', { name: 'Save PNG' })
  const code = page.locator('#code')
  assert.ok(await button.isDisabled())
  assert.match(await code.textContent(), /Snapcode Pro/)

  const source = [
    'export function greet(name: string) {',
    '    const message = ' + "'你好，' + name",
    '    console.log(message)',
    '    return message',
    '}'
  ].join('\n')
  await send({
    type: 'selection', language: 'typescript', tabSize: 4, prefix: '    ',
    text: source.replaceAll('\n', '\r\n    ')
  })
  assert.equal(await code.textContent(), source)
  assert.ok(await code.locator('.hljs-keyword').count() > 0)
  assert.ok(await button.isEnabled())
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, 'preview.png'), scale: 'css' })
  await button.click()
  await page.waitForFunction(() => window.lastMessage.type === 'save' || document.querySelector('.error'))
  assert.equal(await page.locator('#status.error').count(), 0, await page.locator('#status').textContent())
  assert.ok(await button.isDisabled())

  const png = await page.evaluate(async () => {
    const { buffer } = window.lastMessage
    const image = await createImageBitmap(new Blob([buffer], { type: 'image/png' }))
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(image, 0, 0)
    const pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data]
    const pixels = ctx.getImageData(112, 180, image.width - 224, image.height - 292).data
    const node = document.getElementById('capture')
    return {
      width: image.width, height: image.height, expected: [node.offsetWidth * 2, node.offsetHeight * 2],
      corner: pixel(0, 0), red: pixel(131, 131), background: pixel(100, 100),
      hasText: pixels.some((value, i) => i % 4 === 0 && value > 180),
      data: canvas.toDataURL()
    }
  })
  assert.deepEqual([png.width, png.height], png.expected)
  assert.equal(png.corner[3], 0)
  assert.deepEqual(png.red, [255, 95, 90, 255])
  assert.deepEqual(png.background, [40, 44, 52, 255])
  assert.ok(png.hasText)
  const dimensions = page.locator('#size')
  assert.equal(await dimensions.textContent(), png.width / 2 + 'x' + png.height / 2)
  assert.equal(await dimensions.getAttribute('title'), 'PNG ' + png.width + ' × ' + png.height + ' px')
  const mat = page.locator('main')
  assert.match(await mat.evaluate(node => getComputedStyle(node).backgroundImage), /repeating-conic-gradient/)
  assert.equal(await code.evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)')
  const frame = await mat.boundingBox()
  const label = await dimensions.boundingBox()
  const shutter = await button.boundingBox()
  assert.equal(frame.y, 32)
  assert.equal(label.x, frame.x + 8)
  assert.equal(label.y + label.height, frame.y + frame.height - 8)
  assert.equal(shutter.width, 64)
  assert.equal(shutter.height, 64)
  assert.equal(shutter.y, frame.y + frame.height + 40)
  assert.equal(shutter.x + shutter.width / 2, frame.x + frame.width / 2)
  if (screenshotDir) fs.writeFileSync(path.join(screenshotDir, 'capture.png'), Buffer.from(png.data.split(',')[1], 'base64'))
  await send({ type: 'saveFinished', savedPath: '/Pictures/代码.png' })
  assert.ok(await button.isEnabled())
  assert.equal(await page.locator('#status').textContent(), 'Saved to /Pictures/代码.png')
  await send({ type: 'selection', text: 'let x', language: 'typescript' })
  assert.doesNotMatch(await page.locator('#status').textContent(), /代码.png/)
  await send({ type: 'selection', text: source, language: 'typescript', tabSize: 4 })

  await page.reload()
  assert.equal(await code.textContent(), source)
  assert.equal(await page.evaluate(() => window.stateWrites), 0)
  const keyword = await code.locator('.hljs-keyword').first().elementHandle()
  await send({ type: 'selection', text: source, language: 'typescript', tabSize: 4 })
  assert.ok(await keyword.evaluate(node => node.isConnected))
  assert.equal(await page.evaluate(() => window.stateWrites), 0)
  await send({ type: 'selection', text: source, language: 'plaintext', tabSize: 8 })
  assert.equal(await code.locator('span').count(), 0)
  assert.equal(await page.locator('#snippet').evaluate(n => n.style.tabSize), '8')
  assert.equal(await page.evaluate(() => window.stateWrites), 1)
  const typography = { fontFamily: "'JetBrains Mono'", fontSize: 15, lineHeight: 24, letterSpacing: 0.5 }
  await send({ type: 'typography', typography })
  const style = await code.evaluate(node => {
    const { fontFamily, fontSize, lineHeight, letterSpacing } = getComputedStyle(node)
    return { fontFamily, fontSize, lineHeight, letterSpacing }
  })
  assert.match(style.fontFamily, /JetBrains Mono/)
  assert.equal(style.fontSize, '15px')
  assert.equal(style.lineHeight, '24px')
  assert.equal(style.letterSpacing, '0.5px')
  await send({ type: 'typography', typography: {} })
  await checkMixedText(page, send, button)
  await send({ type: 'selection', text: source, language: 'typescript' })
  await page.setViewportSize({ width: 340, height: 520 })
  await page.evaluate(() => {
    document.body.className = 'vscode-light'
    const vars = { 'editor-background': '#fff', 'editor-foreground': '#151515', foreground: '#333', 'panel-border': '#ddd' }
    for (const [key, value] of Object.entries(vars)) document.body.style.setProperty('--vscode-' + key, value)
  })
  await page.waitForFunction(() => document.getElementById('size').textContent.startsWith('300x'))
  assert.ok(await code.evaluate(node => node.parentElement.scrollWidth <= node.parentElement.clientWidth))
  if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, 'narrow.png'), scale: 'css' })

  const html = '<meta charset="utf-8"><div style="background-color:#123456;color:#fff">' +
    '<div><span>&#160;</span><span style="color:#f00"> a</span></div><br>' +
    '<div><span style="font-style:italic">&#160; &#160; b</span></div></div>'
  await paste('  a\r\n\r\n\tb', html)
  assert.equal(await code.textContent(), 'a\n\n  b')
  assert.equal(await code.locator('span').first().evaluate(n => n.style.color), 'rgb(255, 0, 0)')
  await page.reload()
  assert.equal(await code.textContent(), 'a\n\n  b')
  assert.equal(await page.locator('#snippet').evaluate(n => n.style.backgroundColor), 'rgb(18, 52, 86)')
  assert.equal(await code.evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)')
  await paste('中\tX', '<div><div><span style="color:#f00">中  X</span></div></div>')
  assert.equal(await code.textContent(), '中\tX')
  assert.equal(await code.locator('span').count(), 1)
  const repeated = '<div><div><span style="color:#f00">ab</span><span style="color:#f00">cd</span>' +
    '<span style="color:#f00;font-style:italic">e</span><span style="color:#f00;font-weight:bold">f</span>' +
    '</div><div><span style="color:#f00">中  X</span></div></div>'
  await paste('abcdef\n中\tX', repeated)
  assert.deepEqual(await code.locator('span').allTextContents(), ['abcd', 'e', 'f', '中\tX'])
  assert.equal(await code.locator('span').nth(1).evaluate(n => n.style.fontStyle), 'italic')
  assert.equal(await code.locator('span').nth(2).evaluate(n => n.style.fontWeight), 'bold')
  await paste('abcdef\n中\tY', repeated)
  assert.equal(await code.textContent(), 'abcdef\n中\tY')
  assert.equal(await code.locator('span').count(), 0)
  await page.evaluate(() => sessionStorage.setItem('state', JSON.stringify({
    text: 'ab', colors: {lines: [[{text: 'a', color: '#f00'}, {text: 'b', color: '#f00'}]]}
  })))
  await page.reload()
  assert.equal(await code.textContent(), 'ab')
  assert.equal(await code.locator('span').last().evaluate(n => n.style.color), 'rgb(255, 0, 0)')
  await paste('ab')
  assert.equal(await code.locator('span').count(), 0)
  await paste('  safe', html)
  assert.equal(await code.textContent(), 'safe')
  assert.equal(await code.locator('span').count(), 0)
  await paste('  <img src=x>', '<img src="https://example.invalid/a" onerror="alert(1)">')
  assert.equal(await code.textContent(), '<img src=x>')
  assert.equal(await code.locator('img').count(), 0)
  await paste('   a\n     b')
  assert.equal(await code.textContent(), 'a\n  b')
  await paste('x'.repeat(65537))
  assert.ok(await button.isDisabled())
  assert.equal(await code.textContent(), '')
  await page.reload()
  assert.ok(await button.isDisabled())
  await paste('x\n'.repeat(600))
  assert.ok(await button.isDisabled())
  await send({ type: 'selection', text: 'const x = "<b>"', language: 'javascript' })
  assert.equal(await code.textContent(), 'const x = "<b>"')
  assert.equal(await code.locator('b').count(), 0)
  assert.ok(await button.isEnabled())
  await send({ type: 'selection', text: '   \t\r\n    ' })
  assert.ok(await button.isDisabled())
  await page.evaluate(() => sessionStorage.setItem('state', JSON.stringify({
    innerHTML: '<div><div><span style="color:#123456">    legacy</span></div></div>'
  })))
  await page.reload()
  assert.equal(await code.textContent(), 'legacy')
  assert.ok(await button.isEnabled())
  await page.route(origin + '/', route => route.fulfill({
    contentType: 'text/html', body: pageHtml.replace('lang="en"', 'lang="zh-CN"')
  }))
  await page.reload()
  assert.ok(await page.getByRole('button', { name: '保存 PNG' }).isEnabled())
  assert.equal(await page.locator('#status').textContent(), '')
  assert.equal(await page.locator('#save').getAttribute('title'), '保存 PNG')
  assert.deepEqual(errors, [])
})

// Regression for wrapped Chinese comments and syntax tokens falling into the next line.
// Compare the text pixels in the real preview at deviceScaleFactor 2 to the saved PNG.
async function checkMixedText(page, send, button) {
  const text = '//[707] 设计链表\nclass LinkNode { // 结点\n    val: number;\n    next: LinkNode | null;\n}'
  await send({ type: 'selection', language: 'typescript', text })
  await page.evaluate(() => {
    document.body.dataset.vscodeThemeId = 'Dark 2026'
    document.body.style.setProperty('--vscode-editor-font-size', '18px')
  })
  assert.equal(await page.locator('.hljs-comment').first().evaluate(n => getComputedStyle(n).color), 'rgb(139, 148, 158)')
  assert.equal(await page.locator('.hljs-keyword').first().evaluate(n => getComputedStyle(n).color), 'rgb(255, 123, 114)')
  for (const width of [270, 340, 520]) {
    if (width === 520) {
      await send({ type: 'typography', typography: { fontFamily: 'JetBrains Mono', fontSize: 15, lineHeight: 24 } })
    }
    await page.setViewportSize({ width, height: 700 })
    const preview = await page.locator('#capture').screenshot()
    await page.evaluate(() => { window.lastMessage = {} })
    await button.click()
    await page.waitForFunction(() => window.lastMessage.type === 'save' || document.querySelector('.error'))
    const result = await page.evaluate(async base64 => {
      const before = new Image()
      before.src = 'data:image/png;base64,' + base64
      await before.decode()
      const { buffer } = window.lastMessage
      const after = await createImageBitmap(new Blob([buffer], { type: 'image/png' }))
      const canvas = document.createElement('canvas')
      canvas.width = after.width
      canvas.height = after.height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      function pixels(image) {
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(image, 0, 0)
        return ctx.getImageData(112, 180, canvas.width - 224, canvas.height - 292).data
      }
      const a = pixels(before)
      const b = pixels(after)
      // Allow a one-pixel antialiasing fringe, but catch glyphs shifted between lines.
      const stride = canvas.width - 224
      const mask = pixels => {
        const bits = new Uint8Array(pixels.length / 4)
        for (let i = 0; i < bits.length; i++) {
          const p = i * 4
          bits[i] = pixels[p] + pixels[p + 1] + pixels[p + 2] > 330
        }
        return bits
      }
      const near = (bits, i) => bits[i] || bits[i - 1] || bits[i + 1] || bits[i - stride] || bits[i + stride]
      const original = mask(a)
      const exported = mask(b)
      let ink = 0
      let changed = 0
      for (let i = 0; i < original.length; i++) {
        if (original[i]) ink++
        if (original[i] && !near(exported, i) || exported[i] && !near(original, i)) changed++
      }
      return {
        ink, difference: changed / ink, preview: [before.width, before.height],
        redKeyword: b.some((v, i) => i % 4 === 0 && v === 255 && b[i + 1] === 123 && b[i + 2] === 114),
        size: [after.width, after.height], data: canvas.toDataURL()
      }
    }, preview.toString('base64'))
    if (screenshotDir) {
      fs.writeFileSync(path.join(screenshotDir, 'before-' + width + '.png'), preview)
      fs.writeFileSync(path.join(screenshotDir, 'mixed-' + width + '.png'), Buffer.from(result.data.split(',')[1], 'base64'))
    }
    assert.deepEqual(result.size, result.preview)
    assert.ok(result.redKeyword, 'the exported PNG must also use the editor theme')
    console.log(width + 'px text pixels outside 1px tolerance ' + (result.difference * 100).toFixed(2) + '%')
    assert.ok(result.ink > 1000)
    assert.ok(result.difference < 0.005, width + 'px text pixel difference ' + result.difference)
    await send({ type: 'saveFinished' })
  }
  await send({ type: 'typography', typography: {} })
  await page.evaluate(() => {
    delete document.body.dataset.vscodeThemeId
    document.body.style.setProperty('--vscode-editor-font-size', '15px')
  })
}
