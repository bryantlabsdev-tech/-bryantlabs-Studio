import type * as Ts from 'typescript'
import type {
  HoverInfo,
  RenameEdit,
  RenamePreview,
  SymbolKind,
  SymbolLocation,
  SymbolReference,
} from '@/types/symbol-graph'
import { ensureSemanticHost } from '@/lib/semantic/project-host'

function tsSymbolKindToKind(k: Ts.ScriptElementKind): SymbolKind {
  const map: Record<string, SymbolKind> = {
    function: 'function',
    'local function': 'function',
    'arrow function': 'function',
    method: 'method',
    'local method': 'method',
    class: 'class',
    interface: 'interface',
    type: 'type',
    enum: 'enum',
    'enum member': 'enum',
    variable: 'variable',
    'local var': 'variable',
    'const': 'const',
    'let': 'variable',
    property: 'property',
    parameter: 'parameter',
    'external module': 'namespace',
    'export keyword': 'export',
    'member function': 'method',
    'member variable': 'property',
    'member get accessor': 'property',
    'member set accessor': 'property',
  }
  return map[k] ?? 'unknown'
}

function navKindToSymbolKind(text: string, name: string): SymbolKind {
  if (/^use[A-Z]/.test(name)) return 'hook'
  if (/^[A-Z]/.test(name) && text.includes('class')) return 'component'
  return tsSymbolKindToKind(text as Ts.ScriptElementKind)
}

function linePreview(content: string, line: number): string {
  const lines = content.split('\n')
  return (lines[line - 1] ?? '').trim().slice(0, 120)
}

export async function getDefinitionAt(
  projectId: string,
  file: string,
  line: number,
  column: number
): Promise<SymbolLocation | null> {
  const host = await ensureSemanticHost(projectId)
  const service = await host.getService()
  const offset = await host.offsetAt(file, line, column)
  if (offset == null) return null

  const defs = service.getDefinitionAtPosition(file, offset)
  if (!defs?.length) return null

  const d = defs[0]
  const program = await host.getProgram()
  const sf = program?.getSourceFile(d.fileName)
  if (!sf) return null

  const start = sf.getLineAndCharacterOfPosition(d.textSpan.start)
  const end = sf.getLineAndCharacterOfPosition(d.textSpan.start + d.textSpan.length)

  return {
    file: d.fileName,
    line: start.line + 1,
    column: start.character + 1,
    endLine: end.line + 1,
    endColumn: end.character + 1,
  }
}

export async function findReferencesAt(
  projectId: string,
  file: string,
  line: number,
  column: number
): Promise<SymbolReference[]> {
  const host = await ensureSemanticHost(projectId)
  const service = await host.getService()
  const offset = await host.offsetAt(file, line, column)
  if (offset == null) return []

  const refs = service.getReferencesAtPosition(file, offset)
  if (!refs?.length) return []

  const defSet = new Set(
    (service.getDefinitionAtPosition(file, offset) ?? []).map(
      (d) => `${d.fileName}:${d.textSpan.start}`
    )
  )

  const out: SymbolReference[] = []
  for (const ref of refs) {
    const sf = (await host.getProgram())?.getSourceFile(ref.fileName)
    if (!sf) continue
    const start = sf.getLineAndCharacterOfPosition(ref.textSpan.start)
    const end = sf.getLineAndCharacterOfPosition(ref.textSpan.start + ref.textSpan.length)
    const key = `${ref.fileName}:${ref.textSpan.start}`
    out.push({
      file: ref.fileName,
      line: start.line + 1,
      column: start.character + 1,
      endLine: end.line + 1,
      endColumn: end.character + 1,
      preview: linePreview(sf.text, start.line + 1),
      isDefinition: defSet.has(key),
    })
  }
  return out
}

export async function getHoverAt(
  projectId: string,
  file: string,
  line: number,
  column: number
): Promise<HoverInfo | null> {
  const host = await ensureSemanticHost(projectId)
  const service = await host.getService()
  const offset = await host.offsetAt(file, line, column)
  if (offset == null) return null

  const quick = service.getQuickInfoAtPosition(file, offset)
  if (!quick) return null

  const display = tsDisplayPartsToString(quick.displayParts)
  const docs = quick.documentation ? tsDisplayPartsToString(quick.documentation) : undefined
  const name = display.split(/[(:<]/)[0]?.trim() || 'symbol'

  const refs = service.getReferencesAtPosition(file, offset)

  return {
    name,
    kind: navKindToSymbolKind(quick.kind, name),
    typeText: display,
    documentation: docs,
    file,
    line,
    signature: display,
    referenceCount: refs?.length,
  }
}

function tsDisplayPartsToString(parts: Ts.SymbolDisplayPart[] | undefined): string {
  if (!parts?.length) return ''
  return parts.map((p) => p.text).join('')
}

export async function getRenamePreview(
  projectId: string,
  file: string,
  line: number,
  column: number,
  newName: string
): Promise<RenamePreview | null> {
  const host = await ensureSemanticHost(projectId)
  const service = await host.getService()
  const offset = await host.offsetAt(file, line, column)
  if (offset == null || !newName.trim()) return null

  const info = service.getRenameInfo(file, offset, { providePrefixAndSuffixTextForRename: false })
  if (!info.canRename) return null

  const locations = service.findRenameLocations(file, offset, false, false)
  if (!locations?.length) return null

  const program = await host.getProgram()
  const edits: RenameEdit[] = []

  for (const loc of locations) {
    const sf = program?.getSourceFile(loc.fileName)
    if (!sf) continue
    const start = sf.getLineAndCharacterOfPosition(loc.textSpan.start)
    const end = sf.getLineAndCharacterOfPosition(loc.textSpan.start + loc.textSpan.length)
    edits.push({
      file: loc.fileName,
      line: start.line + 1,
      column: start.character + 1,
      endLine: end.line + 1,
      endColumn: end.character + 1,
      newText: newName,
    })
  }

  return {
    symbolName: info.displayName ?? newName,
    newName,
    edits,
    filesAffected: new Set(edits.map((e) => e.file)).size,
  }
}

export async function resolveSymbolAt(
  projectId: string,
  file: string,
  line: number,
  column: number
): Promise<{ name: string; kind: SymbolKind; definition: SymbolLocation | null } | null> {
  const hover = await getHoverAt(projectId, file, line, column)
  if (!hover) return null
  const def = await getDefinitionAt(projectId, file, line, column)
  return { name: hover.name, kind: hover.kind, definition: def }
}

export async function getDocumentSymbols(
  projectId: string,
  file: string
): Promise<{ name: string; kind: SymbolKind; line: number; column: number }[]> {
  const host = await ensureSemanticHost(projectId)
  const service = await host.getService()
  const items = service.getNavigationBarItems(file)
  if (!items) return []

  const program = await host.getProgram()
  const sf = program?.getSourceFile(file)

  async function flatten(
    nav: Ts.NavigationBarItem[],
    depth = 0
  ): Promise<{ name: string; kind: SymbolKind; line: number; column: number }[]> {
    const out: { name: string; kind: SymbolKind; line: number; column: number }[] = []
    for (const item of nav) {
      const spans = item.spans[0]
      if (spans && sf) {
        const pos = sf.getLineAndCharacterOfPosition(spans.start)
        out.push({
          name: item.text,
          kind: navKindToSymbolKind(item.kind, item.text),
          line: pos.line + 1,
          column: pos.character + 1,
        })
      }
      if (item.childItems && depth < 4) {
        out.push(...(await flatten(item.childItems, depth + 1)))
      }
    }
    return out
  }

  return flatten(items)
}
