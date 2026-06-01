import type { AppAssemblyPlan } from '@/lib/agent/app-tsx-assembly-plan'
import { validateIntegratedGreenfieldApp } from '@/lib/agent/app-tsx-assembly-validation'
import { inferAuthSessionGetter } from '@/lib/agent/greenfield-component-wiring'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

export function relatedFileContent(
  relatedFiles: Record<string, string> | undefined,
  suffix: string
): string | undefined {
  if (!relatedFiles) return undefined
  const target = suffix.toLowerCase()
  for (const [path, content] of Object.entries(relatedFiles)) {
    const norm = (normalizeRepoPath(path) || path).toLowerCase()
    if (norm === target || norm.endsWith(`/${target}`)) return content
  }
  return undefined
}

/** Exported function/const names from a TS module (best-effort). */
export function parseExportedBindingNames(source: string): Set<string> {
  const names = new Set<string>()
  for (const m of source.matchAll(
    /export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g
  )) {
    if (m[1]) names.add(m[1])
  }
  for (const m of source.matchAll(
    /export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g
  )) {
    if (m[1]) names.add(m[1])
  }
  return names
}

export function parseComponentPropNames(
  source: string,
  componentName: string
): Set<string> | null {
  const iface = new RegExp(
    `(?:export\\s+)?interface\\s+${componentName}Props\\s*\\{([^}]*)\\}`,
    's'
  )
  const m = source.match(iface)
  if (!m?.[1]) return null
  const props = new Set<string>()
  for (const line of m[1].split('\n')) {
    const prop = line.match(/^\s*([A-Za-z_$][\w$]*)\s*[?:]/)
    if (prop?.[1]) props.add(prop[1])
  }
  return props
}

function parseNamedImportsFromModule(
  content: string,
  moduleSuffix: string
): string[] {
  const imported: string[] = []
  const re = new RegExp(
    `import\\s+\\{([^}]+)\\}\\s+from\\s+['"][^'"]*${moduleSuffix.replace(/\./g, '\\.')}['"]`,
    'g'
  )
  for (const m of content.matchAll(re)) {
    const block = m[1] ?? ''
    for (const part of block.split(',')) {
      const name = part
        .trim()
        .split(/\s+as\s+/i)[0]
        ?.trim()
      if (name) imported.push(name)
    }
  }
  return imported
}

