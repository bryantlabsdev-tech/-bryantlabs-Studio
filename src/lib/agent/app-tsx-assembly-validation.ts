import { isGreenfieldAppPlaceholderShell } from '@/lib/agent/app-tsx-greenfield-placeholder'
import {
  relativeImportPathFromApp,
  componentNameFromPath,
  type AppAssemblyPlan,
} from '@/lib/agent/app-tsx-assembly-plan'
import { hasImportFromModule } from '@/lib/agent/app-tsx-import-detection'
import { validateAppAgainstProjectLibs } from '@/lib/agent/greenfield-lib-signature-validation'

/** Components that may exist without being mounted on the main dashboard shell. */
const OPTIONAL_APP_COMPONENTS = new Set(['AuthScreen'])

function requiredComponentPaths(plan: AppAssemblyPlan): string[] {
  return plan.componentPaths.filter((p) => {
    const name = componentNameFromPath(p)
    return name && !OPTIONAL_APP_COMPONENTS.has(name)
  })
}

function importPathVariants(appPath: string, targetPath: string): string[] {
  const base = relativeImportPathFromApp(appPath, targetPath)
  const variants = new Set([base])
  if (!base.endsWith('/index')) variants.add(`${base}/index`)
  return [...variants]
}

/** Self-closing JSX with no props — fails tsc when the component requires props. */
function rendersWithoutProps(content: string, componentName: string): boolean {
  return (
    new RegExp(`<${componentName}\\s*/>`).test(content) ||
    new RegExp(`<${componentName}\\s*>\\s*</${componentName}>`).test(content)
  )
}

export function validateIntegratedGreenfieldApp(
  content: string,
  plan: AppAssemblyPlan,
  relatedFiles?: Record<string, string>,
  opts?: { skipComponentPropChecks?: boolean }
): { ok: boolean; errors: string[] } {
  const errors: string[] = []

  if (isGreenfieldAppPlaceholderShell(content)) {
    errors.push(
      'App.tsx is still a placeholder shell — must import and render generated components.'
    )
  }

  for (const componentPath of requiredComponentPaths(plan)) {
    const name = componentNameFromPath(componentPath)
    if (!name) continue
    const paths = importPathVariants(plan.appPath, componentPath)
    if (!hasImportFromModule(content, name, paths)) {
      errors.push(`Missing import for ${name} from ${paths[0]}`)
    }
    const jsxRe = new RegExp(`<${name}(?:\\s|>|/)`)
    if (!jsxRe.test(content)) {
      errors.push(`App.tsx must render <${name} /> (or similar) in the layout.`)
    }
    if (rendersWithoutProps(content, name)) {
      errors.push(
        `App.tsx renders <${name} /> without required props — wire state and handlers.`
      )
    }
  }

  if (plan.typesPath) {
    const typePaths = importPathVariants(plan.appPath, plan.typesPath)
    const hasTypesFromPath = typePaths.some(
      (typesImport) =>
        content.includes(`from '${typesImport}'`) ||
        content.includes(`from "${typesImport}"`)
    )
    if (!hasTypesFromPath) {
      errors.push(`Import canonical entity types from ${typePaths[0]}`)
    }
  }

  if (!opts?.skipComponentPropChecks) {
    errors.push(...validateAppAgainstProjectLibs(content, relatedFiles))
  }

  return { ok: errors.length === 0, errors }
}
