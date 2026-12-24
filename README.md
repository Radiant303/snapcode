# Snapcode Pro

Turn selected code into a PNG with rounded corners, a soft shadow, and a transparent margin. Snapcode Pro runs locally and leaves the clipboard alone when you change the selection.

![A JavaScript snippet exported by Snapcode Pro](./demo/code.png)

## Capture code

1. Select code in VS Code 1.74 or later. Right-click the selection and choose **Snapcode Pro: Capture Code**. You can also run the command from the Command Palette.
2. Drag the editor divider to adjust wrapping. The lower-left label shows the preview size. Hover over it to see the PNG dimensions at twice that resolution.
3. Click the round shutter below the preview to **Save PNG**. The code and window dots share one solid background. The checkerboard marks transparent areas and stays out of the PNG along with the size label and controls.
4. The saved path appears below the shutter. If a write fails, choose **Save As…** to retry in another folder with the same image.

选中代码，右键选择 **Snapcode Pro: 代码截图**，调整预览宽度后点击下方的圆形快门。保存成功后，快门下方会显示文件路径。如果写入失败，点击 **另存为…** 可将同一张图保存到其他文件夹。

## Colors and layout

- The preview uses your editor font, size, weight, line height, letter spacing, and background. Automatic highlighting uses bundled [Highlight.js](https://highlightjs.org/) grammars and light or dark colors. Exact token colors can differ from your editor.
- To use VS Code's own colors, enable **Editor: Copy With Syntax Highlighting**, copy the selection and paste it into the preview. Snapcode Pro keeps supported colors and emphasis when the clipboard markup matches the text. Plain text also works.
- Common indentation is removed using the editor's tab width. The primary selection is used when you have multiple cursors.
- Snapcode Pro remembers the preview through VS Code's webview state and the last save location for each workspace. Close the preview to stop tracking selections.
- The preview accepts up to 65,536 UTF-16 code units. Automatic highlighting falls back to plain text above 32,768 units or for unknown languages. The PNG is limited to 16,384 pixels per side and 16,777,216 pixels total.

## Development

Use Node.js 22 or later and npm. Run `npm ci`, then press **F5** to launch an Extension Development Host. The launch task rebuilds the extension and webview.

| Command | Purpose |
| --- | --- |
| `npm run check` | Type-check JavaScript against the VS Code API. |
| `npm test` | Build and run the host, PNG, and indentation tests. |
| `npm run test:webview` | Run Playwright in installed Chrome. Set `CHROME_CHANNEL=msedge` to use Edge. |
| `npm run test:vscode` | Exercise activation and panel lifecycle with the local `code` CLI and a temporary profile. |
| `npm run benchmark` | Measure indentation, preview updates, rich paste, and PNG generation in Node.js and Chrome. |
| `npm run package` | Type-check, bundle, and build a local VSIX. |

The benchmark reports median milliseconds per operation from 11 samples after three warmups. It compares changed and repeated 150-line TypeScript selections, pastes 3,000 styled tokens, and encodes a 42-line PNG. Browser timings include layout and exclude the file dialog and disk write. Compare runs on the same machine and browser.

Install a local build using **Extensions: Install from VSIX...**. The package includes Highlight.js and its BSD license. This repository is a fork of [Polacode](https://github.com/octref/polacode) via [moyus/snapcode](https://github.com/moyus/snapcode).
