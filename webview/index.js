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
  const label = document.getElementById('save-label')
  if (label) label.textContent = '保存 PNG'
  size.setAttribute('aria-label', 'PNG 尺寸')
}

hljs.registerAliases(['javascriptreact'], { languageName: 'javascript' })
hljs.registerAliases(['typescriptreact'], { languageName: 'typescript' })
hljs.registerAliases(['jsonc'], { languageName: 'json' })
hljs.registerAliases(['shellscript'], { languageName: 'bash' })
hljs.registerAliases(['vue', 'svelte'], { languageName: 'xml' })

let tabSize = 4
let busy = false
let hasCode = false
let error = ''
/** @type {{text: string, language?: string} | undefined} */
let lastPlain

// Keep generic monospace after the explicit CJK fallbacks, including when
// the editor's configured font stack already ends in monospace.
function syncFont() {
  const configured = getComputedStyle(document.body).getPropertyValue('--vscode-editor-font-family')
  const families = configured.trim().replace(/(?:^|,\s*)monospace$/i, '')
  snippet.style.setProperty('--editor-font', families)
}

const fonts = new MutationObserver(syncFont)
for (const element of [document.documentElement, document.body]) {
  fonts.observe(element, { attributeFilter: ['style', 'class'] })
}
syncFont()

function updateSize() {
  const { width, height, valid } = dimensions(capture)
  const label = width + ' × ' + height + ' px'
  if (size.textContent !== label) size.textContent = label
  const disabled = busy || !valid || !hasCode
  if (save.disabled !== disabled) save.disabled = disabled
  const warning = error || (!valid && (chinese ? '图片过大，请减少选中行数或调整预览宽度。'
    : 'Image too large. Select fewer lines or resize the preview.'))
  status.classList.toggle('error', !!warning)
  const hint = chinese ? '在编辑器中选中代码，或在这里粘贴代码。' : 'Select code in the editor or paste it here.'
  const message = warning || (busy ? (chinese ? '正在保存…' : 'Saving…') : hint)
  if (status.textContent !== message) status.textContent = message
}

function warn(message) {
  error = message
  updateSize()
}

function clearPreview(message) {
  hasCode = false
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
  vscode.postMessage({ type: 'paste' })
  const text = event.clipboardData.getData('text/plain')
  if (text.length > MAX_CHARS) return tooLarge()
  const parsed = readPaste(text, event.clipboardData.getData('text/html'), tabSize)
  render({ ...parsed, tabSize })
})

save.addEventListener('click', async () => {
  if (save.disabled) return
  busy = true
  error = ''
  updateSize()
  try {
    const buffer = await capturePng(capture)
    vscode.postMessage({ type: 'save', buffer })
  } catch (cause) {
    busy = false
    warn((chinese ? '无法生成 PNG。' : 'Could not create the PNG. ') +
      (cause instanceof Error ? cause.message : String(cause)))
  }
})

window.addEventListener('message', ({ data }) => {
  switch (data?.type) {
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
      busy = false
      updateSize()
      break
  }
})

new ResizeObserver(updateSize).observe(capture)
restore(vscode.getState(), true)
if (!hasCode) render({ text: 'console.log("Hello, Snapcode Pro!")', language: 'javascript' }, 'example')
vscode.postMessage({ type: 'ready', restored: hasCode })
