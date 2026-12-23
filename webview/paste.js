'use strict'

const { dedent, dedentLines, normalizeTabSize } = require('./indent')
const { MAX_CHARS } = require('../src/snippet')

// Keep clipboard markup and restored webview state bounded, even for hostile input.
const MAX_LINES = 4096
const MAX_RUNS = 12000

/** @typedef {{text: string, color?: string, italic?: boolean, bold?: boolean}} Run */
/** @typedef {{background?: string, foreground?: string, lines: Run[][]}} Colors */
/** @typedef {{text: string, token?: HTMLElement}} RawRun */

/** @param {unknown} value */
function safeColor(value) {
  if (typeof value === 'string' && value.length <= 48 &&
      /^(?:#[a-f\d]{3,8}|rgba?\([\d.,% ]+\))$/i.test(value) && CSS.supports('color', value)) {
    return value
  }
}

// Only parse styles after checking the text. VS Code repeats a small palette
// across many tokens, so each distinct style only needs one CSSOM read per paste.
/** @param {HTMLElement | undefined} token @param {Map<string, Omit<Run, 'text'>>} cache */
function readStyle(token, cache) {
  const raw = token?.getAttribute('data-token-style')
  if (!token || !raw) return {}
  let style = cache.get(raw)
  if (!style) {
    token.style.cssText = raw
    const { color, fontStyle, fontWeight } = token.style
    style = {
      color: safeColor(color),
      italic: fontStyle === 'italic' || undefined,
      bold: fontWeight === 'bold' || Number(fontWeight) >= 600 || undefined
    }
    cache.set(raw, style)
  }
  return style
}

/** @param {HTMLDivElement} root @returns {RawRun[][] | undefined} */
function readLines(root) {
  const lines = []
  let count = 0
  for (const row of root.childNodes) {
    if (row instanceof Text && !row.data.trim()) continue
    if (!(row instanceof HTMLElement) || lines.length >= MAX_LINES) return
    /** @type {RawRun[]} */
    const runs = []
    lines.push(runs)
    // VS Code emits a standalone <br> for an empty source line.
    if (row.tagName === 'BR') continue
    if (row.tagName !== 'DIV') return
    for (const token of row.childNodes) {
      if (++count > MAX_RUNS) return
      if (token instanceof Text) {
        runs.push({ text: token.data.replace(/\u00a0/g, ' ') })
        continue
      }
      if (!(token instanceof HTMLElement) || token.childElementCount) return
      if (token.tagName === 'BR' && row.childNodes.length === 1) continue
      if (token.tagName !== 'SPAN') return
      runs.push({ text: token.textContent.replace(/\u00a0/g, ' '), token })
    }
  }
  return lines
}

// VS Code expands tabs in HTML and alternates spaces with nonbreaking spaces
// on Windows. Match each token against the original before trusting its style.
/** @param {RawRun[]} runs @param {string} source @param {number} tabSize */
function matchLine(runs, source, tabSize) {
  let offset = 0
  if (!/[\t\u00a0]/.test(source)) {
    for (const run of runs) {
      if (!source.startsWith(run.text, offset)) return false
      offset += run.text.length
    }
    return offset === source.length
  }
  let column = 0
  for (const run of runs) {
    const start = offset
    for (let index = 0; index < run.text.length;) {
      const char = source[offset++]
      if (char === '\t') {
        const width = tabSize - column % tabSize
        if (run.text[index] === '\t') index++
        else if (run.text.startsWith(' '.repeat(width), index)) index += width
        else return false
        column += width
      } else {
        if (run.text[index++] !== (char === '\u00a0' ? ' ' : char)) return false
        // VS Code expands tabs after full-width CJK characters using two columns.
        column += /[\u2e80-\ud7af\uf900-\ufaff\uff01-\uff5e\uffe0-\uffe6]/.test(char) ? 2 : 1
      }
    }
    run.text = source.slice(start, offset)
  }
  return offset === source.length
}

/**
 * @param {string} text
 * @param {string} html
 * @returns {{text: string, colors?: Colors}}
 */
function readPaste(text, html, tabSize = 4) {
  tabSize = normalizeTabSize(tabSize)
  const plain = () => ({ text: dedent(text, tabSize) })
  if (!html || html.length > 1024 * 1024 || text.length > MAX_CHARS) return plain()

  // The webview CSP blocks style attributes even inside an inert template.
  // Rename them for parsing only. No clipboard node is adopted into the page.
  const template = document.createElement('template')
  template.innerHTML = html.replace(/<[a-z][^<>]*>/gi, tag =>
    tag.replace(/\sstyle\s*=/gi, ' data-token-style='))
  const root = template.content.querySelector('div')
  const lines = root && [...template.content.children].every(child =>
    child === root || child.tagName === 'META') && readLines(root)
  if (!root || !lines || !lines.length) {
    if (!text) {
      const source = template.content.querySelector('pre, code') || template.content
      for (const tag of source.querySelectorAll('script, style, noscript')) tag.remove()
      for (const br of source.querySelectorAll('br')) br.replaceWith('\n')
      text = source.textContent || ''
    }
    return plain()
  }
  if (!text) text = lines.map(runs => runs.map(run => run.text).join('')).join('\n')
  const source = text.split(/\r\n?|\n/)
  // Copying the current line without a selection adds a newline to text/plain.
  if (source.length === lines.length + 1 && source.at(-1) === '') lines.push([])
  if (text.length > MAX_CHARS || source.length !== lines.length ||
      !lines.every((runs, i) => matchLine(runs, source[i], tabSize))) return plain()

  const edits = dedentLines(source, tabSize)
  const styles = new Map()
  const colored = lines.map((runs, i) => {
    let { skip, padding } = edits[i]
    const prefix = ' '.repeat(padding)
    source[i] = prefix + source[i].slice(skip)
    /** @type {Run[]} */
    const result = prefix ? [{ text: prefix }] : []
    for (const { text, token } of runs) {
      if (skip >= text.length) {
        skip -= text.length
        continue
      }
      const style = readStyle(token, styles)
      const previous = result.at(-1)
      const content = text.slice(skip)
      if (previous && previous.color === style.color &&
          previous.bold === style.bold && previous.italic === style.italic) {
        previous.text += content
      } else {
        result.push({ text: content, ...style })
      }
      skip = 0
    }
    return result
  })
  root.style.cssText = root.getAttribute('data-token-style') || ''
  const background = safeColor(root.style.backgroundColor)
  const foreground = safeColor(root.style.color)
  return { text: source.join('\n'), colors: { background, foreground, lines: colored } }
}

/** @param {HTMLElement} node @param {string} text @param {Colors | undefined} colors */
function applyColors(node, text, colors) {
  if (typeof text !== 'string' || !Array.isArray(colors?.lines) || !colors.lines.length ||
      colors.lines.length > MAX_LINES || text.length > MAX_CHARS) return false
  // Validate even the last token before allocating any DOM for restored state.
  let count = 0
  let offset = 0
  for (const [index, runs] of colors.lines.entries()) {
    if (!Array.isArray(runs) || (count += runs.length) > MAX_RUNS) return false
    if (index && text[offset++] !== '\n') return false
    for (const run of runs) {
      if (typeof run?.text !== 'string' || !text.startsWith(run.text, offset) ||
          run.text.includes('\n')) return false
      offset += run.text.length
    }
  }
  if (offset !== text.length) return false

  const fragment = document.createDocumentFragment()
  const templates = new Map()
  for (const [index, runs] of colors.lines.entries()) {
    if (index) fragment.append('\n')
    for (const run of runs) {
      const color = typeof run.color === 'string' && run.color.length <= 48 ? run.color : ''
      const key = (run.bold === true ? 'b' : '-') + (run.italic === true ? 'i' : '-') + color
      let span = templates.get(key)
      if (span) {
        span = span.cloneNode(false)
      } else {
        span = document.createElement('span')
        span.style.color = safeColor(color) || ''
        if (run.bold === true) span.style.fontWeight = 'bold'
        if (run.italic === true) span.style.fontStyle = 'italic'
        templates.set(key, span)
      }
      span.textContent = run.text
      fragment.append(span)
    }
  }
  node.replaceChildren(fragment)
  node.style.backgroundColor = safeColor(colors.background) || ''
  node.style.color = safeColor(colors.foreground) || ''
  return true
}

module.exports = { readPaste, applyColors }
