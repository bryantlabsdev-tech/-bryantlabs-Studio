import {
  ALLOWED_DOTFILES,
  IGNORED_DIR_NAMES,
  INDEXABLE_EXTENSIONS,
} from '@/lib/repo/constants'
import { isGeneratedOrBuildArtifact } from '@/lib/repo/source-quality'

const IGNORED_FILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  '.DS_Store',
  'Thumbs.db',
])

const IGNORED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'ico',
  'woff',
  'woff2',
  'ttf',
  'eot',
  'mp4',
  'mp3',
  'wav',
  'zip',
  'tar',
  'gz',
  'pdf',
  'exe',
  'dll',
  'so',
  'dylib',
  'map',
])

export function getExtension(name: string): string {
  const i = name.lastIndexOf('.')
  if (i <= 0) return ''
  return name.slice(i + 1).toLowerCase()
}

export function shouldIgnorePath(relativePath: string): boolean {
  if (isGeneratedOrBuildArtifact(relativePath)) return true

  const normalized = relativePath.replace(/\\/g, '/')
  const parts = normalized.split('/').filter(Boolean)

  for (const part of parts) {
    if (IGNORED_DIR_NAMES.has(part)) return true
    if (part === parts[parts.length - 1] && IGNORED_FILE_NAMES.has(part)) return true

    if (part.startsWith('.') && !ALLOWED_DOTFILES.has(part)) {
      const ext = getExtension(part)
      if (!ext && part !== '.env.example') return true
    }
  }

  const fileName = parts[parts.length - 1] ?? ''
  const ext = getExtension(fileName)
  if (ext && IGNORED_EXTENSIONS.has(ext)) return true

  return false
}

export function isIndexableFile(name: string): boolean {
  if (shouldIgnorePath(name)) return false

  const ext = getExtension(name)
  if (!ext) {
    return ALLOWED_DOTFILES.has(name)
  }

  return INDEXABLE_EXTENSIONS.has(ext)
}
