import { parseComponentPropNames } from '@/lib/agent/greenfield-lib-signature-validation'

export function pickComponentProp(
  source: string | undefined,
  componentName: string,
  candidates: readonly string[]
): string {
  if (!source?.trim()) return candidates[0] ?? 'onSubmit'
  const props = parseComponentPropNames(source, componentName)
  if (!props?.size) return candidates[0] ?? 'onSubmit'
  for (const name of candidates) {
    if (props.has(name)) return name
  }
  return candidates[0] ?? 'onSubmit'
}

export function inferEntryFormSubmitProp(source?: string): string {
  return pickComponentProp(source, 'EntryForm', ['onSave', 'onSubmit'])
}

export function inferEntryFormCancelProp(source?: string): string {
  return pickComponentProp(source, 'EntryForm', ['onCancelEdit', 'onCancel'])
}

export function inferEntryFormEditProp(source?: string): string {
  return pickComponentProp(source, 'EntryForm', [
    'editingExpense',
    'expenseToEdit',
    'initialExpense',
  ])
}

export function inferAuthScreenCallbackProp(source?: string): string {
  return pickComponentProp(source, 'AuthScreen', [
    'onLogin',
    'onLoginSuccess',
    'onAuth',
  ])
}

export function authScreenPassesAuthUser(source?: string): boolean {
  if (!source?.trim()) return false
  return (
    /\(\s*user\s*:\s*AuthUser\s*\)/.test(source) ||
    /\(\s*user\s*:\s*User\s*\)/.test(source) ||
    /\bonLogin(?:Success)?\s*:\s*\(\s*user\s*:/.test(source)
  )
}

export function inferAuthUserTypeName(
  typesSource?: string,
  authSource?: string,
  authScreenSource?: string
): string {
  if (authScreenSource?.includes('User') && !authScreenSource.includes('AuthUser')) {
    return 'User'
  }
  if (authSource?.includes('User') && typesSource?.includes('interface User')) {
    return 'User'
  }
  if (typesSource?.includes('interface AuthUser')) return 'AuthUser'
  if (typesSource?.includes('interface User')) return 'User'
  return 'AuthUser'
}

export function itemTableRequiresExportCsv(source?: string): boolean {
  if (!source?.trim()) return false
  const props = parseComponentPropNames(source, 'ItemTable')
  if (props?.has('onExportCSV')) return true
  return /\bonExportCSV\s*[?:]/.test(source)
}

export function inferAuthSessionGetter(authSource?: string): string {
  if (!authSource?.trim()) return 'getCurrentUser'
  if (/export\s+function\s+getSession\b/.test(authSource)) return 'getSession'
  if (/export\s+function\s+getCurrentUser\b/.test(authSource)) return 'getCurrentUser'
  return 'getCurrentUser'
}
