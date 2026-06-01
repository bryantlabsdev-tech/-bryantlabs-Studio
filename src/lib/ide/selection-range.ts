import type * as Monaco from 'monaco-editor'

export interface SelectionRange {
  startLineNumber: number
  startColumn: number
  endLineNumber: number
  endColumn: number
}

export function toMonacoRange(r: SelectionRange): Monaco.IRange {
  return {
    startLineNumber: r.startLineNumber,
    startColumn: r.startColumn,
    endLineNumber: r.endLineNumber,
    endColumn: r.endColumn,
  }
}

export function getTextInRange(content: string, range: SelectionRange): string {
  const lines = content.split('\n')
  if (range.startLineNumber === range.endLineNumber) {
    const line = lines[range.startLineNumber - 1] ?? ''
    return line.slice(range.startColumn - 1, range.endColumn - 1)
  }
  const parts: string[] = []
  for (let ln = range.startLineNumber; ln <= range.endLineNumber; ln++) {
    const line = lines[ln - 1] ?? ''
    if (ln === range.startLineNumber) {
      parts.push(line.slice(range.startColumn - 1))
    } else if (ln === range.endLineNumber) {
      parts.push(line.slice(0, range.endColumn - 1))
    } else {
      parts.push(line)
    }
  }
  return parts.join('\n')
}

export function getSurroundingContext(
  content: string,
  range: SelectionRange,
  contextLines = 12
): { before: string; after: string } {
  const lines = content.split('\n')
  const beforeStart = Math.max(1, range.startLineNumber - contextLines)
  const afterEnd = Math.min(lines.length, range.endLineNumber + contextLines)
  const before = lines.slice(beforeStart - 1, range.startLineNumber - 1).join('\n')
  const after = lines.slice(range.endLineNumber, afterEnd).join('\n')
  return { before, after }
}

export function stripCodeFences(text: string): string {
  const trimmed = text.trim()
  const fence = trimmed.match(/^```(?:\w+)?\s*([\s\S]*?)```$/m)
  if (fence) return fence[1].trim()
  return trimmed.replace(/^```\w*\n?/, '').replace(/\n?```$/, '').trim()
}
