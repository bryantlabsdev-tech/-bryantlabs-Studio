/** Dev-server commands get --port injection and a persistent session. */
export function isDevServerCommand(command: string): boolean {
  const c = command.trim().toLowerCase()
  if (!c) return false

  if (/^npm\s+run\s+(dev|start|serve)\b/.test(c)) return true
  if (/^pnpm\s+run\s+(dev|start)\b/.test(c)) return true
  if (/^yarn\s+(dev|start)\b/.test(c)) return true
  if (/^npm\s+exec\s+vite\b/.test(c)) return true
  if (/^npx\s+vite(\s|$)/.test(c)) return true
  if (/^vite(\s+dev\b|\s*$)/.test(c)) return true
  if (/\bnext\s+dev\b/.test(c)) return true

  return false
}
