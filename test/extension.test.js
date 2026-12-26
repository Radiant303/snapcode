'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { posix } = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const { fitsCanvas, pngBytes, selectionMessage, MAX_CHARS } = require('../src/snippet')

const png = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'
))

test('PNG transfer checks dimensions and signature without copying the bytes', () => {
  assert.equal(pngBytes(png.buffer).buffer, png.buffer)
  assert.equal(pngBytes(png.buffer.slice(0, 8)), undefined)
  assert.equal(pngBytes('137,80,78,71'), undefined)
  const bad = png.slice()
  bad[0] = 1
  assert.equal(pngBytes(bad.buffer), undefined)
  const huge = png.slice()
  new DataView(huge.buffer).setUint32(16, 16385)
  assert.equal(pngBytes(huge.buffer), undefined)
  assert.equal(fitsCanvas(4096, 4096), true)
  assert.equal(fitsCanvas(4096, 4097), false)
})

test('large selections are rejected before the document is copied', () => {
  const editor = {
    selection: { start: 0, end: MAX_CHARS + 1 },
    document: { offsetAt: pos => pos, getText: () => assert.fail('unexpected copy') }
  }
  assert.deepEqual(selectionMessage(editor), { type: 'tooLarge' })
  assert.equal(selectionMessage(undefined), undefined)
})

function event() {
  const listeners = new Set()
  const subscribe = callback => {
    listeners.add(callback)
    return { dispose: () => listeners.delete(callback) }
  }
  subscribe.fire = value => Promise.all([...listeners].map(callback => callback(value)))
  subscribe.count = () => listeners.size
  return subscribe
}

function uri(value) {
  const url = new URL(value)
  return {
    scheme: url.protocol.slice(0, -1), path: url.pathname, fsPath: decodeURIComponent(url.pathname),
    toString: () => url.href
  }
}

// Exercise the packaged entry point against just the VS Code interfaces it uses.
function fixture(t, writeClipboard) {
  const selection = event()
  const receive = event()
  const sent = []
  const writes = []
  const errors = []
  const state = new Map()
  const panel = {
    webview: {
      asWebviewUri: path => 'https://test.invalid/' + path,
      cspSource: 'https://test.invalid',
      onDidReceiveMessage: receive,
      postMessage: message => { sent.push(message); return Promise.resolve(true) }
    },
    visible: true, onDidChangeViewState: event(), onDidDispose: event(),
    reveal() { this.visible = true },
    dispose() { return this.onDidDispose.fire() }
  }
  const editor = {
    selection: {
      start: { line: 0, character: 4 }, end: { line: 1, character: 6 },
      isEqual(other) {
        return this.start.line === other.start.line && this.start.character === other.start.character &&
          this.end.line === other.end.line && this.end.character === other.end.character
      }
    },
    options: { tabSize: 2 },
    document: {
      uri: uri('file:///project/example.ts'),
      version: 1,
      languageId: 'typescript',
      offsetAt: pos => pos.line * 10 + pos.character,
      getText: () => 'x\n      y',
      lineAt: () => ({ text: '    x', firstNonWhitespaceCharacterIndex: 4 })
    }
  }
  let capture
  let created = 0
  const vscode = {
    env: { language: 'zh-cn' },
    Uri: {
      parse: uri,
      joinPath(base, ...parts) {
        if (typeof base === 'string') return [base, ...parts].join('/')
        const url = new URL(base)
        url.pathname = posix.join(url.pathname, ...parts)
        return uri(url)
      }
    },
    ViewColumn: { Beside: -2 },
    commands: { registerCommand(id, handler) { assert.equal(id, 'snapcode.activate'); capture = handler } },
    workspace: {
      getConfiguration: () => ({ get: () => undefined }),
      onDidChangeConfiguration: event(),
      fs: {
        async stat(target) {
          if (writes.some(entry => entry.uri.toString() === target.toString())) return {}
          throw new Error('Not found')
        },
        writeFile: async (uri, bytes) => writes.push({ uri, bytes })
      }
    },
    window: {
      activeTextEditor: editor,
      createWebviewPanel() { created++; return panel },
      onDidChangeTextEditorSelection: selection,
      registerWebviewPanelSerializer(id, serializer) { this.serializer = serializer },
      showErrorMessage(message, options) { errors.push(message + (options?.detail || '')) },
      showSaveDialog: async () => undefined
    }
  }
  const module = {}
  vm.runInNewContext(readFileSync('dist/extension.js', 'utf8'), {
    module, require(name) { assert.equal(name, 'vscode'); return vscode },
    ArrayBuffer, Uint8Array, DataView, Error, setTimeout, clearTimeout
  })
  const context = {
    extensionUri: 'extension', subscriptions: [],
    workspaceState: { get: key => state.get(key), update: (key, value) => state.set(key, value) }
  }
  module.exports.activate(context, undefined, writeClipboard)
  t.after(() => context.subscriptions.at(-1).dispose())
  return { capture, created: () => created, panel, sent, selection, receive, writes, errors, vscode, editor, context, state }
}

