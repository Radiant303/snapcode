'use strict'

// Bound work before extracting a selection, parsing clipboard data or allocating a canvas.
const MAX_CHARS = 65536
const MAX_SIDE = 16384
const MAX_PIXELS = 16 * 1024 * 1024
const PNG_HEADER = [137, 80, 78, 71, 13, 10, 26, 10]

function fitsCanvas(width, height) {
  return width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE &&
    width * height <= MAX_PIXELS
}

function pngBytes(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 33 ||
      buffer.byteLength > MAX_PIXELS * 4 + 1024 * 1024) return
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  if (PNG_HEADER.every((value, i) => bytes[i] === value) &&
      view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452 && // IHDR
      fitsCanvas(view.getUint32(16), view.getUint32(20))) return bytes
}

/** @param {import('vscode').TextEditor | undefined} editor */
function selectionMessage(editor) {
  if (!editor || editor.selection.isEmpty) return
  const { document, selection, options } = editor
  const { start, end } = selection
  if (document.offsetAt(end) - document.offsetAt(start) > MAX_CHARS) {
    return { type: 'tooLarge' }
  }
  let prefix = ''
  if (start.line !== end.line && start.character > 0 && start.character <= MAX_CHARS) {
    const line = document.lineAt(start.line)
    if (start.character <= line.firstNonWhitespaceCharacterIndex) {
      prefix = line.text.slice(0, start.character)
    }
  }
  return {
    type: 'selection',
    text: document.getText(selection),
    language: document.languageId,
    tabSize: options.tabSize,
    prefix
  }
}

module.exports = { MAX_CHARS, fitsCanvas, pngBytes, selectionMessage }
