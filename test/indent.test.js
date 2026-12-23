'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { dedent, dedentLines } = require('../webview/indent')

test('normalizes CRLF, CR and LF without losing empty or trailing lines', () => {
  assert.equal(dedent('\r\n    start\r      middle\n  \r\n    end\r'), '\nstart\n  middle\n\nend\n')
  assert.equal(dedent(' \n\t\n   '), '\n\n')
  assert.equal(dedent(''), '')
})

test('only removes indentation, preserving Unicode, trailing spaces and embedded tabs', () => {
  assert.equal(dedent('    📸\t代码  \n    \u00a0保留'), '📸\t代码  \n\u00a0保留')
  assert.equal(dedent(' \tvalue '), 'value ')
})

test('single-line selections ignore the editor prefix and preserve trailing text', () => {
  assert.equal(dedent('\t  value\t \t', 3, '  '), 'value\t \t')
  assert.equal(dedent(' \t\t', 8, '    '), '')
  assert.equal(dedent('\u00a0  text'), '\u00a0  text')
})

test('an unindented first line still normalizes line endings and consecutive blank lines', () => {
  assert.equal(dedent('x \r\n \t\r \n\ty \n   '), 'x \n\n\n\ty \n')
  assert.equal(dedent('x\n  \u2028  \u2029  \n\n'), 'x\n  \u2028  \u2029  \n\n')
  assert.equal(dedent('x\n\t  \n    y', 4, '    '), 'x\n\ny')
})

test('uses visual columns, including partial tabs and multiple following tab stops', () => {
  assert.equal(dedent('  a\n\tb\n \t\tc\n   \t d'), 'a\n  b\n      c\n   d')
  assert.equal(dedent(' a\n\tb\n \t\tc', 2), 'a\n b\n   c')
  assert.equal(dedent('\tfoo\n    \tbar\n \t baz'), 'foo\n\tbar\n baz')
  assert.equal(dedent('a\n\tb'), 'a\n\tb')
})

test('ignores invalid tab sizes', () => {
  for (const tabSize of [0, -1, 1.5, NaN, Infinity, 1e9]) {
    assert.equal(dedent('  a\n\tb', tabSize), 'a\n  b')
  }
})

test('uses only an explicit indentation prefix on multiline selections', () => {
  const block = 'if (x) {\n        y()\n    }'
  assert.equal(dedent(block), block)
  assert.equal(dedent(block, 4, 'let x = '), block)
  assert.equal(dedent(block, 4, '    '), 'if (x) {\n    y()\n}')
  assert.equal(dedent('    y()\n    }', 4, '\t'), '    y()\n}')
  assert.equal(dedent('y()\n  }', 4, '\t'), '  y()\n}')
  assert.equal(dedent('y()\n}', 4, '  '), '  y()\n}')
})

test('reports edits relative to the original text for rich previews', () => {
  assert.deepEqual(dedentLines(['x', '  y', '\t', '\t📸'], 4, '  '), [
    { skip: 0, padding: 0 },
    { skip: 2, padding: 0 },
    { skip: 1, padding: 0 },
    { skip: 1, padding: 2 }
  ])
  assert.deepEqual(dedentLines([]), [])
})
