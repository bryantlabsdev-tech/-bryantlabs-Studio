export type SymbolKind =
  | 'function'
  | 'method'
  | 'class'
  | 'interface'
  | 'type'
  | 'enum'
  | 'variable'
  | 'const'
  | 'property'
  | 'parameter'
  | 'component'
  | 'hook'
  | 'export'
  | 'import'
  | 'namespace'
  | 'unknown'

export interface SymbolLocation {
  file: string
  line: number
  column: number
  endLine: number
  endColumn: number
}

export interface SymbolEntry {
  id: string
  name: string
  kind: SymbolKind
  file: string
  location: SymbolLocation
  containerName?: string
  signature?: string
  typeText?: string
  documentation?: string
  exportKind?: 'default' | 'named'
  referenceCount?: number
}

export interface SymbolReference {
  file: string
  line: number
  column: number
  endLine: number
  endColumn: number
  preview: string
  isDefinition: boolean
}

export interface SymbolGraphEdge {
  from: string
  to: string
  kind: 'import' | 'references' | 'extends' | 'implements'
}

export interface SymbolGraphSnapshot {
  projectId: string
  builtAt: number
  symbols: SymbolEntry[]
  edges: SymbolGraphEdge[]
  fileIndex: Record<string, string[]>
}

export interface HoverInfo {
  name: string
  kind: SymbolKind
  typeText?: string
  documentation?: string
  file: string
  line: number
  signature?: string
  referenceCount?: number
}

export interface RenameEdit {
  file: string
  line: number
  column: number
  endLine: number
  endColumn: number
  newText: string
}

export interface RenamePreview {
  symbolName: string
  newName: string
  edits: RenameEdit[]
  filesAffected: number
}
