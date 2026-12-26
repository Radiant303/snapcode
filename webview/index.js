'use strict'

const hljs = require('highlight.js/lib/common').default
const { MAX_CHARS } = require('../src/snippet')
const { dedent, normalizeTabSize } = require('./indent')
const { readPaste, applyColors } = require('./paste')
const { dimensions, capturePng } = require('./export')
const styles = require('./index.css')

const sheet = new CSSStyleSheet()
sheet.replaceSync(styles)
document.adoptedStyleSheets = [sheet]

const vscode = acquireVsCodeApi()
const capture = /** @type {HTMLElement} */ (document.getElementById('capture'))
const snippet = /** @type {HTMLElement} */ (document.getElementById('snippet'))
const code = /** @type {HTMLElement} */ (document.getElementById('code'))
const size = /** @type {HTMLElement} */ (document.getElementById('size'))
const status = /** @type {HTMLElement} */ (document.getElementById('status'))
const save = /** @type {HTMLButtonElement} */ (document.getElementById('save'))
const chinese = document.documentElement.lang === 'zh-CN'
if (chinese) {
  save.title = '保存 PNG'
  save.setAttribute('aria-label', save.title)
  size.setAttribute('aria-label', '预览尺寸')
}

hljs.registerAliases(['javascriptreact'], { languageName: 'javascript' })
hljs.registerAliases(['typescriptreact'], { languageName: 'typescript' })
hljs.registerAliases(['jsonc'], { languageName: 'json' })
hljs.registerAliases(['shellscript'], { languageName: 'bash' })
hljs.registerAliases(['vue', 'svelte'], { languageName: 'xml' })

let tabSize = 4
let operation = ''
let revision = 0
let hasCode = false
let error = ''
let notice = ''
/** @type {{text: string, language?: string} | undefined} */
let lastPlain

// Keep generic monospace after the explicit CJK fallbacks, including when
// the editor's configured font stack already ends in monospace.
let editorFont = ''
function syncFont() {
  const configured = editorFont || getComputedStyle(document.body).getPropertyValue('--vscode-editor-font-family')
  const families = configured.trim().replace(/(?:^|,\s*)monospace$/i, '')
  snippet.style.setProperty('--editor-font', families)
}

function applyTypography({ fontFamily, fontSize, fontWeight, lineHeight, letterSpacing }) {
  editorFont = fontFamily || ''
  syncFont()
  snippet.style.fontSize = fontSize ? fontSize + 'px' : ''
  snippet.style.fontWeight = fontWeight || ''
  snippet.style.lineHeight = lineHeight ? lineHeight + 'px' : ''
  snippet.style.letterSpacing = Number.isFinite(letterSpacing) ? letterSpacing + 'px' : ''
}

const fonts = new MutationObserver(syncFont)
for (const element of [document.documentElement, document.body]) {
  fonts.observe(element, { attributeFilter: ['style', 'class'] })
}
syncFont()

function updateSize() {
  const { width, height, valid } = dimensions(capture)
  const label = width / 2 + 'x' + height / 2
  if (size.textContent !== label) {
    size.textContent = label
    size.title = 'PNG ' + width + ' × ' + height + ' px'
  }
  const disabled = !!operation || !valid || !hasCode
  if (save.disabled !== disabled) save.disabled = disabled
  const warning = error || (!valid && (chinese ? '图片过大，请减少选中行数或调整预览宽度。'
    : 'Image too large. Select fewer lines or resize the preview.'))
  status.classList.toggle('error', !!warning)
  const message = warning || notice
  if (status.textContent !== message) status.textContent = message
}

function warn(message) {
  error = message
  updateSize()
}

function clearPreview(message) {
  revision++
  hasCode = false
  notice = ''
  snippet.style.backgroundColor = ''
  lastPlain = undefined
  code.replaceChildren()
  vscode.setState(null)
  warn(message)
}

function tooLarge() {
  clearPreview(chinese ? '代码过长，请选择不超过 65,536 个字符的片段。'
    : 'Select or paste a smaller snippet (up to 65,536 characters).')
}

/** @param {'new' | 'restored' | 'example'} [source] */
function render(state, source = 'new') {
  const { text, language, colors } = state
  if (typeof text !== 'string') return
  if (text.length > MAX_CHARS) return tooLarge()
  if (!text.trim()) return clearPreview(chinese ? '没有可截图的代码。' : 'No code to capture.')
  const nextTabSize = normalizeTabSize(state.tabSize)
  // Different editor ranges may produce the same text after removing indentation.
  if (hasCode && !error && !colors && lastPlain?.text === text &&
      lastPlain.language === language && tabSize === nextTabSize) return
  revision++
  notice = ''
  error = ''
  tabSize = nextTabSize
  snippet.style.tabSize = String(tabSize)
  snippet.style.backgroundColor = ''
  code.style.backgroundColor = ''
  code.style.color = ''
  if (colors && applyColors(code, text, colors)) {
    lastPlain = undefined
    snippet.style.backgroundColor = code.style.backgroundColor
    code.style.backgroundColor = ''
  } else {
    lastPlain = { text, language }
    if (text.length <= 32768 && typeof language === 'string' && hljs.getLanguage(language)) {
      // Only the trusted highlighter emits markup. Clipboard/state HTML never reaches the live DOM.
      code.innerHTML = hljs.highlight(text, { language, ignoreIllegals: true }).value
    } else code.textContent = text
  }
  hasCode = source !== 'example'
  if (source === 'new') vscode.setState({ text, language, colors, tabSize })
  updateSize()
}