test('commands reuse a panel, wait for readiness, and dispose selection listeners', async t => {
  const app = fixture(t)
  app.capture()
  app.capture()
  assert.equal(app.created(), 1)
  assert.equal(app.selection.count(), 1)
  assert.equal(app.sent.length, 0)
  assert.match(app.panel.webview.html, /lang="zh-CN"/)
  assert.match(app.panel.webview.html, /https:\/\/test.invalid\/extension\/dist\/index.js/)
  await app.receive.fire({ type: 'ready' })
  assert.equal(app.sent.length, 1)
  assert.equal(app.sent[0].prefix, '    ')
  assert.equal(app.sent[0].text, 'x\n      y')
  app.panel.visible = false
  await app.panel.onDidChangeViewState.fire()
  app.capture()
  assert.equal(app.sent.length, 1)
  await app.receive.fire({ type: 'ready' })
  assert.equal(app.sent.length, 2)
  await app.panel.dispose()
  assert.equal(app.selection.count(), 0)
  assert.equal(app.receive.count(), 0)
})

test('dragging reads only the final selection and manual paste cancels a pending update', async t => {
  const app = fixture(t)
  app.capture()
  await app.receive.fire({ type: 'ready' })
  let reads = 0
  app.editor.document.version++
  app.editor.document.getText = () => { reads++; return 'changed' }
  for (let n = 0; n < 50; n++) await app.selection.fire({ textEditor: app.editor })
  assert.equal(reads, 0)
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.equal(reads, 1)
  assert.equal(app.sent.at(-1).text, 'changed')
  await app.selection.fire({ textEditor: app.editor })
  await app.receive.fire({ type: 'paste' })
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.equal(reads, 1)
})

test('preview tracks source typography without re-reading or recoloring the selection', async t => {
  const app = fixture(t)
  const editorSettings = { fontSize: 15, lineHeight: 1.6 }
  app.vscode.workspace.getConfiguration = (section, scope) => {
    assert.equal(section, 'editor')
    assert.equal(scope.uri, app.editor.document.uri)
    assert.equal(scope.languageId, 'typescript')
    return { get: key => editorSettings[key] }
  }
  app.capture()
  await app.receive.fire({ type: 'ready' })
  assert.equal(app.sent[0].typography.lineHeight, 24)
  app.vscode.window.activeTextEditor = undefined
  app.editor.document.getText = () => assert.fail('unexpected selection read')
  editorSettings.lineHeight = 26
  await app.vscode.workspace.onDidChangeConfiguration.fire({ affectsConfiguration: key => key === 'editor' })
  assert.equal(app.sent.length, 2)
  assert.equal(app.sent[1].type, 'typography')
  assert.equal(app.sent[1].typography.lineHeight, 26)
  await app.panel.dispose()
  assert.equal(app.vscode.workspace.onDidChangeConfiguration.count(), 0)
})

