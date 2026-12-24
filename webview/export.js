'use strict'

const { fitsCanvas } = require('../src/snippet')
const styles = require('./index.css')

function dimensions(node) {
  const width = node.offsetWidth * 2
  const height = node.offsetHeight * 2
  return { width, height, valid: fitsCanvas(width, height) }
}

// Only the snippet inherits editor settings. Keep the rest of the stylesheet
// shared so the browser lays out wrapped lines and ligatures exactly once per view.
function snapshot(node, width, height) {
  const clone = node.cloneNode(true)
  const snippet = clone.querySelector('#snippet')
  const computed = getComputedStyle(node.querySelector('#snippet'))
  for (const key of ['backgroundColor', 'color', 'fontFamily', 'fontSize', 'fontWeight',
    'fontFeatureSettings', 'lineHeight', 'letterSpacing', 'tabSize']) {
    snippet.style[key] = computed[key]
  }
  const wrapper = document.createElement('div')
  wrapper.className = document.body.className
  if (document.body.dataset.vscodeThemeId) wrapper.dataset.vscodeThemeId = document.body.dataset.vscodeThemeId
  wrapper.lang = document.documentElement.lang
  const style = document.createElement('style')
  style.textContent = styles
  wrapper.append(style, clone)
  const markup = new XMLSerializer().serializeToString(wrapper)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '\ufffd')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
    viewBox="0 0 ${width / 2} ${height / 2}">
    <foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`
}

async function capturePng(node) {
  await document.fonts.ready
  const { width, height, valid } = dimensions(node)
  if (!valid) throw new Error('Image too large. Select fewer lines or resize the preview.')
  const image = new Image()
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(snapshot(node, width, height))
  await image.decode()

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  try {
    // Every export immediately reads pixels back for PNG encoding.
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('Canvas unavailable.')
    context.drawImage(image, 0, 0)
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed.')), 'image/png')
    })
    return await blob.arrayBuffer()
  } finally {
    canvas.width = canvas.height = 0
  }
}

module.exports = { dimensions, capturePng }
