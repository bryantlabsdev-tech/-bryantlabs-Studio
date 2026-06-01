declare namespace Electron {
  interface WebviewTag extends HTMLElement {
    src: string
    reload(): void
    canGoBack(): boolean
    canGoForward(): boolean
    goBack(): void
    goForward(): void
  }
}

declare namespace JSX {
  interface IntrinsicElements {
    webview: React.DetailedHTMLProps<
      React.HTMLAttributes<Electron.WebviewTag> & {
        src?: string
        allowpopups?: string
      },
      Electron.WebviewTag
    >
  }
}
