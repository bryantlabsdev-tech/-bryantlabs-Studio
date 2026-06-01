import { inferEntityType } from '@/lib/agent/generation-contract'
import type { AppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import {
  relativeImportPathFromApp,
  componentNameFromPath,
} from '@/lib/agent/app-tsx-assembly-plan'
import { isGreenfieldAppPlaceholderShell } from '@/lib/agent/app-tsx-greenfield-placeholder'
import { inferGreenfieldApiMode } from '@/lib/agent/greenfield-api-contract'
import { buildApiWiringBlocks } from '@/lib/agent/greenfield-expense-app-wiring'
import {
  authScreenPassesAuthUser,
  inferAuthScreenCallbackProp,
  inferAuthSessionGetter,
  inferAuthUserTypeName,
  inferEntryFormCancelProp,
  inferEntryFormEditProp,
  inferEntryFormSubmitProp,
  itemTableRequiresExportCsv,
} from '@/lib/agent/greenfield-component-wiring'
import { relatedFileContent } from '@/lib/agent/greenfield-lib-signature-validation'

/** Dashboard components wired in the deterministic App layout. */
const OPTIONAL_DETERMINISTIC_COMPONENTS = new Set(['AuthScreen'])

const NON_ENTITY_TYPE_NAMES = new Set([
  'Category',
  'Props',
  'State',
  'Config',
  'AuthUser',
])

function requiredDashboardComponents(plan: AppAssemblyPlan): string[] {
  return plan.componentPaths.filter((p) => {
    const name = componentNameFromPath(p)
    return name && !OPTIONAL_DETERMINISTIC_COMPONENTS.has(name)
  })
}

function hasPlannedLib(plan: AppAssemblyPlan, suffix: string): boolean {
  return plan.libPaths.some((p) => p.toLowerCase().endsWith(suffix))
}

function planHasComponent(plan: AppAssemblyPlan, name: string): boolean {
  return plan.componentNames.includes(name)
}

export function inferAssemblyEntityType(
  objective: string,
  typesFileContent?: string
): string {
  const fromObjective = inferEntityType(objective)
  if (!typesFileContent?.trim()) return fromObjective

  const interfaces = [
    ...typesFileContent.matchAll(/export\s+interface\s+([A-Z][A-Za-z0-9]*)/g),
  ].map((m) => m[1])

  const typeAliases = [
    ...typesFileContent.matchAll(/export\s+type\s+([A-Z][A-Za-z0-9]*)\s*=/g),
  ].map((m) => m[1])

  const isEntityName = (name: string) =>
    !NON_ENTITY_TYPE_NAMES.has(name) &&
    !name.endsWith('Props') &&
    !name.endsWith('Draft')

  if (interfaces.includes(fromObjective)) return fromObjective

  const iface = interfaces.find(isEntityName)
  if (iface) return iface

  const objectAlias = typeAliases.find((name) => {
    if (!isEntityName(name)) return false
    return new RegExp(`export\\s+type\\s+${name}\\s*=\\s*\\{`).test(typesFileContent)
  })
  if (objectAlias) return objectAlias

  if (interfaces.includes('Expense')) return 'Expense'

  return fromObjective
}

export function supportsExpenseTrackerWiring(plan: AppAssemblyPlan): boolean {
  return (
    planHasComponent(plan, 'EntryForm') &&
    planHasComponent(plan, 'ItemTable') &&
    planHasComponent(plan, 'SummaryPanel')
  )
}

function buildWiredExpenseTrackerApp(
  plan: AppAssemblyPlan,
  entity: string,
  opts: {
    objective: string
    appTitle?: string
    typesFileContent?: string
    apiFileContent?: string
    authFileContent?: string
    componentFiles?: Record<string, string>
  }
): string {
  const typesImport = plan.typesPath
    ? relativeImportPathFromApp(plan.appPath, plan.typesPath)
    : null
  const apiPath = plan.libPaths.find((p) => /\/api\.ts$/i.test(p))
  const authPath = plan.libPaths.find((p) => /\/auth\.ts$/i.test(p))
  const authScreenPath = plan.componentPaths.find((p) => /AuthScreen/i.test(p))
  const hasDetail = planHasComponent(plan, 'DetailPanel')
  const hasAuth = planHasComponent(plan, 'AuthScreen') && authPath && authScreenPath
  const hasApi = Boolean(apiPath)
  const entryFormSrc = relatedFileContent(
    opts.componentFiles,
    'src/components/EntryForm.tsx'
  )
  const authScreenSrc = relatedFileContent(
    opts.componentFiles,
    'src/components/AuthScreen.tsx'
  )
  const itemTableSrc = relatedFileContent(
    opts.componentFiles,
    'src/components/ItemTable.tsx'
  )
  const typesFileContent = opts.typesFileContent
  const entrySubmitProp = inferEntryFormSubmitProp(entryFormSrc)
  const entryEditProp = inferEntryFormEditProp(entryFormSrc)
  const entryCancelProp = inferEntryFormCancelProp(entryFormSrc)
  const authCallbackProp = inferAuthScreenCallbackProp(authScreenSrc)
  const authUsesUserObject = authScreenPassesAuthUser(authScreenSrc)
  const authSessionGetter = inferAuthSessionGetter(opts.authFileContent)
  const authUserType = inferAuthUserTypeName(
    typesFileContent,
    opts.authFileContent,
    authScreenSrc
  )
  const itemTableExportCsv = itemTableRequiresExportCsv(itemTableSrc)
  const csvPath = plan.libPaths.find((p) => /\/csv\.ts$/i.test(p))
  const apiMode = hasApi
    ? inferGreenfieldApiMode(opts.apiFileContent)
    : 'unknown'
  const effectiveApiMode = apiMode === 'unknown' ? 'sync_local' : apiMode
  const apiWiring = hasApi
    ? buildApiWiringBlocks(effectiveApiMode, {
        apiFileContent: opts.apiFileContent,
      })
    : null

  const lines: string[] = [
    "import { useState, useEffect, useCallback } from 'react'",
  ]
  if (typesImport) {
    const typeImports = authUsesUserObject && hasAuth
      ? `${entity}, AuthUser`
      : entity
    lines.push(`import type { ${typeImports} } from '${typesImport}'`)
  }
  for (const componentPath of requiredDashboardComponents(plan)) {
    const name = componentNameFromPath(componentPath)
    lines.push(
      `import ${name} from '${relativeImportPathFromApp(plan.appPath, componentPath)}'`
    )
  }
  if (hasAuth) {
    lines.push(
      `import AuthScreen from '${relativeImportPathFromApp(plan.appPath, authScreenPath)}'`
    )
    lines.push(
      `import * as authLib from '${relativeImportPathFromApp(plan.appPath, authPath!)}'`
    )
  }
  if (hasApi) {
    lines.push(
      `import * as expenseApi from '${relativeImportPathFromApp(plan.appPath, apiPath!)}'`
    )
  }
  if (itemTableExportCsv && csvPath) {
    lines.push(
      `import * as expenseCsv from '${relativeImportPathFromApp(plan.appPath, csvPath)}'`
    )
  }

  const title =
    opts.appTitle ??
    (/\bexpense\b/i.test(opts.objective) ? 'Expense Tracker' : 'Dashboard')

  const jsx: string[] = []
  if (hasDetail) {
    jsx.push(
      '        <DetailPanel expense={selectedExpense} onClose={closeDetail} onEdit={handleEdit} onDelete={handleDelete} />'
    )
  }
  if (planHasComponent(plan, 'EntryForm')) {
    jsx.push(
      `        <EntryForm ${entrySubmitProp}={handleSubmit} ${entryEditProp}={editingExpense} ${entryCancelProp}={cancelEdit} />`
    )
  }
  if (planHasComponent(plan, 'SummaryPanel')) {
    jsx.push('        <SummaryPanel expenses={expenses} />')
  }
  if (planHasComponent(plan, 'ItemTable')) {
    const exportProp = itemTableExportCsv ? ' onExportCSV={handleExportCsv}' : ''
    jsx.push(
      `        <ItemTable expenses={expenses} onEdit={handleEdit} onDelete={handleDelete}${exportProp} />`
    )
  }

  const authGuard = hasAuth
    ? authUsesUserObject
      ? `
  const handleLogin = (loggedInUser: ${authUserType}) => {
    setUser(loggedInUser)
  }

  if (!user) {
    return <AuthScreen ${authCallbackProp}={handleLogin} />
  }
`
      : `
  const handleAuth = (name: string) => {
    authLib.login(name)
    setUsername(name)
  }

  if (!username) {
    return <AuthScreen ${authCallbackProp}={handleAuth} />
  }
`
    : ''

  const loadEffect = hasApi
    ? apiWiring!.loadEffect
    : ''
  const authEffect = hasAuth
    ? authUsesUserObject
      ? `    setUser(authLib.${authSessionGetter}())`
      : `    setUsername(authLib.${authSessionGetter}()?.username ?? authLib.${authSessionGetter}()?.name ?? null)`
    : ''

  const persistBody = hasApi ? apiWiring!.persistBody : '    setExpenses(next)'

  const submitBody = hasApi
    ? apiWiring!.submitBody
    : `    setExpenses((prev) => {
      const idx = prev.findIndex((e) => e.id === expense.id)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = expense
        return next
      }
      return [...prev, expense]
    })`

  const deleteBody = hasApi
    ? apiWiring!.deleteBody
    : '    setExpenses((prev) => prev.filter((e) => e.id !== id))'

  const submitClearLine =
    hasApi && effectiveApiMode === 'async_rest' ? '' : '    setEditingExpense(null)'
  const submitDeps =
    hasApi && effectiveApiMode === 'async_rest'
      ? '[expenses, editingExpense]'
      : '[expenses, persist]'
  const deleteDeps = hasApi ? apiWiring!.deleteDeps : '[expenses]'

  const selectedState = hasDetail
    ? `  const [selectedExpense, setSelectedExpense] = useState(null as ${entity} | null)`
    : ''
  const authState = hasAuth
    ? authUsesUserObject
      ? `  const [user, setUser] = useState(null as ${authUserType} | null)`
      : '  const [username, setUsername] = useState(null as string | null)'
    : ''

  const exportHandler = itemTableExportCsv
    ? `
  const handleExportCsv = () => {
    expenseCsv.exportToCSV(expenses)
  }
`
    : ''

  return `${lines.join('\n')}

export default function App() {
  const [expenses, setExpenses] = useState([] as ${entity}[])
  const [editingExpense, setEditingExpense] = useState(null as ${entity} | null)
${selectedState}
${authState}

  useEffect(() => {
${loadEffect}
${authEffect}
  }, [])

  const persist = useCallback((next: ${entity}[]) => {
${persistBody}
  }, [])

  const handleSubmit = useCallback((expense: ${entity}) => {
${submitBody}
    setEditingExpense(null)
  }, [expenses, persist])

  const handleDelete = useCallback((id: string) => {
${deleteBody}
${hasDetail ? '    if (selectedExpense?.id === id) setSelectedExpense(null)' : ''}
    if (editingExpense?.id === id) setEditingExpense(null)
  }, ${deleteDeps})

  const handleEdit = useCallback((expense: ${entity}) => {
    setEditingExpense(expense)
${hasDetail ? '    setSelectedExpense(null)' : ''}
  }, [])
${hasDetail ? '  const closeDetail = () => setSelectedExpense(null)' : ''}
  const cancelEdit = () => setEditingExpense(null)
${exportHandler}${authGuard}
  return (
    <div className="app-layout">
      <header className="app-header">
        <h1>${title}</h1>
      </header>
      <main className="app-main">
${jsx.join('\n')}
      </main>
    </div>
  )
}
`
}

/**
 * Known-good App.tsx template using only planned paths.
 * Expense-tracker plans get full prop wiring; others get import-only layout.
 */
export function buildDeterministicIntegratedApp(
  plan: AppAssemblyPlan,
  opts: {
    objective: string
    typesFileContent?: string
    apiFileContent?: string
    authFileContent?: string
    componentFiles?: Record<string, string>
    appTitle?: string
  }
): string {
  const entity = inferAssemblyEntityType(opts.objective, opts.typesFileContent)
  const wiredOpts = {
    ...opts,
    typesFileContent: opts.typesFileContent,
  }

  if (supportsExpenseTrackerWiring(plan)) {
    return buildWiredExpenseTrackerApp(plan, entity, wiredOpts)
  }

  const components = requiredDashboardComponents(plan)
  const lines: string[] = ["import { useState } from 'react'"]

  if (plan.typesPath) {
    const typesImport = relativeImportPathFromApp(plan.appPath, plan.typesPath)
    lines.push(`import type { ${entity} } from '${typesImport}'`)
  }

  for (const componentPath of components) {
    const name = componentNameFromPath(componentPath)
    const imp = relativeImportPathFromApp(plan.appPath, componentPath)
    lines.push(`import ${name} from '${imp}'`)
  }

  if (hasPlannedLib(plan, 'api.ts')) {
    const apiPath = plan.libPaths.find((p) => /\/api\.ts$/i.test(p))!
    lines.push(
      `import * as expenseApi from '${relativeImportPathFromApp(plan.appPath, apiPath)}'`
    )
  }

  const title =
    opts.appTitle ??
    (/\bexpense\b/i.test(opts.objective) ? 'Expense Tracker' : 'Dashboard')

  const jsxBlocks = components.map((p) => {
    const name = componentNameFromPath(p)
    return `        <${name} />`
  })

  const stateLine = plan.typesPath
    ? `  const [items, setItems] = useState([] as ${entity}[])`
    : `  const [items, setItems] = useState([])`

  const libVoidLines: string[] = []
  if (hasPlannedLib(plan, 'api.ts')) libVoidLines.push('  void expenseApi')
  const voidItems = plan.typesPath ? '  void items' : ''

  return `${lines.join('\n')}

export default function App() {
${stateLine}
${libVoidLines.join('\n')}
${voidItems}

  return (
    <div className="app-layout">
      <header className="app-header">
        <h1>${title}</h1>
      </header>
      <main className="app-main">
${jsxBlocks.join('\n')}
      </main>
    </div>
  )
}
`
}

export function isValidDeterministicAssemblyCandidate(
  content: string,
  plan: AppAssemblyPlan
): boolean {
  if (isGreenfieldAppPlaceholderShell(content)) return false
  if (!/export\s+default\s+function\s+App\s*\(/.test(content)) return false
  for (const p of requiredDashboardComponents(plan)) {
    const name = componentNameFromPath(p)
    if (!content.includes(`import ${name} from`)) return false
    if (!new RegExp(`<${name}(?:\\s|>|/)`).test(content)) return false
  }
  if (supportsExpenseTrackerWiring(plan)) {
    if (!/handleSubmit/.test(content)) return false
    if (/<EntryForm\s*\/>/.test(content)) return false
  }
  return true
}
