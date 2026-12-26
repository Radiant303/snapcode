'use strict'

const vscode = require('vscode')
const { selectionMessage, pngBytes } = require('./snippet')
const { saveImage } = require('./save')
const { editorTypography } = require('./typography')
const template = require('../webview/index.html')

const VIEW_TYPE = 'snapcode'

/**
 * @param {vscode.ExtensionContext} context
 * @param {typeof vscode.workspace.fs.writeFile} [writeFile]
 * @param {(bytes: Uint8Array) => Promise<void>} [writeClipboard]
 */
function activate(context, writeFile = (uri, bytes) => vscode.workspace.fs.writeFile(uri, bytes), writeClipboard) {
  const assets = vscode.Uri.joinPath(context.extensionUri, 'dist')
  const chinese = /^zh(-cn|-hans)?$/i.test(vscode.env.language)
  const options = { enableScripts: true, localResourceRoots: [assets] }
  function clipboardMode() {
    return writeClipboard && vscode.workspace.getConfiguration('snapcode').get('windowsCopyAsPngFile') !== false
      ? 'png' : 'browser'
  }
  /** @type {ReturnType<typeof attach> | undefined} */
  let current

  /**
   * @param {vscode.WebviewPanel} panel
   * @param {ReturnType<typeof selectionMessage> | {type: 'restore', state: unknown}} [initial]
   */
  function attach(panel, initial) {
    const { webview } = panel
    const listeners = []
    let pending = initial
    let ready = false
    let disposed = false
    let saving = false
    let copying = false
    let source = vscode.window.activeTextEditor?.document.uri
    let languageId = vscode.window.activeTextEditor?.document.languageId
    const state = initial && 'state' in initial ? initial.state : undefined
    if (state && typeof state === 'object' && 'language' in state && typeof state.language === 'string') {
      languageId = state.language
    }
    /** @type {ReturnType<typeof editorTypography>} */
    let typography
    /** @type {{document: WeakRef<vscode.TextDocument>, version: number, selection: vscode.Selection,
     * language: string, tabSize: string | number | undefined} | undefined} */
    let last
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer

    async function send(message) {
      if (disposed) return
      const snapshot = last
      // A panel can be hidden between the visibility check and delivery.
      // Only invalidate the selection corresponding to this message.
      try {
        const delivered = await webview.postMessage(message)
        if (!delivered && snapshot === last) last = undefined
      } catch (error) {
        if (snapshot === last) last = undefined
        if (!disposed) console.error('Snapcode Pro webview message failed', error)
      }
    }

    // Keep the source scope even while the webview has focus. Read the
    // settings on delivery so a hidden panel never replays stale metrics.
    /** @param {typeof initial} [message] */
    function sendPreview(message) {
      const scope = languageId ? { uri: source, languageId } : source
      typography ??= editorTypography(vscode.workspace.getConfiguration('editor', scope))
      if (message || typography) return send({ ...(message || { type: 'typography' }), typography })
    }

    /** @param {vscode.TextEditor | undefined} editor */
    function update(editor) {
      clearTimeout(timer)
      if (!editor || editor.selection.isEmpty || editor.document.isClosed) return
      const { document, selection, options } = editor
      const { version, languageId: language } = document
      const { tabSize } = options
      // Deduplicate before reading any source text. Never retain a closed document.
      if (last && last.document.deref() === document && last.version === version &&
          selection.isEqual(last.selection) && last.language === language && last.tabSize === tabSize) return
      if (source !== document.uri || languageId !== language) typography = undefined
      source = document.uri
      languageId = language
      last = { document: new WeakRef(document), version, selection, language, tabSize }
      const message = selectionMessage(editor)
      if (ready && panel.visible) void sendPreview(message)
      else pending = message
    }

    async function save(buffer) {
      if (saving) return
      saving = true
      let savedPath
      try {
        const bytes = pngBytes(buffer)
        if (!bytes) throw new Error('Invalid or oversized PNG.')
        const uri = await saveImage(bytes, {
          state: context.workspaceState, source, chinese, writeFile, isClosed: () => disposed
        })
        if (uri) savedPath = uri.scheme === 'file' ? uri.fsPath : uri.toString()
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        void vscode.window.showErrorMessage((chinese ? 'Snapcode Pro 无法保存 PNG。' : 'Snapcode Pro could not save the PNG. ') + detail)
      } finally {
        saving = false
        await send({ type: 'saveFinished', savedPath })
      }
    }

    async function copyPng({ id, buffer }) {
      if (!writeClipboard || typeof id !== 'string' || id.length > 64) return
      const bytes = pngBytes(buffer)
      if (!bytes || copying || !panel.visible || clipboardMode() !== 'png') {
        return send({ type: 'clipboardResult', id, ok: false })
      }
      copying = true
      try {
        await writeClipboard(bytes)
        await send({ type: 'clipboardResult', id, ok: true })
      } catch (error) {
        console.warn('Snapcode Pro could not copy the original PNG', error)
        await send({ type: 'clipboardResult', id, ok: false })
      } finally {
        copying = false
      }
    }

    webview.options = options
    listeners.push(
      webview.onDidReceiveMessage(message => {
        switch (message?.type) {
          case 'ready': {
            ready = true
            const initialMessage = pending
            pending = undefined
            return sendPreview(initialMessage?.type === 'restore' && message.restored ? undefined : initialMessage)
          }
          case 'paste':
            clearTimeout(timer)
            last = undefined
            break
          case 'cut':
            // Allow reopening the same selection after the preview was cleared.
            last = undefined
            break
          case 'save':
            return save(message.buffer)
          case 'copyPng':
            return copyPng(message)
        }
      }),
      panel.onDidChangeViewState(() => {
        if (!panel.visible) {
          last = undefined
          ready = false
          clearTimeout(timer)
        }
      }),
      vscode.workspace.onDidChangeConfiguration(event => {
        if (writeClipboard && event.affectsConfiguration('snapcode.windowsCopyAsPngFile')) {
          void send({ type: 'clipboardMode', mode: clipboardMode() })
        }
        if (!event.affectsConfiguration('editor')) return
        typography = undefined
        if (ready && panel.visible) void sendPreview()
      }),
      vscode.window.onDidChangeTextEditorSelection(({ textEditor }) => {
        if (!panel.visible || textEditor !== vscode.window.activeTextEditor) return
        clearTimeout(timer)
        if (!textEditor.selection.isEmpty) {
          timer = setTimeout(() => update(textEditor), 100)
        }
      }),
      panel.onDidDispose(() => {
        disposed = true
        clearTimeout(timer)
        for (const listener of listeners) listener.dispose()
        if (current?.panel === panel) current = undefined
      })
    )
    webview.html = template
      .replace('lang="en"', chinese ? 'lang="zh-CN"' : 'lang="en"')
      .replace('{{clipboard}}', clipboardMode())
      .replace('{{cspSource}}', webview.cspSource)
      .replace('{{script}}', webview.asWebviewUri(vscode.Uri.joinPath(assets, 'index.js')).toString())
    return { panel, update }
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('snapcode.activate', () => {
      const editor = vscode.window.activeTextEditor
      const preserveFocus = !!editor && !editor.selection.isEmpty
      if (current) {
        current.panel.reveal(undefined, preserveFocus)
      } else {
        const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Snapcode Pro',
          { viewColumn: vscode.ViewColumn.Beside, preserveFocus }, options)
        current = attach(panel)
      }
      current.update(editor)
    }),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
      async deserializeWebviewPanel(panel, state) {
        // The webview also restores getState() when switching between tabs.
        if (current) return panel.dispose()
        current = attach(panel, { type: 'restore', state })
      }
    }),
    { dispose: () => current?.panel.dispose() }
  )
}

module.exports = { activate }