test('unchanged selections avoid document reads until the source or preview changes', async t => {
  const app = fixture(t)
  const { editor } = app
  let reads = 0
  editor.document.getText = () => { reads++; return 'same code' }
  app.capture()
  await app.receive.fire({ type: 'ready' })
  for (let i = 0; i < 10; i++) {
    editor.selection = { ...editor.selection }
    app.capture()
  }
  assert.equal(reads, 1)
  assert.equal(app.sent.length, 1)
  editor.selection = { ...editor.selection, end: { line: 1, character: 7 } }
  app.capture()
  editor.options.tabSize = 8
  app.capture()
  editor.document.languageId = 'javascript'
  app.capture()
  editor.document.version++
  app.capture()
  editor.document = { ...editor.document }
  app.capture()
  await app.receive.fire({ type: 'paste' })
  app.capture()
  await app.receive.fire({ type: 'cut' })
  app.capture()
  assert.equal(reads, 8)
  assert.equal(app.sent.length, 8)
})

test('only send the serialized preview when the webview has no local state', async t => {
  for (const restored of [false, true]) {
    const app = fixture(t)
    const state = { text: 'saved snippet' }
    await app.vscode.window.serializer.deserializeWebviewPanel(app.panel, state)
    await app.receive.fire({ type: 'ready', restored })
    assert.equal(app.sent.length, restored ? 0 : 1)
    if (!restored) assert.equal(app.sent[0].state, state)
  }
})

test('a dropped webview message does not suppress retrying the same selection', async t => {
  const app = fixture(t)
  app.capture()
  const { webview } = app.panel
  const send = webview.postMessage
  webview.postMessage = async () => false
  await app.receive.fire({ type: 'ready' })
  webview.postMessage = send
  app.capture()
  assert.equal(app.sent.length, 1)
  assert.equal(app.sent[0].type, 'selection')
})

test('native clipboard sends the original PNG and acknowledges only completed writes', async t => {
  const writes = []
  const { promise, resolve } = Promise.withResolvers()
  const app = fixture(t, async bytes => {
    writes.push(bytes)
    if (writes.length === 1) await promise
  })
  app.capture()
  assert.match(app.panel.webview.html, /data-clipboard="png"/)
  const copy = id => app.receive.fire({ type: 'copyPng', id, buffer: png.buffer })
  const first = copy('first')
  assert.deepEqual(writes, [png])
  assert.equal(writes[0].buffer, png.buffer)
  assert.equal(app.sent.length, 0)

  await copy('concurrent')
  assert.equal(writes.length, 1)
  assert.equal(app.sent.length, 1)
  assert.deepEqual({ ...app.sent[0] }, { type: 'clipboardResult', id: 'concurrent', ok: false })
  resolve()
  await first
  assert.equal(app.sent.length, 2)
  assert.deepEqual({ ...app.sent[1] }, { type: 'clipboardResult', id: 'first', ok: true })
})

test('native clipboard skips invalid and hidden requests, then recovers after a write failure', async t => {
  let writes = 0
  const app = fixture(t, async () => {
    if (++writes === 1) throw new Error('Clipboard unavailable')
  })
  app.capture()
  const copy = (id, buffer = png.buffer) => app.receive.fire({ type: 'copyPng', id, buffer })
  await copy(null)
  await copy('x'.repeat(65))
  assert.equal(app.sent.length, 0)
  await copy('invalid', png.buffer.slice(0, 8))
  app.panel.visible = false
  await copy('hidden')
  assert.equal(writes, 0)
  app.panel.visible = true
  await copy('failed')
  await copy('retry')
  assert.equal(writes, 2)
  assert.deepEqual(app.sent.map(message => ({ ...message })), [
    { type: 'clipboardResult', id: 'invalid', ok: false },
    { type: 'clipboardResult', id: 'hidden', ok: false },
    { type: 'clipboardResult', id: 'failed', ok: false },
    { type: 'clipboardResult', id: 'retry', ok: true }
  ])
})

test('web host uses the browser clipboard and ignores native PNG requests', async t => {
  const app = fixture(t)
  app.capture()
  assert.match(app.panel.webview.html, /data-clipboard="browser"/)
  await app.receive.fire({ type: 'copyPng', id: 'web', buffer: png.buffer })
  assert.equal(app.sent.length, 0)
  assert.equal(app.writes.length, 0)
})

