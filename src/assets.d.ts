declare module '*.html' {
  const html: string
  export = html
}
declare module '*.css' {
  const css: string
  export = css
}

declare function acquireVsCodeApi(): {
  getState(): any
  setState(state: unknown): void
  postMessage(message: unknown): void
}
