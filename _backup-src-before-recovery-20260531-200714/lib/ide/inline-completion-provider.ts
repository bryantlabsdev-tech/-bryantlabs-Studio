import * as monaco from 'monaco-editor'
import { InlineCompletionController } from '@/lib/ide/inline-completion-controller'
import { isInlineCompletionEnabled } from '@/lib/ide/inline-completion-config'
import { useInlineAiStore } from '@/store/useInlineAiStore'
import { useInlineCompletionStore } from '@/store/useInlineCompletionStore'

const PROVIDER_LANGS = [
  'typescript',
  'javascript',
  'typescriptreact',
  'javascriptreact',
  'json',
  'css',
  'scss',
  'html',
  'markdown',
  'python',
  'rust',
  'go',
  'yaml',
  'xml',
  'shell',
  'sql',
  'plaintext',
]

const controllers = new WeakMap<monaco.editor.IStandaloneCodeEditor, InlineCompletionController>()

export interface BindInlineCompletionOptions {
  projectId: string | null
  filePath: string
  readOnly?: boolean
}

let providerRegistered = false

type ActiveBinding = {
  editor: monaco.editor.IStandaloneCodeEditor
  opts: BindInlineCompletionOptions
}

let activeBinding: ActiveBinding | null = null

function getController(ed: monaco.editor.IStandaloneCodeEditor) {
  let c = controllers.get(ed)
  if (!c) {
    c = new InlineCompletionController()
    controllers.set(ed, c)
  }
  return c
}

function ensureGlobalProvider() {
  if (providerRegistered) return
  providerRegistered = true

  const provider: monaco.languages.InlineCompletionsProvider = {
    groupId: 'bryantlabs-inline-completion',
    provideInlineCompletions: (model, position, _context, token) => {
      const binding = activeBinding
      if (!binding || binding.editor.getModel() !== model) return null
      if (binding.opts.readOnly) return null
      if (!isInlineCompletionEnabled() || !useInlineCompletionStore.getState().enabled) {
        return null
      }
      if (useInlineAiStore.getState().isOpen) return null

      return getController(binding.editor).request(model, position, token, {
        projectId: binding.opts.projectId,
        filePath: binding.opts.filePath,
      })
    },
    freeInlineCompletions: () => {},
  }

  monaco.languages.registerInlineCompletionsProvider(PROVIDER_LANGS, provider)
}

/**
 * Binds ghost-text completions to the active editor (one tab at a time).
 */
export function bindInlineCompletionEditor(
  ed: monaco.editor.IStandaloneCodeEditor,
  opts: BindInlineCompletionOptions
): monaco.IDisposable {
  ensureGlobalProvider()
  const controller = getController(ed)

  activeBinding = { editor: ed, opts }

  ed.updateOptions({
    inlineSuggest: {
      enabled: true,
      mode: 'subwordSmart',
      showToolbar: 'never',
      suppressSuggestions: false,
      keepOnBlur: false,
    },
    quickSuggestions: {
      other: true,
      comments: false,
      strings: true,
    },
    tabCompletion: 'on',
  })

  const disposables: monaco.IDisposable[] = [
    ed.onDidChangeModelContent(() => {
      if (useInlineAiStore.getState().isOpen) controller.cancelPending()
    }),
    ed.onDidBlurEditorText(() => {
      controller.cancelPending()
      useInlineCompletionStore.getState().setStatus('idle', opts.filePath)
    }),
    {
      dispose: () => {
        if (activeBinding?.editor === ed) activeBinding = null
        controller.dispose()
        controllers.delete(ed)
      },
    },
  ]

  return {
    dispose: () => {
      for (const d of disposables) d.dispose()
    },
  }
}

/** Cancel in-flight ghost completion (e.g. when selection inline AI opens). */
export function cancelActiveInlineCompletion() {
  const binding = activeBinding
  if (binding) getController(binding.editor).cancelPending()
}
