'use strict'

const vscode = require('vscode')
const { selectionMessage, pngBytes } = require('./snippet')
const template = require('../webview/index.html')

const VIEW_TYPE = 'snapcode'
const LAST_URI = 'snapcode.lastImageUri'

/** @param {vscode.ExtensionContext} context */
function activate(context) {
  const assets = vscode.Uri.joinPath(context.extensionUri, 'dist')
  const chinese = /^zh(-cn|-hans)?$/i.test(vscode.env.language)
  const options = { enableScripts: true, localResourceRoots: [assets] }
  const source = vscode.window.activeTextEditor?.document.uri
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri
  const defaultImage = source && ['file', 'vscode-remote'].includes(source.scheme)
    ? vscode.Uri.joinPath(source, '..', 'code.png')
    : folder && vscode.Uri.joinPath(folder, 'code.png')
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
      last = { document: new WeakRef(document), version, selection, language, tabSize }
      const message = selectionMessage(editor)
      if (ready && panel.visible) void send(message)
      else pending = message
    }

    async function save(buffer) {
      if (saving) return
      saving = true
      try {
        const bytes = pngBytes(buffer)
        if (!bytes) throw new Error('Invalid or oversized PNG.')
        const previous = context.workspaceState.get(LAST_URI)
        const defaultUri = typeof previous === 'string' ? vscode.Uri.parse(previous) : defaultImage
        const uri = await vscode.window.showSaveDialog({
          defaultUri,
          filters: { 'PNG image': ['png'] },
          saveLabel: chinese ? '保存 PNG' : 'Save PNG'
        })
        if (!uri || disposed) return
        await vscode.workspace.fs.writeFile(uri, bytes)
        await context.workspaceState.update(LAST_URI, uri.toString())
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error)
        void vscode.window.showErrorMessage((chinese ? 'Snapcode Pro 无法保存 PNG。' : 'Snapcode Pro could not save the PNG. ') + detail)
      } finally {
        saving = false
        await send({ type: 'saveFinished' })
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
            if (initialMessage && !(initialMessage.type === 'restore' && message.restored)) {
              return send(initialMessage)
            }
            break
          }
          case 'paste':
            last = undefined
            clearTimeout(timer)
            break
          case 'save':
            return save(message.buffer)
        }
      }),
      panel.onDidChangeViewState(() => {
        if (!panel.visible) {
          last = undefined
          ready = false
          clearTimeout(timer)
        }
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