function restore(state, local = false) {
  if (typeof state?.text === 'string') render(state, local ? 'restored' : 'new')
  else if (typeof state?.innerHTML === 'string') render(readPaste('', state.innerHTML))
}

document.addEventListener('paste', event => {
  if (!event.clipboardData) return
  event.preventDefault()
  const text = event.clipboardData.getData('text/plain')
  if (text.length > MAX_CHARS) return tooLarge()
  const parsed = readPaste(text, event.clipboardData.getData('text/html'), tabSize)
  // An image-only paste can also include HTML with just an <img>.
  if (!text && !parsed.text.trim()) return
  vscode.postMessage({ type: 'paste' })
  render({ ...parsed, tabSize })
})

async function previewPng(original) {
  await document.fonts.ready
  if (original !== revision) throw new Error(chinese ? '预览已更改。' : 'Preview changed.')
  return capturePng(capture)
}

// File-based clipboard writes complete in the local desktop extension host.
// A fresh request id prevents a delayed response from clearing a new preview.
/** @param {ArrayBuffer} buffer */
function copyOriginalPng(buffer) {
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID()
    function finish(ok) {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      if (ok) resolve(undefined)
      else reject(new Error(chinese ? 'Windows 剪贴板写入失败。' : 'Windows clipboard write failed.'))
    }
    function receive({ data }) {
      if (data?.type === 'clipboardResult' && data.id === id) finish(data.ok === true)
    }
    const timer = setTimeout(() => finish(false), 15000)
    window.addEventListener('message', receive)
    vscode.postMessage({ type: 'copyPng', id, buffer })
  })
}

/** @param {'copy' | 'cut'} action */
async function copyImage(action) {
  if (save.disabled) return
  const cut = action === 'cut'
  const original = revision
  operation = action
  error = ''
  notice = chinese ? '正在复制图片…' : 'Copying image…'
  updateSize()
  try {
    if (document.body.dataset.clipboard === 'png') {
      const png = await previewPng(original)
      await copyOriginalPng(await png.arrayBuffer())
    } else {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error(chinese ? '当前环境不支持复制图片。' : 'Image clipboard unavailable.')
      }
      // Let browsers start the write while the user gesture is still active.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': previewPng(original) })])
    }
    // A different selection or paste may have arrived during the write.
    if (revision !== original) return
    if (cut) {
      clearPreview('')
      vscode.postMessage({ type: 'cut' })
    }
    notice = cut ? (chinese ? '图片已剪切到剪贴板。' : 'Image cut to clipboard.')
      : (chinese ? '图片已复制到剪贴板。' : 'Image copied to clipboard.')
  } catch (cause) {
    if (revision !== original) return
    notice = ''
    error = (chinese ? '无法复制图片，请重试或保存 PNG。' : 'Could not copy the image. Retry or save the PNG. ') +
      (cause instanceof Error ? cause.message : String(cause))
  } finally {
    operation = ''
    updateSize()
  }
}

// The native menu dispatches clipboard events, even without a text selection.
for (const action of /** @type {const} */ (['copy', 'cut'])) {
  document.addEventListener(action, event => {
    if (!hasCode) return
    event.preventDefault()
    void copyImage(action)
  })
}

// Handle shortcuts locally. VS Code can miss the round trip through the host
// just after focus moves from the editor. Do not also forward the same key.
document.addEventListener('keydown', event => {
  if (!hasCode || event.defaultPrevented || event.altKey || event.shiftKey ||
      event.ctrlKey === event.metaKey) return
  const key = event.key.toLowerCase()
  if (key !== 'c' && key !== 'x') return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat) void copyImage(key === 'x' ? 'cut' : 'copy')
})

save.addEventListener('click', async () => {
  if (save.disabled) return
  operation = 'save'
  error = ''
  notice = chinese ? '正在保存…' : 'Saving…'
  updateSize()
  try {
    const png = await previewPng(revision)
    vscode.postMessage({ type: 'save', buffer: await png.arrayBuffer() })
  } catch (cause) {
    operation = ''
    notice = ''
    warn((chinese ? '无法生成 PNG。' : 'Could not create the PNG. ') +
      (cause instanceof Error ? cause.message : String(cause)))
  }
})

window.addEventListener('message', ({ data }) => {
  if (data?.typography) applyTypography(data.typography)
  switch (data?.type) {
    case 'clipboardMode':
      document.body.dataset.clipboard = data.mode
      break
    case 'selection':
      render({ ...data, text: dedent(data.text, data.tabSize, data.prefix) })
      break
    case 'tooLarge':
      tooLarge()
      break
    case 'restore':
      if (!hasCode) restore(data.state)
      break
    case 'saveFinished':
      if (operation !== 'save') break
      operation = ''
      notice = data.savedPath ? (chinese ? '已保存到 ' : 'Saved to ') + data.savedPath : ''
      updateSize()
      break
  }
})

new ResizeObserver(updateSize).observe(capture)
restore(vscode.getState(), true)
if (!hasCode) render({ text: 'console.log("Hello, Snapcode Pro!")', language: 'javascript' }, 'example')
vscode.postMessage({ type: 'ready', restored: hasCode })
