export function terminalDebugEnabled(): boolean {
  try {
    return localStorage.getItem('bl-terminal-debug') === '1'
  } catch {
    return false
  }
}

export function tlog(...args: unknown[]): void {
  if (terminalDebugEnabled()) console.log('[terminal:renderer]', ...args)
}
