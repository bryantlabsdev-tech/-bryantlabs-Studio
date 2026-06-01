import type { ProjectTemplateId } from '@/lib/project-creator/types'
import type { CreateBuildIntent } from '@/lib/project-creator/create-build-types'
import {
  displayNameFromSlug,
  extractShortProjectName,
  wouldOversizeFolderFromPrompt,
} from '@/lib/project-creator/project-name'

const GREENFIELD_RE =
  /^(?:create|build|make|scaffold|generate|start)\s+(?:me\s+)?(?:a\s+)?(.+?)(?:\s+from\s+scratch)?\.?$/i

const GREENFIELD_ALT = [
  /^(?:create|build|make)\s+(?:a\s+)?new\s+(?:project\s+)?(?:for\s+)?(.+?)(?:\s+app)?\.?$/i,
  /^new\s+project:\s*(.+)$/i,
  /^i\s+want\s+(?:a\s+)?(.+?)(?:\s+app)?\.?$/i,
  /^(?:build|make)\s+(?:a\s+)?(.+?)(?:\s+app)?\.?$/i,
]

/** Natural descriptions without "create/build" prefix */
const IMPLICIT_APP_RE =
  /^(?:a\s+)?(?:(?:modern|simple|full[- ]?stack|react|vite|next\.?js)\s+)*(calculator|todo(?:\s+list)?|portfolio|dashboard|landing(?:\s+page)?|(?:web\s+)?app|website|site)(?:\s+with\s+.+)?\.?$/i

const NEXTJS_HINTS =
  /\b(next\.?js|app router|full[- ]?stack|ssr|server[- ]?side)\b/i
const ELECTRON_HINTS = /\b(electron|desktop app|mac app|native app)\b/i
const LANDING_HINTS = /\b(landing page|marketing site|homepage only)\b/i
const PORTFOLIO_HINTS = /\b(portfolio|personal site|showcase)\b/i
const DASHBOARD_HINTS = /\b(dashboard|admin panel|analytics)\b/i
const TODO_HINTS = /\b(todo|task list|checklist)\b/i
const CALCULATOR_HINTS = /\b(calculator|calc)\b/i

/** @deprecated Use parseCreateBuildIntent */
export function parseGreenfieldProjectName(task: string): string | null {
  return parseCreateBuildIntent(task)?.projectName ?? null
}

export function parseCreateBuildIntent(task: string): CreateBuildIntent | null {
  const t = task.trim()
  if (!t || t.length < 6) return null

  let rawLabel: string | null = null
  const main = t.match(GREENFIELD_RE)
  if (main?.[1]) rawLabel = main[1]
  if (!rawLabel) {
    for (const re of GREENFIELD_ALT) {
      const m = t.match(re)
      if (m?.[1]) {
        rawLabel = m[1]
        break
      }
    }
  }

  if (!rawLabel) {
    const implicit = t.match(IMPLICIT_APP_RE)
    if (implicit) {
      rawLabel = t.replace(/^(?:a\s+)?/i, '').trim()
    }
  }

  if (!rawLabel) {
    if (!/\b(app|site|website|page|dashboard|portfolio|project|calculator|todo)\b/i.test(t)) {
      return null
    }
    if (!/^(create|build|make|scaffold|generate|start|i want)/i.test(t)) return null
    rawLabel = t
      .replace(/^(create|build|make|scaffold|generate|start)\s+(?:me\s+)?(?:a\s+)?/i, '')
      .replace(/\s+from\s+scratch\.?$/i, '')
      .trim()
  }

  if (!rawLabel || rawLabel.length < 2) return null

  const projectName = extractShortProjectName(t)
  const template = suggestTemplate(t, projectName)
  const projectType = inferProjectType(t, projectName)
  const firstBuildTask = buildFirstTask(t, projectName, projectType)

  return {
    projectName,
    displayName: displayNameFromSlug(projectName),
    template,
    firstBuildTask,
    projectType,
    folderNameTruncated: wouldOversizeFolderFromPrompt(t),
  }
}

function suggestTemplate(task: string, label: string): ProjectTemplateId {
  const blob = `${task} ${label}`
  if (ELECTRON_HINTS.test(blob)) return 'electron'
  if (NEXTJS_HINTS.test(blob)) return 'nextjs'
  if (LANDING_HINTS.test(blob) && !DASHBOARD_HINTS.test(blob)) return 'react-vite'
  return 'react-vite'
}

function inferProjectType(task: string, label: string): string {
  const blob = `${task} ${label}`.toLowerCase()
  if (CALCULATOR_HINTS.test(blob)) return 'calculator'
  if (TODO_HINTS.test(blob)) return 'todo'
  if (PORTFOLIO_HINTS.test(blob)) return 'portfolio'
  if (DASHBOARD_HINTS.test(blob)) return 'dashboard'
  if (LANDING_HINTS.test(blob)) return 'landing'
  if (ELECTRON_HINTS.test(blob)) return 'electron-app'
  return 'web-app'
}

function buildFirstTask(original: string, label: string, projectType: string): string {
  const base = original.trim()
  if (base.length > 40 && !/^build\s+me\s+/i.test(base)) return base

  switch (projectType) {
    case 'calculator':
      return `Build a modern calculator UI with keyboard support and correct arithmetic logic for: ${label}`
    case 'todo':
      return `Build a todo app with add, complete, delete, and local persistence for: ${label}`
    case 'portfolio':
      return `Build a portfolio website with hero, projects section, about, and contact form. Theme: ${label}`
    case 'dashboard':
      return `Build a dashboard UI with sidebar navigation, sample charts/cards, and responsive layout for: ${label}`
    case 'landing':
      return `Build a marketing landing page with hero, features, CTA, and footer for: ${label}`
    default:
      return `Implement the app described by the user: ${base || label}. Use the existing scaffold and make it production-ready.`
  }
}
