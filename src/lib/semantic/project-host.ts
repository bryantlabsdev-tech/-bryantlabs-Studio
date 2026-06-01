import type * as Ts from 'typescript'
import { getTypeScript } from '@/lib/agent/ast/parser'
import { db } from '@/db/database'

const SEMANTIC_EXT = /\.(tsx?|jsx?)$/i

function toOffset(sf: Ts.SourceFile, line: number, column: number): number {
  return sf.getPositionOfLineAndCharacter(Math.max(0, line - 1), Math.max(0, column - 1))
}

function fromOffset(sf: Ts.SourceFile, offset: number): { line: number; column: number } {
  const pos = sf.getLineAndCharacterOfPosition(offset)
  return { line: pos.line + 1, column: pos.character + 1 }
}

export class SemanticProjectHost {
  private projectId: string
  private files = new Map<string, string>()
  private versions = new Map<string, string>()
  private service: Ts.LanguageService | null = null
  private globalVersion = 0

  constructor(projectId: string) {
    this.projectId = projectId
  }

  getProjectId() {
    return this.projectId
  }

  async loadFromIndex(extraFiles?: Map<string, string>) {
    const rows = await db.repoFiles.where('projectId').equals(this.projectId).toArray()
    this.files.clear()
    this.versions.clear()
    for (const row of rows) {
      if (!SEMANTIC_EXT.test(row.path)) continue
      this.files.set(row.path.replace(/\\/g, '/'), row.content)
      this.versions.set(row.path, '1')
    }
    if (extraFiles) {
      for (const [p, c] of extraFiles) {
        const norm = p.replace(/\\/g, '/')
        if (SEMANTIC_EXT.test(norm)) {
          this.files.set(norm, c)
          this.versions.set(norm, String(Date.now()))
        }
      }
    }
    this.invalidate()
  }

  syncFile(path: string, content: string) {
    const norm = path.replace(/\\/g, '/')
    if (!SEMANTIC_EXT.test(norm)) return
    this.files.set(norm, content)
    this.versions.set(norm, String(Date.now()))
    this.globalVersion++
    this.service = null
  }

  removeFile(path: string) {
    const norm = path.replace(/\\/g, '/')
    this.files.delete(norm)
    this.versions.delete(norm)
    this.invalidate()
  }

  invalidate() {
    this.globalVersion++
    this.service = null
  }

  getFileNames(): string[] {
    return [...this.files.keys()]
  }

  private tsModule: typeof Ts | null = null

  private async ensureTs(): Promise<typeof Ts> {
    if (!this.tsModule) {
      this.tsModule = (await getTypeScript()) as unknown as typeof Ts
    }
    return this.tsModule
  }

  private async createService(): Promise<Ts.LanguageService> {
    const ts = await this.ensureTs()
    const host: Ts.LanguageServiceHost = {
      getScriptFileNames: () => this.getFileNames(),
      getScriptVersion: (fileName) => this.versions.get(fileName) ?? '0',
      getScriptSnapshot: (fileName) => {
        const text = this.files.get(fileName)
        if (text == null) return undefined
        return ts.ScriptSnapshot.fromString(text)
      },
      getCurrentDirectory: () => '/',
      getCompilationSettings: () => ({
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
        jsx: ts.JsxEmit.ReactJSX,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        allowJs: true,
        esModuleInterop: true,
        skipLibCheck: true,
        noEmit: true,
      }),
      getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
      fileExists: (fileName) => this.files.has(fileName),
      readFile: (fileName) => this.files.get(fileName),
      readDirectory: () => [],
    }
    return ts.createLanguageService(host, ts.createDocumentRegistry())
  }

  async getService(): Promise<Ts.LanguageService> {
    if (!this.service) {
      this.service = await this.createService()
    }
    return this.service
  }

  async getProgram(): Promise<Ts.Program | undefined> {
    const svc = await this.getService()
    return svc.getProgram() ?? undefined
  }

  async offsetAt(file: string, line: number, column: number): Promise<number | null> {
    const program = await this.getProgram()
    const sf = program?.getSourceFile(file)
    if (!sf) return null
    return toOffset(sf, line, column)
  }

  async locationAt(file: string, offset: number) {
    const program = await this.getProgram()
    const sf = program?.getSourceFile(file)
    if (!sf) return null
    const start = fromOffset(sf, offset)
    return {
      file,
      line: start.line,
      column: start.column,
      endLine: start.line,
      endColumn: start.column,
    }
  }
}

const hosts = new Map<string, SemanticProjectHost>()

export function getSemanticHost(projectId: string): SemanticProjectHost {
  let h = hosts.get(projectId)
  if (!h) {
    h = new SemanticProjectHost(projectId)
    hosts.set(projectId, h)
  }
  return h
}

export async function ensureSemanticHost(
  projectId: string,
  editorOverlay?: Map<string, string>
): Promise<SemanticProjectHost> {
  const host = getSemanticHost(projectId)
  if (host.getFileNames().length === 0) {
    await host.loadFromIndex(editorOverlay)
  } else if (editorOverlay?.size) {
    for (const [p, c] of editorOverlay) host.syncFile(p, c)
  }
  return host
}

export function syncEditorTabsToHost(projectId: string, tabs: { path: string; content: string }[]) {
  const host = hosts.get(projectId)
  if (!host) return
  for (const tab of tabs) {
    host.syncFile(tab.path, tab.content)
  }
}
