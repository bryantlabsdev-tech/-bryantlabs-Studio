export function resolveRegenerationTarget(path: string): 'app' | 'css' | 'other' {
  const p = path.replace(/\\/g, '/').toLowerCase()
  if (p.endsWith('.css')) return 'css'
  if (p.endsWith('.tsx') || p.endsWith('.jsx')) return 'app'
  return 'other'
}
