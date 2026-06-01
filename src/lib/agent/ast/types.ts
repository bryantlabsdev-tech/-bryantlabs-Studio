import type { AstTargetKind, PatchEditStrategy } from '@/types/agent'

export interface SourceSpan {
  start: number
  end: number
  line: number
  column: number
}

export interface AstTarget {
  kind: AstTargetKind
  symbol: string
  span: SourceSpan
  text: string
  nodeDescription: string
}

export interface SurgicalPatchInput {
  filePath: string
  source: string
  editIntent?: string
  targetKind?: AstTargetKind
  targetSymbol?: string
  find?: string
  replace?: string
  lineStart?: number
  lineEnd?: number
  append?: string
  prepend?: string
  fullContent?: string
  allowFullRewrite?: boolean
}

export interface SurgicalPatchResult {
  ok: boolean
  content: string
  strategy: PatchEditStrategy
  target?: AstTarget
  linesChanged: number
  linesTotal: number
  minimalEditScore: number
  nodesTouched: number
  parseValid: boolean
  requiresConfirmation: boolean
  error?: string
  validationNote?: string
}

export const AST_CAPABLE_EXT = /\.(tsx?|jsx?)$/i

export function isAstCapablePath(path: string): boolean {
  return AST_CAPABLE_EXT.test(path)
}
