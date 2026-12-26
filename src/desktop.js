'use strict'

const vscode = require('vscode')
const { activate } = require('./extension')
const { writeLocalPng } = require('./local-png')
const { copyWindowsPng } = require('./windows-clipboard')

/** @type {typeof vscode.workspace.fs.writeFile} */
function writeFile(uri, bytes) {
  if (uri.scheme === 'file' && !vscode.env.remoteName) {
    return writeLocalPng(uri.fsPath, bytes)
  }
  return vscode.workspace.fs.writeFile(uri, bytes)
}

/** @param {vscode.ExtensionContext} context */
exports.activate = context => {
  const localWindows = process.platform === 'win32' && !vscode.env.remoteName && vscode.env.uiKind === vscode.UIKind.Desktop
  return activate(context, writeFile, localWindows ? copyWindowsPng : undefined)
}
