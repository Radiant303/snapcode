const assert = require('node:assert/strict')
const fs = require('node:fs')
const { setTimeout: delay } = require('node:timers/promises')
const vscode = require('vscode')
const { publisher, name, displayName } = require('../../package.json')

function previews() {
  return vscode.window.tabGroups.all.flatMap(group => group.tabs).filter(tab =>
    tab.input instanceof vscode.TabInputWebview && /(?:^|-)snapcode$/.test(tab.input.viewType)
  )
}

async function waitForCount(count) {
  const deadline = Date.now() + 5000
  while (previews().length !== count && Date.now() < deadline) await delay(50)
  assert.equal(previews().length, count, `Expected ${count} ${displayName} tabs`)
  return previews()[0]
}

async function smokeTest() {
  const document = await vscode.workspace.openTextDocument({ content: 'const answer = 42' })
  const editor = await vscode.window.showTextDocument(document)
  const { start, end } = document.lineAt(0).range
  editor.selection = new vscode.Selection(start, end)

  const capture = () => vscode.commands.executeCommand('snapcode.activate')
  await capture()
  assert.ok(vscode.extensions.getExtension(`${publisher}.${name}`)?.isActive)
  const first = await waitForCount(1)

  await capture()
  // Tab notifications can arrive after the command promise resolves.
  await delay(250)
  assert.equal(previews().length, 1)
  assert.equal(previews()[0], first, 'Capture should reuse the existing preview')

  assert.ok(await vscode.window.tabGroups.close(first))
  await waitForCount(0)
  await vscode.window.showTextDocument(document)
  await capture()
  await waitForCount(1)
}

exports.run = async () => {
  try {
    await smokeTest()
    fs.writeFileSync(process.env.SNAPCODE_RESULT, `PASS ${displayName} on VS Code ${vscode.version}`)
  } catch (error) {
    fs.writeFileSync(process.env.SNAPCODE_RESULT, error.stack || String(error))
    throw error
  }
}
