'use strict'

const isMac = typeof process !== 'undefined' ? process.platform === 'darwin'
  : typeof navigator !== 'undefined' && navigator.platform.startsWith('Mac')

// Match VS Code's editor font metrics. A line height below 8 is a multiple
// of the font size, 0 selects the platform default, and larger values are px.
/** @param {import('vscode').WorkspaceConfiguration} settings */
function editorTypography(settings, mac = isMac) {
  const size = settings.get('fontSize')
  if (typeof size !== 'number' || !Number.isFinite(size)) return
  const fontSize = size === 0 ? (mac ? 12 : 14) : Math.min(100, Math.max(6, size))
  const height = settings.get('lineHeight', 0)
  const spacing = settings.get('letterSpacing', 0)
  const line = Number.isFinite(height) && height > 0 ? Math.min(150, height) : mac ? 1.5 : 1.35
  const family = settings.get('fontFamily')
  const weight = String(settings.get('fontWeight'))
  return {
    fontSize,
    lineHeight: Math.max(8, Math.round(line < 8 ? line * fontSize : line)),
    letterSpacing: Number.isFinite(spacing) ? Math.min(20, Math.max(-5, spacing)) : 0,
    fontFamily: typeof family === 'string' && !/[;{}<>\x00-\x1f]/.test(family) ? family.trim() || undefined : undefined,
    fontWeight: /^(normal|bold|1000|[1-9]\d{0,2})$/.test(weight) ? weight : undefined
  }
}

module.exports = { editorTypography }