test('switching to bitmap compatibility disables native file writes immediately', async t => {
  let writes = 0
  const app = fixture(t, async () => { writes++ })
  app.capture()
  app.vscode.workspace.getConfiguration = () => ({ get: () => false })
  await app.vscode.workspace.onDidChangeConfiguration.fire({
    affectsConfiguration: key => key === 'snapcode.windowsCopyAsPngFile'
  })
  assert.deepEqual({ ...app.sent.at(-1) }, { type: 'clipboardMode', mode: 'browser' })
  await app.receive.fire({ type: 'copyPng', id: 'late', buffer: png.buffer })
  assert.equal(app.sent.at(-1).ok, false)
  assert.equal(writes, 0)
})

test('save handles cancellation, validation, virtual URIs, and write errors', async t => {
  const app = fixture(t)
  app.capture()
  const save = () => app.receive.fire({ type: 'save', buffer: png.buffer })
  await save()
  assert.equal(app.writes.length, 0)
  assert.equal(app.sent.at(-1).type, 'saveFinished')
  await app.receive.fire({ type: 'save', buffer: 'invalid' })
  assert.equal(app.errors.length, 1)
  const output = uri('memfs:/code.png')
  app.vscode.window.showSaveDialog = async () => output
  await save()
  assert.deepEqual(app.writes, [{ uri: output, bytes: png }])
  assert.equal(app.sent.at(-1).savedPath, 'memfs:/code.png')
  app.vscode.window.showSaveDialog = async options => {
    assert.equal(options.defaultUri.toString(), 'memfs:/code-2.png')
    return options.defaultUri
  }
  app.vscode.workspace.fs.writeFile = async () => { throw new Error('disk full') }
  await save()
  assert.match(app.errors.at(-1), /disk full/)
  assert.equal(app.sent.at(-1).type, 'saveFinished')
  assert.equal(app.sent.at(-1).savedPath, undefined)
  assert.equal(app.state.get('snapcode.lastImageUri'), 'memfs:/code.png')
})

test('retry after UNKNOWN open reuses the PNG and remembers only the successful location', async t => {
  const app = fixture(t)
  app.capture()
  const defaults = []
  const attempts = []
  const { window, workspace } = app.vscode
  window.showSaveDialog = async ({ defaultUri }) => {
    defaults.push(defaultUri.fsPath)
    return defaults.length === 1 ? uri('file:///Desktop/code.png') : uri('file:///Pictures/截图.png')
  }
  workspace.fs.writeFile = async (target, bytes) => {
    attempts.push({ target: target.fsPath, bytes })
    if (attempts.length === 1) throw new Error("UNKNOWN: unknown error, open '/Desktop/code.png'")
  }
  window.showErrorMessage = async (message, { modal, detail }, action) => {
    assert.equal(app.state.size, 0)
    assert.match(message, /Desktop\/code.png/)
    assert.equal(modal, true)
    assert.match(detail, /UNKNOWN/)
    assert.equal(action, '另存为…')
    return action
  }
  await app.receive.fire({ type: 'save', buffer: png.buffer })
  assert.deepEqual(defaults, ['/project/code.png', '/Desktop/code-2.png'])
  assert.deepEqual(attempts.map(a => a.target), ['/Desktop/code.png', '/Pictures/截图.png'])
  assert.equal(attempts[0].bytes, attempts[1].bytes)
  assert.equal(app.state.get('snapcode.lastImageUri'), uri('file:///Pictures/截图.png').toString())
  assert.equal(app.sent.length, 1)
  assert.equal(app.sent[0].savedPath, '/Pictures/截图.png')
})

test('failure to remember the location does not report a failed PNG write', async t => {
  const app = fixture(t)
  app.capture()
  app.context.workspaceState.update = async () => { throw new Error('storage unavailable') }
  app.vscode.window.showSaveDialog = async ({ defaultUri }) => defaultUri
  await app.receive.fire({ type: 'save', buffer: png.buffer })
  assert.equal(app.writes.length, 1)
  assert.equal(app.sent.at(-1).savedPath, '/project/code.png')
  assert.deepEqual(app.errors, [])
})