export function validateAppAgainstProjectLibs(
  appContent: string,
  relatedFiles?: Record<string, string>
): string[] {
  const errors: string[] = []
  const api = relatedFileContent(relatedFiles, 'src/lib/api.ts')
  const types = relatedFileContent(relatedFiles, 'src/types/index.ts')

  if (api) {
    const apiExports = parseExportedBindingNames(api)
    if (/import\s+\*\s+as\s+expenseApi\b/.test(appContent)) {
      for (const call of [
        'loadExpenses',
        'saveExpenses',
        'addExpense',
        'fetchExpenses',
        'createExpense',
        'updateExpense',
        'deleteExpense',
      ] as const) {
        if (
          new RegExp(`expenseApi\\.${call}\\s*\\(`).test(appContent) &&
          !apiExports.has(call)
        ) {
          errors.push(
            `greenfield_app_api_call: App calls expenseApi.${call}() but api.ts does not export ${call}`
          )
        }
      }
    }
    for (const name of parseNamedImportsFromModule(appContent, 'lib/api')) {
      if (!apiExports.has(name)) {
        const alias =
          name === 'getExpenses' && apiExports.has('loadExpenses')
            ? 'loadExpenses'
            : name === 'setExpenses' && apiExports.has('saveExpenses')
              ? 'saveExpenses'
              : null
        errors.push(
          alias
            ? `greenfield_app_api_import: App imports "${name}" but api.ts exports "${alias}" — use the real export name`
            : `greenfield_app_api_import: App imports "${name}" but api.ts does not export it`
        )
      }
    }
  }

  if (types) {
    const typeExports = new Set<string>()
    for (const m of types.matchAll(
      /export\s+(?:type|interface)\s+([A-Za-z_$][\w$]*)/g
    )) {
      if (m[1]) typeExports.add(m[1])
    }
    for (const m of appContent.matchAll(
      /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+['"][^'"]*types/g
    )) {
      for (const part of (m[1] ?? '').split(',')) {
        const name = part.trim().split(/\s+as\s+/i)[0]?.trim()
        if (name && !typeExports.has(name)) {
          errors.push(
            `greenfield_app_types_import: App imports "${name}" but ${'src/types/index.ts'} does not export it — add the export or import from the correct module`
          )
        }
      }
    }
  }

  {
    const authScreen = relatedFileContent(relatedFiles, 'src/components/AuthScreen.tsx')
    if (authScreen) {
      const allowed = parseComponentPropNames(authScreen, 'AuthScreen')
      const used = appContent.match(/<AuthScreen\s+([^/>]+)\/?>/)
      if (allowed && used?.[1]) {
        for (const prop of used[1].matchAll(/([A-Za-z_$][\w$]*)\s*=/g)) {
          const name = prop[1]
          if (name && !allowed.has(name)) {
            errors.push(
              `greenfield_app_authscreen_props: AuthScreen does not accept "${name}" — allowed: ${[...allowed].join(', ')}`
            )
          }
        }
      }
    }
    const entryForm = relatedFileContent(relatedFiles, 'src/components/EntryForm.tsx')
    if (entryForm) {
      const allowed = parseComponentPropNames(entryForm, 'EntryForm')
      const used = appContent.match(/<EntryForm\s+([^/>]+)\/?>/)
      if (allowed && used?.[1]) {
        for (const prop of used[1].matchAll(/([A-Za-z_$][\w$]*)\s*=/g)) {
          const name = prop[1]
          if (name && !allowed.has(name)) {
            errors.push(
              `greenfield_app_entryform_props: EntryForm does not accept "${name}" — allowed: ${[...allowed].join(', ')}`
            )
          }
        }
      }
    }
    const sessionGetter = relatedFileContent(relatedFiles, 'src/lib/auth.ts')
    if (sessionGetter) {
      const getter = inferAuthSessionGetter(sessionGetter)
      if (
        getter &&
        !new RegExp(`authLib\\.${getter}\\s*\\(`).test(appContent) &&
        /authLib\.\w+\s*\(/.test(appContent)
      ) {
        errors.push(
          `greenfield_app_auth_getter: use authLib.${getter}() — not a different session helper name`
        )
      }
    }
  }

  const itemTable = relatedFileContent(relatedFiles, 'src/components/ItemTable.tsx')
  if (itemTable) {
    const allowed = parseComponentPropNames(itemTable, 'ItemTable')
    if (allowed) {
      const usage = appContent.match(/<ItemTable\s+([^/>]+)\/?>/)
      if (usage?.[1]) {
        for (const prop of usage[1].matchAll(/([A-Za-z_$][\w$]*)\s*=/g)) {
          const name = prop[1]
          if (name && !allowed.has(name)) {
            errors.push(
              `greenfield_app_itemtable_props: ItemTable does not accept prop "${name}" — allowed: ${[...allowed].join(', ')}`
            )
          }
        }
        if (allowed.has('onExportCSV') && !/onExportCSV\s*=/.test(usage[1])) {
          errors.push(
            'greenfield_app_itemtable_props: ItemTable requires onExportCSV — wire CSV export from App.tsx'
          )
        }
      } else if (allowed.has('onExportCSV') && /<ItemTable\b/.test(appContent)) {
        errors.push(
          'greenfield_app_itemtable_props: ItemTable requires onExportCSV — wire CSV export from App.tsx'
        )
      }
    }
  }

  return errors
}

/** True when App.tsx should be re-assembled after lib/component repairs. */
export function greenfieldAppNeedsReassembly(
  appContent: string,
  plan: AppAssemblyPlan,
  related?: Record<string, string>
): boolean {
  if (!validateIntegratedGreenfieldApp(appContent, plan, related).ok) {
    return true
  }
  return validateAppAgainstProjectLibs(appContent, related).length > 0
}

/** Reliable profile: validate App against stub components + libs only (never LLM-enhanced props). */
export function buildReliableAssemblyRelatedFiles(
  cacheRelated: Record<string, string> | undefined,
  stubContracts: Record<string, string> | undefined,
  reliableExpenseTracker?: boolean
): Record<string, string> | undefined {
  if (!reliableExpenseTracker) {
    return mergeStubContractsOverComponents(cacheRelated, stubContracts)
  }
  if (!stubContracts || !Object.keys(stubContracts).length) {
    return cacheRelated
  }
  const out: Record<string, string> = { ...stubContracts }
  if (cacheRelated) {
    for (const [path, content] of Object.entries(cacheRelated)) {
      if (/\/components\/[^/]+\.tsx$/i.test(path)) continue
      out[path] = content
      const norm = normalizeRepoPath(path) || path
      if (norm !== path) out[norm] = content
    }
  }
  return out
}

/** Prefer stub component contracts over enhanced LLM sources when validating App.tsx. */
export function mergeStubContractsOverComponents(
  relatedFiles: Record<string, string> | undefined,
  stubContracts: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!stubContracts || !Object.keys(stubContracts).length) {
    return relatedFiles
  }
  const merged = { ...(relatedFiles ?? {}) }
  for (const [path, content] of Object.entries(stubContracts)) {
    if (!/\/components\/[^/]+\.tsx$/i.test(path)) continue
    merged[path] = content
    const norm = normalizeRepoPath(path) || path
    if (norm !== path) merged[norm] = content
  }
  return merged
}

export function relatedFilesFromContentMap(
  map?: Map<string, string>
): Record<string, string> | undefined {
  if (!map?.size) return undefined
  return Object.fromEntries(map)
}

export function planRequiresAuthUser(plannedPaths: string[]): boolean {
  return plannedPaths.some((p) => {
    const norm = (normalizeRepoPath(p) || p).toLowerCase()
    return norm.endsWith('/src/lib/auth.ts') || norm.endsWith('/auth.ts')
  })
}

export function validateTypesModuleForPlan(
  typesContent: string,
  opts: { entityType: string; requiresAuthUser: boolean }
): string[] {
  const errors: string[] = []
  const entityRe = new RegExp(
    `export\\s+(?:type|interface)\\s+${opts.entityType}\\b`
  )
  if (!entityRe.test(typesContent)) {
    errors.push(
      `greenfield_types_missing_entity: types module must export ${opts.entityType}`
    )
  }
  if (opts.requiresAuthUser && !/export\s+interface\s+AuthUser\b/.test(typesContent)) {
    errors.push(
      'greenfield_types_missing_auth_user: types module must export interface AuthUser when auth.ts is in the plan'
    )
  }
  return errors
}
