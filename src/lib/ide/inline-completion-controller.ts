import type { editor } from 'monaco-editor'
import type * as monaco from 'monaco-editor'
import { fetchInlineCompletion } from '@/lib/agent/inline-completion'
import {
  getInlineCompletionDebounceMs,
  shouldRequestInlineCompletion,
} from '@/lib/ide/inline-completion-config'
import { getPrefixSuffixAtPosition } from '@/lib/ide/inline-completion-context'
import { useAppStore } from '@/store/useAppStore'
import { useInlineCompletionStore } from '@/store/useInlineCompletionStore'

export class InlineCompletionController {
  private debounceId: ReturnType<typeof setTimeout> | null = null
  private abort: AbortController | null = null
  private seq = 0

  cancelPending() {
    if (this.debounceId) {
      clearTimeout(this.debounceId)
      this.debounceId = null
    }
    this.abort?.abort()
    this.abort = null
    this.seq++
  }

  dispose() {
    this.cancelPending()
    useInlineCompletionStore.getState().reset()
  }

  request(
    model: editor.ITextModel,
    position: monaco.Position,
    token: monaco.CancellationToken,
    ctx: {
      projectId: string | null
      filePath: string
    }
  ): Promise<monaco.languages.InlineCompletions | null> {
    this.cancelPending()
    const seq = ++this.seq

    const { linePrefix } = getPrefixSuffixAtPosition(model, position)
    if (!shouldRequestInlineCompletion(linePrefix)) {
      useInlineCompletionStore.getState().setStatus('idle', ctx.filePath)
      return Promise.resolve(null)
    }

    const delay = getInlineCompletionDebounceMs(linePrefix)

    return new Promise((resolve) => {
      const finish = (value: monaco.languages.InlineCompletions | null) => {
        if (seq === this.seq) resolve(value)
      }

      const onCancel = () => {
        this.cancelPending()
        useInlineCompletionStore.getState().setStatus('idle', ctx.filePath)
        finish(null)
      }

      if (token.isCancellationRequested) {
        onCancel()
        return
      }

      token.onCancellationRequested(onCancel)

      this.debounceId = setTimeout(() => {
        this.debounceId = null
        if (token.isCancellationRequested || seq !== this.seq) {
          finish(null)
          return
        }

        this.abort = new AbortController()
        const signal = this.abort.signal
        token.onCancellationRequested(() => this.abort?.abort())

        useInlineCompletionStore.getState().setStatus('loading', ctx.filePath)

        void (async () => {
          try {
            const { prefix, suffix, linePrefix: lp } = getPrefixSuffixAtPosition(
              model,
              position
            )
            const settings = useAppStore.getState().settings
            const result = await fetchInlineCompletion(
              settings,
              {
                projectId: ctx.projectId,
                filePath: ctx.filePath,
                fileContent: model.getValue(),
                position: {
                  lineNumber: position.lineNumber,
                  column: position.column,
                },
                prefix,
                suffix,
                linePrefix: lp,
              },
              signal
            )

            if (token.isCancellationRequested || seq !== this.seq) {
              finish(null)
              return
            }

            if (!result?.insertText) {
              useInlineCompletionStore.getState().setStatus('idle', ctx.filePath)
              finish(null)
              return
            }

            useInlineCompletionStore.getState().setLastModel(result.model)
            useInlineCompletionStore.getState().setStatus('ready', ctx.filePath)

            finish({
              items: [
                {
                  insertText: result.insertText,
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: position.column,
                    endLineNumber: position.lineNumber,
                    endColumn: position.column,
                  },
                },
              ],
              enableForwardStability: true,
            })
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
              finish(null)
              return
            }
            useInlineCompletionStore.getState().setStatus('error', ctx.filePath)
            finish(null)
          }
        })()
      }, delay)
    })
  }
}
