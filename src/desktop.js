'use strict'

const vscode = require('vscode')
const { activate } = require('./extension')
const { writeLocalPng } = require('./local-png')

/** @param {vscode.ExtensionContext} context */
exports.activate = context => activate(context, (uri, bytes) => {
  if (uri.scheme === 'file' && !vscode.env.remoteName) {
    return writeLocalPng(uri.fsPath, bytes)
  }
  return vscode.workspace.fs.writeFile(uri, bytes)
})
