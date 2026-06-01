/** Strip ANSI escape codes from terminal output. */
export function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, '')
}

/**
 * Normalize dev-server URLs for preview + health probes.
 * Maps 127.0.0.1 / 0.0.0.0 / ::1 → localhost; strips ANSI and trailing slash on root.
 */
export function normalizeDevServerPreviewUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = stripAnsi(String(raw).trim())
  if (!/^https?:\/\//i.test(cleaned)) return null
  try {
    const parsed = new URL(cleaned)
    const host = parsed.hostname.toLowerCase()
    if (host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]') {
      parsed.hostname = 'localhost'
    }
    let out = parsed.toString()
    if (parsed.pathname === '/' && out.endsWith('/')) {
      out = out.slice(0, -1)
    }
    return out
  } catch {
    return cleaned.replace(/\/$/, '')
  }
}

/** Parse Vite/Next/etc. dev server URL from log lines. */
export function parseDevServerUrlFromLog(line: string): string | null {
  const text = stripAnsi(line.trim())
  const patterns = [
    /\bLocal:\s*(https?:\/\/[^\s]+)/i,
    /(?:➜|›|>)\s+Local:\s*(https?:\/\/[^\s]+)/i,
    /(https?:\/\/localhost:\d{2,5})\/?/i,
    /(https?:\/\/127\.0\.0\.1:\d{2,5})\/?/i,
    /(https?:\/\/0\.0\.0\.0:\d{2,5})\/?/i,
  ]
  for (const re of patterns) {
    const m = text.match(re)
    if (m?.[1]) return normalizeDevServerPreviewUrl(m[1])
  }
  return null
}

export function isVitePortRetryLine(line: string): boolean {
  const t = stripAnsi(line).toLowerCase()
  return (
    /port\s+\d+\s+is in use/i.test(t) ||
    /trying another one/i.test(t) ||
    /another port/i.test(t)
  )
}

/** Last Local: URL after any port-retry messages in the log window. */
export function parseDevServerUrlFromLogs(lines: string[]): string | null {
  let startAt = 0
  for (let i = 0; i < lines.length; i++) {
    if (isVitePortRetryLine(lines[i])) startAt = i + 1
  }
  for (let i = lines.length - 1; i >= startAt; i--) {
    const url = parseDevServerUrlFromLog(lines[i])
    if (url) return url
  }
  return null
}
