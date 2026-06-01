import type * as Monaco from 'monaco-editor'
import type { editor } from 'monaco-editor'
import type { SelectionRange } from '@/lib/ide/selection-range'

const REMOVED_CLASS = 'inline-ai-line-removed'
const ADDED_CLASS = 'inline-ai-line-added'
const STREAMING_CLASS = 'inline-ai-streaming-glow'

export const INLINE_AI_MONACO_STYLES = `
.${REMOVED_CLASS} {
  background: rgba(239, 68, 68, 0.22) !important;
  text-decoration: line-through;
  text-decoration-color: rgba(248, 113, 113, 0.7);
}
.${ADDED_CLASS} {
  background: rgba(34, 197, 94, 0.18) !important;
  border-left: 2px solid rgba(74, 222, 128, 0.55);
}
.${STREAMING_CLASS} {
  background: rgba(99, 102, 241, 0.12) !important;
  border-left: 2px solid rgba(129, 140, 248, 0.5);
}
.inline-ai-shimmer {
  background: linear-gradient(90deg, transparent, rgba(129, 140, 248, 0.15), transparent);
  background-size: 200% 100%;
  animation: inline-ai-shimmer 1.2s ease-in-out infinite;
}
@keyframes inline-ai-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
`

function lineRange(lineNumber: number, maxColumn = 2000): Monaco.IRange {
  return {
    startLineNumber: lineNumber,
    startColumn: 1,
    endLineNumber: lineNumber,
    endColumn: maxColumn,
  }
}

/** Line-level diff decorations for preview / streaming */
export function buildInlineDiffDecorations(
  range: SelectionRange,
  originalText: string,
  proposedText: string,
  phase: 'streaming' | 'preview'
): editor.IModelDeltaDecoration[] {
  if (!proposedText && phase === 'streaming') {
    return [
      {
        range: {
          startLineNumber: range.startLineNumber,
          startColumn: range.startColumn,
          endLineNumber: range.endLineNumber,
          endColumn: range.endColumn,
        },
        options: {
          className: STREAMING_CLASS,
          inlineClassName: 'inline-ai-shimmer',
          isWholeLine: true,
        },
      },
    ]
  }

  const origLines = originalText.split('\n')
  const newLines = proposedText.split('\n')
  const startLine = range.startLineNumber
  const maxLines = Math.max(origLines.length, newLines.length)
  const decs: editor.IModelDeltaDecoration[] = []

  for (let i = 0; i < maxLines; i++) {
    const lineNum = startLine + i
    const o = origLines[i]
    const n = newLines[i]

    if (o === undefined && n !== undefined) {
      decs.push({
        range: lineRange(lineNum),
        options: { className: ADDED_CLASS, isWholeLine: true },
      })
    } else if (n === undefined && o !== undefined) {
      decs.push({
        range: lineRange(lineNum),
        options: { className: REMOVED_CLASS, isWholeLine: true },
      })
    } else if (o !== n) {
      decs.push({
        range: lineRange(lineNum),
        options: { className: REMOVED_CLASS, isWholeLine: true },
      })
      if (n !== undefined) {
        decs.push({
          range: lineRange(lineNum),
          options: {
            className: ADDED_CLASS,
            isWholeLine: true,
            after: {
              content: '',
              inlineClassName: ADDED_CLASS,
            },
          },
        })
      }
    }
  }

  if (decs.length === 0 && phase === 'streaming') {
    decs.push({
      range: {
        startLineNumber: range.startLineNumber,
        startColumn: range.startColumn,
        endLineNumber: range.endLineNumber,
        endColumn: range.endColumn,
      },
      options: {
        className: STREAMING_CLASS,
        inlineClassName: phase === 'streaming' ? 'inline-ai-shimmer' : undefined,
        isWholeLine: true,
      },
    })
  }

  return decs
}
