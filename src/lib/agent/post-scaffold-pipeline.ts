import type { AgentPlan } from '@/types/agent'
import type { DomainRunContext } from '@/lib/agent/app-intent'
import {
  buildGenericProductBlueprint,
  mergeBlueprintIntoPlan,
} from '@/lib/agent/generic-product-blueprint'
import { isGreenfieldCreatePrompt } from '@/lib/agent/greenfield-detection'
import { loadIndexedPathCatalog } from '@/lib/agent/paths'
import {
  buildProjectFileMap,
  type ProjectFileMap,
} from '@/lib/agent/project-file-map'
import { normalizePlanWithClassification } from '@/lib/agent/plan-classification'
import { normalizeRepoPath } from '@/lib/repo/source-quality'
import { ensureProjectReadyForAgentRun } from '@/lib/agent/agent-run-preflight'
import { rescanProjectRepo } from '@/lib/repo/service'
import { useAppStore } from '@/store/useAppStore'
import { syncActiveProjectSnapshot } from '@/lib/active-project'
import {
  resolveGreenfieldChildProjectTarget,
  rewriteGreenfieldPathsForChildProject,
} from '@/lib/agent/greenfield-child-project'
import { useDesktopStore } from '@/store/useDesktopStore'

export interface RefreshedWorkspaceState {
  catalog: Awaited<ReturnType<typeof loadIndexedPathCatalog>>
  fileMap: ProjectFileMap
  indexedCount: number
  repoPath: string
}

/** Rescan index and rebuild verified file map after scaffold writes. */
export async function refreshWorkspaceStateAfterScaffold(opts: {
  projectId: string
  objective: string
  /** Skip disk rescan when scaffold already indexed (avoids duplicate hang). */
  skipRescan?: boolean
  onStatus?: (message: string) => void
}): Promise<RefreshedWorkspaceState> {
  const emit = (msg: string) => opts.onStatus?.(msg)
  emit('refreshWorkspaceState=true')

  if (opts.skipRescan) {
    emit('indexRescanned=skipped reason=scaffold_already_rescanned')
  } else {
    try {
      const meta = await rescanProjectRepo(
        opts.projectId,
        (n) => {
          useAppStore.setState({ repoScanCount: n })
        },
        { onLog: emit }
      )
      useAppStore.setState((s) => ({
        repoMetaByProject: { ...s.repoMetaByProject, [opts.projectId]: meta },
        repoScanCount: meta.fileCount ?? null,
      }))
      syncActiveProjectSnapshot()
      emit('indexRescanned=true')
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'rescan failed'
      emit(`indexRescanned=false warning=${msg}`)
    }
  }

  const pre = await ensureProjectReadyForAgentRun({
    projectId: opts.projectId,
    objective: opts.objective,
    allowEmptyIndex: true,
  })

  return {
    catalog: pre.catalog,
    fileMap: pre.fileMap,
    indexedCount: pre.indexedCount,
    repoPath: pre.repoPath,
  }
}

function existingEditPaths(fileMap: ProjectFileMap): string[] {
  const candidates = ['src/App.tsx', 'src/App.jsx', 'src/index.css', 'src/App.css']
  const out: string[] = []
  for (const c of candidates) {
    const n = normalizeRepoPath(c)
    if (n && fileMap.existingPaths.has(n) && !out.includes(n)) out.push(n)
  }
  if (!out.includes('src/App.tsx') && fileMap.existingPaths.has('src/App.tsx')) {
    out.unshift('src/App.tsx')
  }
  if (!out.some((p) => /index\.css$/i.test(p))) {
    const css = [...fileMap.existingPaths].find((p) => /index\.css$/i.test(p))
    if (css) out.push(css)
  }
  return out
}

/**
 * Deterministic plan after greenfield scaffold — avoids blocking on slow/failed LLM planning.
 */
export function buildPostScaffoldAgentPlan(
  objective: string,
  domainCtx: DomainRunContext,
  fileMap: ProjectFileMap
): AgentPlan {
  const editPaths = rewriteGreenfieldPathsForChildProject(
    existingEditPaths(fileMap),
    useDesktopStore.getState().repoPath ?? '',
    objective
  )
  const summary =
    domainCtx.appIntent === 'counter'
      ? 'Implement counter UI (display, +/−, reset) with dark mobile-friendly styles'
      : domainCtx.appIntent === 'calculator'
        ? 'Implement calculator UI in scaffolded Vite React project'
        : `Implement ${domainCtx.productIntent} app per user request`

  const base: AgentPlan = {
    summary,
    steps: [
      {
        order: 1,
        title: 'Implement product UI',
        description: objective.trim().slice(0, 800),
        files: editPaths,
      },
      {
        order: 2,
        title: 'Verify and preview',
        description:
          'Run npx tsc --noEmit, npm run build, start preview, fix errors before finishing.',
        files: editPaths,
      },
    ],
    filesLikelyChanged: editPaths.map((path) => ({
      path,
      reason: 'Greenfield post-scaffold implementation',
      risk: 'medium' as const,
      newFile: false,
    })),
    risks: ['Greenfield deterministic plan after scaffold'],
    approvalQuestion: 'Approve to generate and apply the app UI?',
    fileClassification: {
      readExistingFiles: [],
      editExistingFiles: editPaths,
      createNewFiles: [],
    },
  }

  if (domainCtx.appIntent === 'generic_react_app') {
    const blueprint = buildGenericProductBlueprint(objective, {
      existingPaths: fileMap.existingPaths,
    })
    return normalizePlanWithClassification(mergeBlueprintIntoPlan(base, blueprint))
  }

  if (domainCtx.appIntent === 'counter') {
    const createPaths = fileMap.existingPaths.has('src/components/CounterControls.tsx')
      ? []
      : ['src/components/CounterControls.tsx']
    const createNorm = createPaths
      .map((p) => normalizeRepoPath(p))
      .filter((p): p is string => !!p && !fileMap.existingPaths.has(p))

    const plan: AgentPlan = {
      ...base,
      summary:
        'Counter: display, Increase, Decrease, Reset; dark theme; mobile-friendly CSS',
      fileClassification: {
        readExistingFiles: [],
        editExistingFiles: editPaths,
        createNewFiles: createNorm,
      },
      filesLikelyChanged: [
        ...editPaths.map((path) => ({
          path,
          reason: 'Counter entry and styles',
          risk: 'medium' as const,
          newFile: false,
        })),
        ...createNorm.map((path) => ({
          path,
          reason: 'Counter controls component',
          risk: 'low' as const,
          newFile: true,
        })),
      ],
    }
    return normalizePlanWithClassification(plan)
  }

  return normalizePlanWithClassification(base)
}

export function shouldUsePostScaffoldDeterministicPlan(opts: {
  objective: string
  scaffoldJustCompleted: boolean
  domainCtx: DomainRunContext
}): boolean {
  if (!opts.scaffoldJustCompleted) return false
  if (!isGreenfieldCreatePrompt(opts.objective)) return false
  return opts.domainCtx.scaffoldMode || opts.domainCtx.broadUiRebuild
}

export const POST_SCAFFOLD_PLAN_REBUILT_LOG = 'postScaffoldPlanRebuilt=true'
export const POST_SCAFFOLD_GENERATION_STARTED_LOG = 'postScaffoldGenerationStarted=true'
export const POST_SCAFFOLD_BROAD_GENERATION_LOG = 'postScaffoldBroadGenerationStarted=true'
export const SCAFFOLD_WITHOUT_GENERATION_MSG =
  'Scaffold completed but generation did not start.'
