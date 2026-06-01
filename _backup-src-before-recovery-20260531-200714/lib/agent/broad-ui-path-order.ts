/** Sort generation order: types/utils → components → App → CSS. */
export function sortBroadUiGenerationOrder(paths: string[]): string[] {
  const score = (p: string): number => {
    const n = p.toLowerCase()
    if (/types\.ts$/.test(n)) return 10
    if (/(?:lib|utils)\//.test(n)) return 20
    if (/components\//.test(n)) return 30
    if (n.endsWith('app.tsx') || n.endsWith('app.jsx')) return 90
    if (/index\.css$/.test(n) || /\.css$/.test(n)) return 100
    return 50
  }
  return [...paths].sort((a, b) => score(a) - score(b))
}
