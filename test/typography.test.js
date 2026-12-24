'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { editorTypography } = require('../src/typography')

function metrics(values, mac = false) {
  return editorTypography({ get: (key, fallback) => values[key] ?? fallback }, mac)
}

test('editor typography keeps the font stack, fractional spacing and weight', () => {
  const fontFamily = "'JetBrains Mono', Consolas, monospace"
  const values = { fontFamily, fontSize: 15, fontWeight: 500, lineHeight: 1.6, letterSpacing: 0.25 }
  assert.deepEqual(metrics(values), { ...values, fontWeight: '500', lineHeight: 24 })
})

test('line height follows editor defaults, multipliers and explicit pixels', () => {
  assert.equal(metrics({ fontSize: 14, lineHeight: 0 }).lineHeight, 19)
  assert.equal(metrics({ fontSize: 12, lineHeight: 0 }, true).lineHeight, 18)
  assert.equal(metrics({ fontSize: 15, lineHeight: 1.5 }).lineHeight, 23)
  assert.equal(metrics({ fontSize: 15, lineHeight: 8 }).lineHeight, 8)
  assert.equal(metrics({ fontSize: 15, lineHeight: 25 }).lineHeight, 25)
  assert.equal(metrics({ fontSize: 6, lineHeight: 0.5 }).lineHeight, 8)
})

test('missing or invalid settings fall back without sending CSS declarations', () => {
  assert.equal(metrics({}), undefined)
  assert.equal(metrics({ fontSize: NaN }), undefined)
  const style = metrics({
    fontSize: 25, lineHeight: Infinity, letterSpacing: -30,
    fontFamily: 'Mono; color: red', fontWeight: '<script>'
  })
  assert.equal(style.fontFamily, undefined)
  assert.equal(style.fontWeight, undefined)
  assert.equal(style.lineHeight, 34)
  assert.equal(style.letterSpacing, -5)
})
