export interface DiffLine {
  type: 'add' | 'remove' | 'context'
  content: string
}

/** Simple line diff for preview (not a full Myers implementation) */
export function computeLineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n')
  const b = after.split('\n')
  const result: DiffLine[] = []

  let ai = 0
  let bi = 0

  while (ai < a.length || bi < b.length) {
    if (ai < a.length && bi < b.length && a[ai] === b[bi]) {
      result.push({ type: 'context', content: a[ai] })
      ai++
      bi++
      continue
    }

    const nextMatchA = bi < b.length ? a.indexOf(b[bi], ai) : -1
    const nextMatchB = ai < a.length ? b.indexOf(a[ai], bi) : -1

    if (nextMatchA !== -1 && (nextMatchB === -1 || nextMatchA - ai <= nextMatchB - bi)) {
      while (ai < nextMatchA) {
        result.push({ type: 'remove', content: a[ai] })
        ai++
      }
    } else if (nextMatchB !== -1) {
      while (bi < nextMatchB) {
        result.push({ type: 'add', content: b[bi] })
        bi++
      }
    } else {
      if (ai < a.length) {
        result.push({ type: 'remove', content: a[ai] })
        ai++
      }
      if (bi < b.length) {
        result.push({ type: 'add', content: b[bi] })
        bi++
      }
    }

    if (result.length > 800) break
  }

  return result
}

export function formatDiffText(lines: DiffLine[]): string {
  return lines
    .map((l) => {
      const prefix = l.type === 'add' ? '+' : l.type === 'remove' ? '-' : ' '
      return `${prefix} ${l.content}`
    })
    .join('\n')
}
