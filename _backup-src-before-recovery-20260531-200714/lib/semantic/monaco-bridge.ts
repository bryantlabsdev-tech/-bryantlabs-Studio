import * as monaco from 'monaco-editor'
import type { editor } from 'monaco-editor'
import { useEditorStore } from '@/store/useEditorStore'
import type { IDisposable } from 'monaco-editor'
import {
  getDefinitionAt,
  findReferencesAt,
  getHoverAt,
} from '@/lib/semantic/language-service'
import { useSymbolStore } from '@/store/useSymbolStore'
import { useDesktopStore } from '@/store/useDesktopStore'
import { syncEditorTabsToHost } from '@/lib/semantic/project-host'

const LANGS = ['typescript', 'javascript', 'typescriptreact', 'javascriptreact']

function uriForPath(projectId: string, path: string) {
  return monaco.Uri.parse(`semantic://${projectId}/${path.replace(/\\/g, '/')}`)
}

function pathFromModel(projectId: string, model: editor.ITextModel): string | null {
  const uri = model.uri.toString()
  const prefix = `semantic://${projectId}/`
  if (!uri.startsWith(prefix)) {
    const path = model.uri.path.replace(/^\//, '')
    return path || null
  }
  return uri.slice(prefix.length)
}

let registeredProject: string | null = null
const disposables: IDisposable[] = []

export function registerSemanticProviders(projectId: string | null) {
  if (!projectId) return
  if (registeredProject === projectId) return
  disposeSemanticProviders()

  registeredProject = projectId

  for (const lang of LANGS) {
    disposables.push(
      monaco.languages.registerDefinitionProvider(lang, {
        provideDefinition: async (model, position) => {
          const path = pathFromModel(projectId, model)
          if (!path) return null
          syncEditorTabsToHost(projectId, getEditorTabs())
          const def = await getDefinitionAt(
            projectId,
            path,
            position.lineNumber,
            position.column
          )
          if (!def) return null
          return [
            {
              uri: uriForPath(projectId, def.file),
              range: new monaco.Range(
                def.line,
                def.column,
                def.endLine,
                def.endColumn
              ),
            },
          ]
        },
      })
    )

    disposables.push(
      monaco.languages.registerReferenceProvider(lang, {
        provideReferences: async (model, position, _ctx, includeDeclaration) => {
          const path = pathFromModel(projectId, model)
          if (!path) return null
          syncEditorTabsToHost(projectId, getEditorTabs())
          const refs = await findReferencesAt(
            projectId,
            path,
            position.lineNumber,
            position.column
          )
          return refs
            .filter((r) => includeDeclaration || !r.isDefinition)
            .map((r) => ({
              uri: uriForPath(projectId, r.file),
              range: new monaco.Range(r.line, r.column, r.endLine, r.endColumn),
            }))
        },
      })
    )

    disposables.push(
      monaco.languages.registerHoverProvider(lang, {
        provideHover: async (model, position) => {
          const path = pathFromModel(projectId, model)
          if (!path) return null
          syncEditorTabsToHost(projectId, getEditorTabs())
          const info = await getHoverAt(
            projectId,
            path,
            position.lineNumber,
            position.column
          )
          if (!info) return null

          const contents: { value: string }[] = []
          contents.push({ value: `**${info.name}** \`${info.kind}\`` })
          if (info.typeText) contents.push({ value: `\`\`\`ts\n${info.typeText}\n\`\`\`` })
          if (info.documentation) contents.push({ value: info.documentation })
          if (info.referenceCount != null) {
            contents.push({ value: `${info.referenceCount} reference(s)` })
          }
          contents.push({ value: `\`${path}:${info.line}\`` })

          return { range: monaco.Range.fromPositions(position), contents }
        },
      })
    )
  }
}

function getEditorTabs() {
  return useEditorStore.getState().tabs
}

export function registerSemanticEditorActions(
  ed: editor.IStandaloneCodeEditor,
  projectId: string | null,
  filePath: string
) {
  if (!projectId) return

  ed.addAction({
    id: 'semantic-go-to-definition',
    label: 'Go to Definition',
    keybindings: [monaco.KeyCode.F12],
    run: async () => {
      const pos = ed.getPosition()
      if (!pos) return
      await useSymbolStore.getState().goToDefinition(
        projectId,
        filePath,
        pos.lineNumber,
        pos.column
      )
      useDesktopStore.getState().setCenterTab('editor')
    },
  })

  ed.addAction({
    id: 'semantic-find-references',
    label: 'Find All References',
    keybindings: [monaco.KeyMod.Shift | monaco.KeyCode.F12],
    contextMenuGroupId: 'navigation',
    contextMenuOrder: 1,
    run: async () => {
      const pos = ed.getPosition()
      if (!pos) return
      await useSymbolStore.getState().findReferences(
        projectId,
        filePath,
        pos.lineNumber,
        pos.column
      )
      useDesktopStore.getState().openRightPanel('references')
    },
  })

  ed.addAction({
    id: 'semantic-go-to-symbol',
    label: 'Go to Symbol in File…',
    keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyO],
    run: () => {
      useDesktopStore.getState().openRightPanel('symbols')
    },
  })

  ed.addAction({
    id: 'semantic-rename-symbol',
    label: 'Rename Symbol',
    keybindings: [monaco.KeyCode.F2],
    contextMenuGroupId: 'navigation',
    contextMenuOrder: 2,
    run: () => {
      const pos = ed.getPosition()
      if (!pos) return
      useSymbolStore.getState().setRenameOpen(true)
      useDesktopStore.getState().openRightPanel('symbols')
    },
  })

  ed.onMouseDown((e) => {
    if (!e.target.position) return
    const evt = e.event
    const isGoTo = evt.metaKey || evt.ctrlKey
    if (!isGoTo || evt.detail !== 1) return
    void useSymbolStore
      .getState()
      .goToDefinition(
        projectId,
        filePath,
        e.target.position!.lineNumber,
        e.target.position!.column
      )
  })
}

export function disposeSemanticProviders() {
  for (const d of disposables) d.dispose()
  disposables.length = 0
  registeredProject = null
}

export function updateModelUri(projectId: string, path: string): monaco.Uri {
  return uriForPath(projectId, path)
}
