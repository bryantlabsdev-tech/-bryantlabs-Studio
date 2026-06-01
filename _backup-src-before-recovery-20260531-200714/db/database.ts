import Dexie, { type Table } from 'dexie'
import type { AppSettings, ChatSession, ProjectProfile } from '@/types'
import type { AgentFileBackup, AgentSession } from '@/types/agent'
import type { AgentCheckpoint, AgentRun } from '@/types/agent-run'
import type { SymbolGraphSnapshot } from '@/types/symbol-graph'
import type { RepoIntelligenceSnapshot } from '@/types/repo-intelligence'
import type {
  RepoEmbeddingChunk,
  RepoFileRecord,
  RepoGraphSnapshot,
  RepoHandleRecord,
  RepoMeta,
} from '@/types/repo'
import { DEFAULT_PROJECTS } from '@/lib/projects'
import { DEFAULT_SETTINGS } from '@/types'
import { redactSettingsForExport } from '@/lib/ai/settings'

export class BLDatabase extends Dexie {
  projects!: Table<ProjectProfile, string>
  chatSessions!: Table<ChatSession, string>
  settings!: Table<AppSettings, string>
  repoMeta!: Table<RepoMeta, string>
  repoFiles!: Table<RepoFileRecord, number>
  repoHandles!: Table<RepoHandleRecord, string>
  repoGraph!: Table<RepoGraphSnapshot, string>
  agentSessions!: Table<AgentSession, string>
  agentBackups!: Table<AgentFileBackup, number>
  agentRuns!: Table<AgentRun, string>
  agentCheckpoints!: Table<AgentCheckpoint, string>
  symbolGraph!: Table<SymbolGraphSnapshot, string>
  repoIntelligence!: Table<RepoIntelligenceSnapshot, string>
  repoEmbeddings!: Table<RepoEmbeddingChunk, number>

  constructor() {
    super('BryantLabsDevAssistant')
    this.version(1).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
    })
    this.version(2).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
      repoMeta: 'projectId, status, indexedAt',
      repoFiles: '++id, projectId, path',
      repoHandles: 'projectId',
    })
    this.version(3).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
      repoMeta: 'projectId, status, indexedAt',
      repoFiles: '++id, projectId, path',
      repoHandles: 'projectId',
      repoGraph: 'projectId',
    })
    this.version(4).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
      repoMeta: 'projectId, status, indexedAt',
      repoFiles: '++id, projectId, path',
      repoHandles: 'projectId',
      repoGraph: 'projectId',
      agentSessions: 'id, projectId, updatedAt',
      agentBackups: '++id, batchId, sessionId, path',
    })
    this.version(5).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
      repoMeta: 'projectId, status, indexedAt',
      repoFiles: '++id, projectId, path',
      repoHandles: 'projectId',
      repoGraph: 'projectId',
      agentSessions: 'id, projectId, updatedAt',
      agentBackups: '++id, batchId, sessionId, path',
      agentRuns: 'id, projectId, sessionId, status, updatedAt',
      agentCheckpoints: 'id, runId, sessionId, createdAt',
    })
    this.version(6).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
      repoMeta: 'projectId, status, indexedAt',
      repoFiles: '++id, projectId, path',
      repoHandles: 'projectId',
      repoGraph: 'projectId',
      agentSessions: 'id, projectId, updatedAt',
      agentBackups: '++id, batchId, sessionId, path',
      agentRuns: 'id, projectId, sessionId, status, updatedAt',
      agentCheckpoints: 'id, runId, sessionId, createdAt',
      symbolGraph: 'projectId',
    })
    this.version(7).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
      repoMeta: 'projectId, status, indexedAt',
      repoFiles: '++id, projectId, path',
      repoHandles: 'projectId',
      repoGraph: 'projectId',
      agentSessions: 'id, projectId, updatedAt',
      agentBackups: '++id, batchId, sessionId, path',
      agentRuns: 'id, projectId, sessionId, status, updatedAt',
      agentCheckpoints: 'id, runId, sessionId, createdAt',
      symbolGraph: 'projectId',
      repoIntelligence: 'projectId',
    })
    this.version(8).stores({
      projects: 'id, slug, name, updatedAt',
      chatSessions: 'id, projectId, updatedAt',
      settings: 'id',
      repoMeta: 'projectId, status, indexedAt',
      repoFiles: '++id, projectId, path',
      repoHandles: 'projectId',
      repoGraph: 'projectId',
      agentSessions: 'id, projectId, updatedAt',
      agentBackups: '++id, batchId, sessionId, path',
      agentRuns: 'id, projectId, sessionId, status, updatedAt',
      agentCheckpoints: 'id, runId, sessionId, createdAt',
      symbolGraph: 'projectId',
      repoIntelligence: 'projectId',
      repoEmbeddings: '++id, projectId, path',
    })
  }
}

