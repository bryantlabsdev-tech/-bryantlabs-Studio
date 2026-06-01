import { memo, useMemo } from 'react'
import { fuzzyMatchRanges } from '@/lib/ide/fuzzy-match'
import { cn } from '@/lib/utils'

export const FuzzyHighlight = memo(function FuzzyHighlight({
  text,
  query,
  className,
}: {
  text: string
  query: string
  className?: string
}) {
  const ranges = useMemo(() => fuzzyMatchRanges(query, text), [query, text])

  if (!query.trim() || ranges.length === 0) {
    return <span className={className}>{text}</span>
  }

  const parts: { text: string; match: boolean }[] = []
  let last = 0
  for (const r of ranges) {
    if (r.start > last) parts.push({ text: text.slice(last, r.start), match: false })
    parts.push({ text: text.slice(r.start, r.end), match: true })
    last = r.end
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false })

  return (
    <span className={cn('truncate', className)}>
      {parts.map((p, i) =>
        p.match ? (
          <span key={i} className="text-bl-accent font-medium">
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </span>
  )
})
