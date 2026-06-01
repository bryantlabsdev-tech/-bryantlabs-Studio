/** TSX parser treats `TypeName` in `useState<TypeName>` as a JSX opening tag. */
export const TSX_TYPE_JSX_MISPARSE_RE =
  /JSX element ['"]([A-Z][a-zA-Z0-9]*)['"] has no corresponding closing tag/i

export const MAX_APP_TSX_STRICT_PROVIDER_RETRIES = 2

export function extractTsxMisparseTypeName(errors: string[]): string | null {
  for (const err of errors) {
    const m = err.match(TSX_TYPE_JSX_MISPARSE_RE)
    if (m?.[1]) return m[1]
  }
  return null
}

export function isTsxTypeNameJsxMisparseError(errors: string[]): boolean {
  return extractTsxMisparseTypeName(errors) != null
}

export function buildAppTsxStrictRetryPromptLines(misparseTypeName?: string | null): string[] {
  const typeHint = misparseTypeName
    ? `The parser confused the type name "${misparseTypeName}" with a JSX tag.`
    : 'A TypeScript type name was parsed as a JSX tag.'
  return [
    'CRITICAL TypeScript/JSX rules for this App.tsx:',
    typeHint,
    'Do NOT use angle-bracket generics in this .tsx file (no useState<T>, no FC<T>, no <T>).',
    'Prefer type assertions: useState([] as MyItem[]) or separate .ts types file.',
    'Use distinct type/interface names that are not single PascalCase words matching domain nouns used as tags.',
    'Do NOT use JSX tags named Expense, Category, or Tracker.',
    'Use only lowercase HTML elements (div, form, button, …) or imported React components.',
  ]
}
