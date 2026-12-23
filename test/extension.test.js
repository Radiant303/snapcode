'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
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

// Exercise the packaged entry point against just the VS Code interfaces it uses.
function fixture(t) {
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
    Uri: { joinPath: (...parts) => parts.join('/'), parse: uri => uri },
    ViewColumn: { Beside: -2 },
    commands: { registerCommand(id, handler) { assert.equal(id, 'snapcode.activate'); capture = handler } },
    workspace: { fs: { writeFile: async (uri, bytes) => writes.push({ uri, bytes }) } },
    window: {
      activeTextEditor: editor,
      createWebviewPanel() { created++; return panel },
      onDidChangeTextEditorSelection: selection,
      registerWebviewPanelSerializer(id, serializer) { this.serializer = serializer },
      showErrorMessage: error => errors.push(error),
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
  module.exports.activate(context)
  t.after(() => context.subscriptions.at(-1).dispose())
  return { capture, created: () => created, panel, sent, selection, receive, writes, errors, vscode, editor }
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
  assert.equal(reads, 7)
  assert.equal(app.sent.length, 7)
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

test('save handles cancellation, validation, virtual URIs, and write errors', async t => {
  const app = fixture(t)
  app.capture()
  const save = () => app.receive.fire({ type: 'save', buffer: png.buffer })
  await save()
  assert.equal(app.writes.length, 0)
  assert.equal(app.sent.at(-1).type, 'saveFinished')
  await app.receive.fire({ type: 'save', buffer: 'invalid' })
  assert.equal(app.errors.length, 1)
  const output = 'memfs:/code.png'
  app.vscode.window.showSaveDialog = async () => output
  await save()
  assert.deepEqual(app.writes, [{ uri: output, bytes: png }])
  app.vscode.window.showSaveDialog = async options => {
    assert.equal(options.defaultUri, output)
    return output
  }
  app.vscode.workspace.fs.writeFile = async () => { throw new Error('disk full') }
  await save()
  assert.match(app.errors.at(-1), /disk full/)
  assert.equal(app.sent.at(-1).type, 'saveFinished')
})
