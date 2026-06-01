import type { StructuredDiagnostic } from '@/types/agent-run'
import { formatDiagnosticsForPrompt } from '@/lib/workspace/structured-diagnostics'

export type TsRepairKind =
  | 'implicit_any_parameter'
  | 'possibly_undefined'
  | 'duplicate_declaration'
  | 'import_export'
  | 'missing_default_export'
  | 'type_not_assignable'
  | 'type_assignment_mismatch'
  | 'use_state_null'
  | 'number_string_compare'
  | 'always_truthy'
  | 'used_before_assigned'
  | 'other'

export type RepairStrategyLevel = 'targeted_patch' | 'full_regeneration' | 'minimal_safe'

export interface ClassifiedTsRepair {
  kind: TsRepairKind
  tsCode?: string
  file?: string
  line?: number
  column?: number
  message: string
  hint: string
  /** Extracted symbol (parameter or identifier). */
  symbol?: string
  /** TS2322/2345 source type when parseable. */
  sourceType?: string
  /** TS2322/2345 target type when parseable. */
  targetType?: string
  /** Source line text at error location (when available). */
  lineText?: string
}

const PARAM = /Parameter\s+['`](\w+)['`]/i
const POSSIBLY_UNDEF = /['`](\w+)['`]\s+is possibly\s+'undefined'/i
const DUPLICATE =
  /\b(\w+)\b\s+has already been declared|Duplicate identifier\s+['`](\w+)['`]|Cannot redeclare block-scoped variable\s+['`](\w+)['`]/i
const USE_STATE_NULL =
  /useState\s*\(\s*null\s*\)|not assignable to (?:parameter of )?type ['`]null['`]/i
const NUM_STR_COMPARE =
  /This comparison appears to be unintentional|comparing.*number.*string/i

export function classifyTsRepairDiagnostic(d: StructuredDiagnostic): ClassifiedTsRepair {
  const m = d.message.trim()
  const code =
    d.tsCode?.toUpperCase() ?? m.match(/\b(TS\d{4})\b/i)?.[1]?.toUpperCase()
  const base = {
    tsCode: code,
    file: d.file,
    line: d.line,
    column: d.column,
    message: m,
  }

  if (code === 'TS7006' || /implicit(?:ly)?\s+has\s+an\s+['`]any['`]\s+type/i.test(m)) {
    const sym = m.match(PARAM)?.[1]
    return {
      ...base,
      kind: 'implicit_any_parameter',
      symbol: sym,
      hint: sym
        ? `Add explicit parameter types on the cited line (e.g. \`(${sym}: string)\` for calculator keys, \`(${sym}: KeyboardEvent)\` for window keydown handlers, \`(${sym}: React.KeyboardEvent<HTMLElement>)\` for JSX onKeyDown). Use find+replace only — do not change logic.`
        : 'Add explicit parameter types to the named parameters. Use find+replace only. Do not change logic.',
    }
  }

  if (USE_STATE_NULL.test(m) && !POSSIBLY_UNDEF.test(m)) {
    return {
      ...base,
      kind: 'use_state_null',
      hint:
        'Type useState with a union (e.g. `useState<string | null>(null)`) and narrow before use. Patch only the state line.',
    }
  }

  if (NUM_STR_COMPARE.test(m)) {
    return {
      ...base,
      kind: 'number_string_compare',
      hint:
        'Do not compare a number to `""`. Use `=== 0`, null checks, or `String(value) === ""` as appropriate.',
    }
  }

  if (code === 'TS2872' || /always truthy/i.test(m)) {
    return {
      ...base,
      kind: 'always_truthy',
      hint:
        'Remove or fix the always-truthy expression: use `??` instead of `||` for nullish defaults, drop redundant `|| literal`, or replace `if (alwaysTruthy && x)` with `if (x)`. Surgical find+replace on the cited line only — no fullContent.',
    }
  }

  if (code === 'TS2454' || /is used before being assigned/i.test(m)) {
    const sym = m.match(/Variable\s+'(\w+)'/)?.[1]
    return {
      ...base,
      kind: 'used_before_assigned',
      symbol: sym,
      hint: sym
        ? `Initialize '${sym}' before use: change \`let ${sym};\` to \`let ${sym} = next\` (or \`0\` / \`display\` by type), or return early from each branch. Surgical find+replace only — no fullContent.`
        : 'Assign the variable on all code paths before use. Patch only the declaration or branch at the cited line.',
    }
  }

  if (code === 'TS18048' || POSSIBLY_UNDEF.test(m)) {
    const sym = m.match(POSSIBLY_UNDEF)?.[1]
    return {
      ...base,
      kind: 'possibly_undefined',
      symbol: sym,
      hint: sym
        ? `Guard '${sym}': use optional chaining (\`${sym}?.…\`), nullish coalescing (\`${sym} ?? default\`), or an if-check before use. Patch only lines that use '${sym}'.`
        : 'Add a guard, default value, or optional chaining at the error line.',
    }
  }

  if (
    code === 'TS2652' ||
    /Merged declaration\s+['`]App['`]/i.test(m) ||
    /cannot include a default export declaration/i.test(m)
  ) {
    return {
      ...base,
      kind: 'duplicate_declaration',
      symbol: 'App',
      hint:
        'Remove duplicate App declaration — keep one export: either `export default function App()` alone, or `const App = …` / `function App()` plus `export default App`. Delete the extra export default function App block.',
    }
  }

  if (
    code === 'TS2451' ||
    /already been declared|Duplicate identifier|redeclare/i.test(m)
  ) {
    const dupMatch = m.match(DUPLICATE)
    const sym = dupMatch?.[1] ?? dupMatch?.[2] ?? dupMatch?.[3]
    return {
      ...base,
      kind: 'duplicate_declaration',
      symbol: sym,
      hint: sym
        ? `Remove the duplicate '${sym}' declaration — keep a single export default function App and delete extra App functions, duplicate imports, or second default exports. Use surgical edits, not full file rewrite.`
        : 'Remove duplicate component, function, or import. Keep one export default App.',
    }
  }

  if (
    /has no exported member|Cannot find name|is not a module|unused import|import.*not found/i.test(
      m
    )
  ) {
    return {
      ...base,
      kind: 'import_export',
      hint:
        'Fix imports: remove unused/broken imports, merge duplicate import lines from react, ensure export default function App exists once.',
    }
  }

  if (/must have a default export|default export/i.test(m) && /export/i.test(m)) {
    return {
      ...base,
      kind: 'missing_default_export',
      hint: 'Ensure the file ends with exactly one `export default function App()` (or export default App).',
    }
  }

  if (code === 'TS2322' || code === 'TS2345' || /is not assignable/i.test(m)) {
    const typeMatch =
      m.match(/Type\s+'([^']+)'\s+is not assignable to type\s+'([^']+)'/i) ??
      m.match(
        /Argument of type\s+'([^']+)'\s+is not assignable to parameter of type\s+'([^']+)'/i
      )
    const sourceType = typeMatch?.[1]
    const targetType = typeMatch?.[2]
    const calcHint =
      sourceType === 'string' && targetType === 'number'
        ? 'Calculator display state should be string — use useState<string>(\'0\') or useState(\'0\'), not useState<number>(0).'
        : sourceType === 'number' && targetType === 'string'
          ? 'Wrap numeric values with String(...) before setDisplay/setState (e.g. setDisplay(String(result))).'
          : 'Fix the type at the cited line with the smallest change (state type or String(...) wrapper).'
    return {
      ...base,
      kind: 'type_assignment_mismatch',
      sourceType,
      targetType,
      hint: calcHint,
    }
  }

  return {
    ...base,
    kind: 'other',
    hint: 'read_file the file, then edit_file with find+replace on ONLY the cited line(s).',
  }
}

export function normalizeTsErrorSignature(diags: StructuredDiagnostic[]): string {
  return diags
    .filter((d) => d.severity === 'error')
    .slice(0, 4)
    .map((d) => {
      const c = classifyTsRepairDiagnostic(d)
      return `${c.tsCode ?? 'ERR'}:${c.file ?? ''}:${c.line ?? 0}:${c.kind}:${c.symbol ?? ''}`
    })
    .join('|') || 'no-errors'
}

export function buildTypeScriptRepairPromptBlock(
  diags: StructuredDiagnostic[],
  opts?: { strategy: RepairStrategyLevel; avoidFullRegen?: boolean }
): string {
  const classified = diags
    .filter((d) => d.severity === 'error')
    .slice(0, 8)
    .map(classifyTsRepairDiagnostic)

  const strategy = opts?.strategy ?? 'targeted_patch'
  const lines = [
    'TYPESCRIPT REPAIR (mandatory):',
    `- Strategy: ${strategy === 'targeted_patch' ? 'TARGETED PATCH only' : strategy === 'minimal_safe' ? 'MINIMAL SAFE REPLACEMENT for App.tsx' : 'full regen last resort'}`,
  ]

  if (opts?.avoidFullRegen || strategy === 'targeted_patch') {
    lines.push(
      '- Do NOT use fullContent or regenerate the entire file.',
      '- read_file the failing file, then edit_file with find+replace on the exact line(s) below.',
      '- Fix one error cluster per edit; run read_diagnostics after each patch.'
    )
  }

  lines.push('', 'Parsed diagnostics:')
  for (const c of classified) {
    const loc = c.file ? `${c.file}${c.line ? `:${c.line}` : ''}` : 'unknown'
    lines.push(
      `- ${loc} ${c.tsCode ? `[${c.tsCode}] ` : ''}${c.message.slice(0, 120)}`,
      `  Fix: ${c.hint}`
    )
  }

  if (!classified.length) {
    lines.push(formatDiagnosticsForPrompt(diags, 8))
  }

  return lines.join('\n')
}

export function buildTargetedRepairObjectiveFromDiagnostics(
  baseObjective: string,
  diags: StructuredDiagnostic[],
  strategy: RepairStrategyLevel
): string {
  const root = baseObjective
    .split('\n\nFix these errors:')[0]
    .split('\n\nTARGETED BUILD-ERROR')[0]
    .split('\n\nTYPESCRIPT REPAIR')[0]
    .trim()
  return `${root}\n\n${buildTypeScriptRepairPromptBlock(diags, {
    strategy,
    avoidFullRegen: strategy === 'targeted_patch',
  })}`
}
