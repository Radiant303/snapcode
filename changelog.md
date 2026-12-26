# Changelog

### 2.0.3 | Unreleased

- Preserve transparency on Windows by putting the original PNG and a matching temporary file on the clipboard. This avoids a black background when a paste target prefers an opaque bitmap.
- Turn off `snapcode.windowsCopyAsPngFile` to use the browser clipboard without temporary files.

### 2.0.2

- Copy the full PNG using the preview's Copy and Cut commands or their keyboard shortcuts. Cut clears only the preview after the clipboard write succeeds.
- Keep the preview intact when clipboard access fails or an image is pasted without code.

### 2.0.1

- Restore the lower-left size label and round shutter below the image. Keep the solid code background and the transparency grid around it. Hover over the size to see the 2× PNG dimensions.
- Match the editor's font, size, weight, line height and letter spacing. Update the automatic highlighting palettes for Dark 2026 and Light 2026.
- Save local PNGs through a temporary file in the destination folder. Suggest an unused name, display the saved path and offer **Save As…** if writing fails.

### 2.0.0

- Introduce Snapcode Pro with a new extension ID and aperture icon.
- Run **Snapcode Pro: Capture Code** from the editor context menu and reuse one preview.
- Update the preview from the current selection without overwriting the clipboard. Use the editor font and local syntax highlighting.
- Fix overlapping characters in PNGs when a line wraps inside a highlighted token or a Chinese comment.
- Preserve relative indentation across tabs, empty lines, and highlighted spans. Restore processed text and validated colors when reopening the preview.
- Skip redundant document reads and highlighting, reuse repeated clipboard styles, and reduce allocations during indentation removal.
- Export a transparent 2× PNG with binary messages and asynchronous writes. Handle oversized images, cancellations, and save failures.
- Support VS Code 1.74 and later, including remote workspaces. Add a Simplified Chinese command and preview controls.
- Replace the old embedded capture libraries and add automated extension and rendering tests.

### 1.1.0 | 2020-05-04

- Remove settings, always have box shadow and transparent background

### 1.0.0 | 2018-05-03

- Fork from origin repo
- Remove container background, make it transparent
- Modify content box-shadow, make it more smooth

### 0.3.2 | 2019-05-10

- Vertically center code in the snippet. #108.

### 0.3.1 | 2019-05-07

- Dispose selection sync after closing Polacode window so selection no longer jams clipboard. #107.

### 0.3.0 | 2019-05-07

- Major rewrite. See features in [#105](https://github.com/octref/polacode/pull/105).
- Long token wrapping. Thanks to [OhYee](https://github.com/OhYee). [#104](https://github.com/octref/polacode/pull/104).
- Improved vertical alignment of snippet. Thanks to [vxna](https://github.com/vxna). [#106](https://github.com/octref/polacode/pull/106).

### 0.2.2 | 2018-02-19

- Remove "Pasted content is invalid" check. Will do proper HTML validation in [#30](https://github.com/octref/polacode/issues/30).

### 0.2.1 | 2018-02-19

- Fix an issue where Polacode incorrectly reports "Pasted content is invalid".

### 0.2.0 | 2018-02-16

- Add warning when pasted content is not valid HTML copy-pasted from VS Code.
- Remove backdrop for snippet with light background.
- Find the line with smallest indentation and detract that indentation from all lines.
- Add `polacode.shoot` command that you can bind command to.
- Remember last used image save path.
- Wrap when code is longer than Polacode preview.
- Initialize with correct fontFamily.

### 0.1.2 | 2018-02-16

- Update readme with some tip and explanation.
- Make default filename `code.png`.

### 0.1.1 | 2018-02-15

- Fix a Windows path issue.
- Use correct background for snippet when pasting.

### 0.1.0 | 2018-02-15

- Initial release
