import type { LucideIcon } from 'lucide-react'
import {
  FileCode2,
  FileJson,
  FileType,
  Braces,
  Palette,
  FileText,
  Settings2,
  Folder,
  FolderOpen,
} from 'lucide-react'

export type FileIconKind =
  | 'typescript'
  | 'javascript'
  | 'json'
  | 'css'
  | 'markdown'
  | 'config'
  | 'file'
  | 'folder'
  | 'folder-open'

export function fileIconKind(name: string, isDir: boolean, isOpen?: boolean): FileIconKind {
  if (isDir) return isOpen ? 'folder-open' : 'folder'
  const lower = name.toLowerCase()
  if (lower.endsWith('.tsx') || lower.endsWith('.ts')) return 'typescript'
  if (lower.endsWith('.jsx') || lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs'))
    return 'javascript'
  if (lower.endsWith('.json')) return 'json'
  if (lower.endsWith('.css') || lower.endsWith('.scss') || lower.endsWith('.less')) return 'css'
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) return 'markdown'
  if (
    lower.endsWith('.config.js') ||
    lower.endsWith('.config.ts') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml') ||
    lower.endsWith('.toml') ||
    lower.endsWith('.env') ||
    lower === 'vite.config.ts' ||
    lower === 'package.json' ||
    lower === 'tsconfig.json'
  )
    return 'config'
  return 'file'
}

const ICONS: Record<FileIconKind, LucideIcon> = {
  typescript: FileCode2,
  javascript: Braces,
  json: FileJson,
  css: Palette,
  markdown: FileText,
  config: Settings2,
  file: FileType,
  folder: Folder,
  'folder-open': FolderOpen,
}

const COLORS: Partial<Record<FileIconKind, string>> = {
  typescript: 'text-sky-400',
  javascript: 'text-amber-400',
  json: 'text-amber-300',
  css: 'text-blue-400',
  markdown: 'text-bl-muted',
  config: 'text-violet-400',
  folder: 'text-amber-200/90',
  'folder-open': 'text-amber-200/90',
}

export function getFileIcon(name: string, isDir: boolean, isOpen?: boolean) {
  const kind = fileIconKind(name, isDir, isOpen)
  return { Icon: ICONS[kind], className: COLORS[kind] ?? 'text-bl-muted' }
}