export const db = new BLDatabase()

let initialized = false

export async function initializeDatabase(): Promise<void> {
  if (initialized) return

  const projectCount = await db.projects.count()
  if (projectCount === 0) {
    await db.projects.bulkAdd(DEFAULT_PROJECTS)
  }

  const settings = await db.settings.get('settings')
  if (!settings) {
    await db.settings.put(DEFAULT_SETTINGS)
  }

  initialized = true
}

export async function exportAllData(): Promise<string> {
  const [projects, chatSessions, settings, repoMeta, repoFiles] = await Promise.all([
    db.projects.toArray(),
    db.chatSessions.toArray(),
    db.settings.toArray(),
    db.repoMeta.toArray(),
    db.repoFiles.toArray(),
  ])
  return JSON.stringify(
    {
      version: 2,
      exportedAt: new Date().toISOString(),
      projects,
      chatSessions,
      settings: redactSettingsForExport(settings[0] ?? { ...DEFAULT_SETTINGS }),
      repoMeta,
      repoFiles,
    },
    null,
    2
  )
}

export async function importAllData(json: string): Promise<void> {
  const data = JSON.parse(json) as {
    projects?: ProjectProfile[]
    chatSessions?: ChatSession[]
    settings?: AppSettings
    repoMeta?: RepoMeta[]
    repoFiles?: RepoFileRecord[]
  }

  await db.transaction('rw', db.projects, db.chatSessions, db.settings, async () => {
    if (data.projects?.length) {
      await db.projects.clear()
      await db.projects.bulkAdd(data.projects)
    }
    if (data.chatSessions?.length) {
      await db.chatSessions.clear()
      await db.chatSessions.bulkAdd(data.chatSessions)
    }
    if (data.settings) {
      const geminiKey = data.settings.geminiApiKey
      const openrouterKey = data.settings.openrouterApiKey
      const groqKey = data.settings.groqApiKey
      const anthropicKey = data.settings.anthropicApiKey
      await db.settings.put({
        ...data.settings,
        id: 'settings',
        geminiApiKey: geminiKey === '[REDACTED]' ? '' : geminiKey,
        openrouterApiKey: openrouterKey === '[REDACTED]' ? '' : openrouterKey,
        groqApiKey: groqKey === '[REDACTED]' ? '' : groqKey,
        anthropicApiKey: anthropicKey === '[REDACTED]' ? '' : anthropicKey,
      })
    }
  })

  if (data.repoMeta?.length || data.repoFiles?.length) {
    await db.transaction('rw', db.repoMeta, db.repoFiles, async () => {
      if (data.repoMeta?.length) {
        await db.repoMeta.clear()
        await db.repoMeta.bulkAdd(data.repoMeta)
      }
      if (data.repoFiles?.length) {
        await db.repoFiles.clear()
        await db.repoFiles.bulkAdd(data.repoFiles)
      }
    })
  }
}

export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.projects, db.chatSessions, db.settings, async () => {
    await db.projects.clear()
    await db.chatSessions.clear()
    await db.settings.clear()
  })
  await db.transaction('rw', db.repoMeta, db.repoFiles, db.repoHandles, db.repoGraph, async () => {
    await db.repoMeta.clear()
    await db.repoFiles.clear()
    await db.repoHandles.clear()
    await db.repoGraph.clear()
  })
  await db.transaction('rw', db.agentSessions, db.agentBackups, async () => {
    await db.agentSessions.clear()
    await db.agentBackups.clear()
  })
  await db.transaction('rw', db.agentRuns, db.agentCheckpoints, db.symbolGraph, async () => {
    await db.agentRuns.clear()
    await db.agentCheckpoints.clear()
    await db.symbolGraph.clear()
  })
  initialized = false
  await initializeDatabase()
}
