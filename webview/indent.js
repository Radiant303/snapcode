'use strict'

function normalizeTabSize(value) {
  return Number.isInteger(value) && value >= 1 && value <= 32 ? value : 4
}

function advance(column, char, tabSize) {
  return column + (char === '\t' ? tabSize - column % tabSize : 1)
}

/**
 * @param {string[]} lines
 * @param {number} tabSize
 * @param {string} firstLinePrefix
 * @param {(index: number, skip: number, padding: number) => void} apply
 */
function forEachEdit(lines, tabSize, firstLinePrefix, apply) {
  tabSize = normalizeTabSize(tabSize)
  let prefix = 0
  if (lines.length > 1 && /^[ \t]+$/.test(firstLinePrefix)) {
    for (const char of firstLinePrefix) prefix = advance(prefix, char, tabSize)
  }

  // Stop as soon as a line can't reduce the shared indentation.
  let minimum = Infinity
  for (let i = 0; i < lines.length && minimum > 0; i++) {
    const line = lines[i]
    let column = i === 0 ? prefix : 0
    for (let j = 0; j < line.length && column < minimum; j++) {
      if (line[j] !== ' ' && line[j] !== '\t') {
        minimum = column
        break
      }
      column = advance(column, line[j], tabSize)
    }
  }

  // Only a shift by whole tab stops leaves the remaining tabs aligned.
  const stop = minimum % tabSize === 0 ? minimum : Infinity
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    let skip = 0
    let column = i === 0 ? prefix : 0
    // Look beyond the cut point to distinguish a blank line from a nested one.
    let start = 0
    while (line[start] === ' ' || line[start] === '\t') {
      if (column < stop) {
        column = advance(column, line[start], tabSize)
        skip++
      }
      start++
    }
    if (start === line.length) apply(i, start, 0)
    else apply(i, skip, column - minimum)
  }
}

/**
 * For each source line, skip this many UTF-16 code units, then prepend padding
 * spaces. The same edits can be applied across multiple syntax-highlighted runs.
 * @param {string[]} lines
 * @param {number} [tabSize]
 * @param {string} [firstLinePrefix] Text before the selection on its first line.
 * @returns {{skip: number, padding: number}[]}
 */
function dedentLines(lines, tabSize = 4, firstLinePrefix = '') {
  const edits = new Array(lines.length)
  forEachEdit(lines, tabSize, firstLinePrefix, (i, skip, padding) => {
    edits[i] = { skip, padding }
  })
  return edits
}

/** @param {string} text */
function dedent(text, tabSize = 4, firstLinePrefix = '') {
  const hasCR = text.includes('\r')
  if (!hasCR && !text.includes('\n')) return text.replace(/^[ \t]+/, '')
  // An unindented first line leaves only whitespace-only lines to clean up.
  if (!firstLinePrefix && /^[^ \t\r\n]/.test(text)) {
    if (hasCR) text = text.replace(/\r\n?/g, '\n')
    return text.replace(/\n[ \t]+(?=\n|$)/g, '\n')
  }

  const lines = text.split(hasCR ? /\r\n?|\n/ : '\n')
  forEachEdit(lines, tabSize, firstLinePrefix, (i, skip, padding) => {
    if (skip || padding) lines[i] = ' '.repeat(padding) + lines[i].slice(skip)
  })
  return lines.join('\n')
}

module.exports = { dedent, dedentLines, normalizeTabSize }
