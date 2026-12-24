'use strict'

const vscode = require('vscode')
const LAST_URI = 'snapcode.lastImageUri'

/** @param {vscode.Uri | undefined} uri */
async function suggestImage(uri, forceNew = false) {
  if (!uri) return
  // Limit metadata requests even when targeting a remote filesystem.
  const name = uri.path.slice(uri.path.lastIndexOf('/') + 1).replace(/\.png$/i, '')
  const match = /^(.*)-(\d{1,6})$/.exec(name)
  const stem = match ? match[1] : name
  let number = match ? Number(match[2]) : 1
  let candidate = uri
  for (let i = 0; i < 4; i++) {
    if (!forceNew || i > 0) {
      try {
        await vscode.workspace.fs.stat(candidate)
      } catch {
        // The dialog is authoritative if this provider cannot report metadata.
        return candidate
      }
    }
    candidate = vscode.Uri.joinPath(uri, '..', `${stem}-${++number}.png`)
  }
  return vscode.Uri.joinPath(uri, '..', `${stem}-${Date.now()}.png`)
}

/**
 * @param {Uint8Array} bytes
 * @param {{ state: vscode.Memento, source?: vscode.Uri, chinese: boolean,
 *           writeFile: typeof vscode.workspace.fs.writeFile, isClosed: () => boolean }} options
 */
async function saveImage(bytes, { state, source, chinese, writeFile, isClosed }) {
  const previous = state.get(LAST_URI)
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri
  const initial = typeof previous === 'string' ? vscode.Uri.parse(previous)
    : source && ['file', 'vscode-remote'].includes(source.scheme)
      ? vscode.Uri.joinPath(source, '..', 'code.png')
      : folder && vscode.Uri.joinPath(folder, 'code.png')

  let defaultUri = await suggestImage(initial)
  while (!isClosed()) {
    const uri = await vscode.window.showSaveDialog({
      defaultUri,
      filters: { 'PNG image': ['png'] },
      saveLabel: chinese ? '保存 PNG' : 'Save PNG'
    })
    if (!uri || isClosed()) return
    try {
      await writeFile(uri, bytes)
    } catch (error) {
      if (isClosed()) return
      const destination = uri.scheme === 'file' ? uri.fsPath : uri.toString()
      const detail = error instanceof Error ? error.message : String(error)
      const saveAs = chinese ? '另存为…' : 'Save As…'
      const message = chinese
        ? `无法写入 ${destination}。可选择其他文件夹，无需重新截图。`
        : `Could not write ${destination}. Choose another folder to save the same capture.`
      const choice = await vscode.window.showErrorMessage(message, { modal: true, detail }, saveAs)
      if (choice !== saveAs || isClosed()) return
      defaultUri = await suggestImage(uri, true)
      continue
    }
    // A settings storage failure must never show an already saved image as failed.
    try {
      await state.update(LAST_URI, uri.toString())
    } catch (error) {
      console.warn('Snapcode Pro could not remember the save location', error)
    }
    return uri
  }
}

module.exports = { saveImage }
