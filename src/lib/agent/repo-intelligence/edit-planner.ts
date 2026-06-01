import { analyzeReactFile, type EditRetryMode } from '@/lib/agent/jsx-edit-strategy'
import type { SemanticEditContext } from '@/lib/agent/repo-intelligence/semantic-retrieval'

export interface EditPlan {
  strategy: EditRetryMode
  strategyLabel: string
  regionLabel: string
  why: string
  suggestedLineStart?: number
  suggestedLineEnd?: number
  preferFindReplace: boolean
  avoidFullRewrite: boolean
}

export function planSurgicalEdit(opts: {
  path: string
  before: string
  args?: Record<string, unknown>
  retryMode: EditRetryMode
  semantic?: SemanticEditContext
  priorFailures?: string[]
}): EditPlan {
  const { path, before, args, retryMode, semantic, priorFailures } = opts
  const react = analyzeReactFile(path, before)
  const find = typeof args?.find === 'string' ? args.find : ''
  const findLines = find ? find.split('\n').length : 0

  let regionLabel = 'surgical find/replace'
  let suggestedLineStart: number | undefined
  let suggestedLineEnd: number | undefined
  let preferFindReplace = true

  if (retryMode === 'line_range' && react.returnBlockStart) {
    suggestedLineStart = react.returnBlockStart
    suggestedLineEnd = Math.min(
      react.returnBlockEnd ?? react.returnBlockStart + 6,
      react.returnBlockStart + 8
    )
    regionLabel = `lines ${suggestedLineStart}-${suggestedLineEnd}`
    preferFindReplace = false
  } else if (retryMode === 'reduced_scope' && findLines > 6) {
    regionLabel = 'single JSX element (≤6 lines)'
  } else if (retryMode === 'minimal_incremental') {
    regionLabel = '1–3 line fragment'
  } else if (find) {
    regionLabel = `${findLines} line find block`
  } else if (react.returnBlockStart) {
    regionLabel = `return() L${react.returnBlockStart}-${react.returnBlockEnd}`
  }

  const whyParts = [
    `Strategy: ${retryMode}`,
    regionLabel,
    semantic?.why ? semantic.why.split(' — ')[1] ?? '' : '',
  ].filter(Boolean)

  if (priorFailures?.length) {
    whyParts.push(`avoid: ${priorFailures.slice(-2).join('; ')}`)
  }

  return {
    strategy: retryMode,
    strategyLabel:
      retryMode === 'surgical_replace'
        ? 'Smallest find/replace in target region'
        : retryMode === 'reduced_scope'
          ? 'Reduced-scope JSX patch'
          : retryMode === 'line_range'
            ? 'Narrow line-range patch'
            : 'Minimal incremental patch',
    regionLabel,
    why: whyParts.join(' · '),
    suggestedLineStart,
    suggestedLineEnd,
    preferFindReplace,
    avoidFullRewrite: react.isReactFile,
  }
}
