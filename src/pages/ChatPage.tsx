import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageSquare, Plus, Trash2, AlertCircle, Send } from 'lucide-react'
import { useAppStore, getActiveProject, getActiveChat } from '@/store/useAppStore'
import { ModeSelector } from '@/components/chat/ModeSelector'
import { ChatMessageBubble } from '@/components/chat/ChatMessage'
import { Button } from '@/components/ui/Button'
import { TextArea } from '@/components/ui/TextArea'
import { EmptyState } from '@/components/ui/EmptyState'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { getModeConfig } from '@/lib/modes'
import { buildAssistantSystemPrompt } from '@/lib/assistant-context'
import { streamChatCompletion, AIError } from '@/lib/ai'
import { compressChatMessages } from '@/lib/performance/chat-compress'
import { getResponseModeConfig } from '@/lib/performance/tier'
import type { SmartResponseMode } from '@/lib/performance/tier'
import { usePerformanceStore } from '@/store/usePerformanceStore'
import { PerformanceTierToggle } from '@/components/performance/PerformanceTierToggle'
import { SmartResponseModeBar } from '@/components/performance/SmartResponseModeBar'
import { ContextFilesPreview } from '@/components/performance/ContextFilesPreview'
import { RepoStatusBar } from '@/components/repo/RepoStatusBar'
import { OllamaStatusBadge } from '@/components/ollama/OllamaStatusBadge'
import { useOllama } from '@/hooks/useOllama'
import {
  resolveModelForMode,
  OLLAMA_OFFLINE_MESSAGE,
  ASK_REPO_TEMPERATURE,
} from '@/lib/ollama'
import { RepoTraceTools } from '@/components/repo/RepoTraceTools'
import type { AssistantMode, ChatMessage } from '@/types'
import type { RepoTraceMode } from '@/types/repo'
import { generateId, formatDate } from '@/lib/utils'

export function ChatPage() {
  const state = useAppStore()
  const project = getActiveProject(state)
  const chat = getActiveChat(state)
  const {
    settings,
    activeProjectId,
    createChatSession,
    updateChatSession,
    deleteChatSession,
    setActiveChat,
    chatSessions,
    addMemoryNote,
  } = state

  const [mode, setMode] = useState<AssistantMode>('general')
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [streamingContent, setStreamingContent] = useState('')
  const [saveNotice, setSaveNotice] = useState<string | null>(null)
  const [repoSearching, setRepoSearching] = useState(false)
  const [repoTraceMode, setRepoTraceMode] = useState<RepoTraceMode>('auto')
  const repoMeta = useAppStore((s) =>
    activeProjectId ? s.repoMetaByProject[activeProjectId] : undefined
  )
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const { status: ollamaStatus, models, isConnected } = useOllama()
  const tier = usePerformanceStore((s) => s.tier)
  const thinkingLabel = usePerformanceStore((s) => s.thinkingLabel)
  const prepareContext = usePerformanceStore((s) => s.prepareContext)
  const startRequest = usePerformanceStore((s) => s.startRequest)
  const endRequest = usePerformanceStore((s) => s.endRequest)
  const activeModel = resolveModelForMode(settings, mode, models)

  function handleSmartModePick(smart: SmartResponseMode) {
    const cfg = getResponseModeConfig(smart)
    setMode(cfg.assistantMode)
    if (cfg.tier) usePerformanceStore.getState().setTier(cfg.tier)
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chat?.messages, streamingContent])

  const ensureChat = useCallback(async () => {
    if (chat) return chat.id
    return createChatSession(activeProjectId)
  }, [chat, activeProjectId, createChatSession])

  async function handleSend() {
    const text = input.trim()
    if (!text || loading) return

    setError(null)
    setInput('')
    setLoading(true)
    setStreamingContent('')

    const chatId = await ensureChat()
    const currentChat =
      useAppStore.getState().chatSessions.find((c) => c.id === chatId) ?? chat
    if (!currentChat) {
      setLoading(false)
      return
    }

    const userMsg: ChatMessage = {
      id: generateId(),
      role: 'user',
      content: text,
      mode,
      projectId: activeProjectId,
      createdAt: Date.now(),
    }

    const messagesAfterUser = [...currentChat.messages, userMsg]
    const title =
      currentChat.title === 'New chat'
        ? text.slice(0, 48) + (text.length > 48 ? '…' : '')
        : currentChat.title

    await updateChatSession({
      ...currentChat,
      title,
      messages: messagesAfterUser,
    })

    if (project) {
      await prepareContext(project.id, text)
    }

    setRepoSearching(true)
    let systemContent: string
    try {
      const rankedPaths = usePerformanceStore.getState().rankedFiles.map((f) => f.path)
      startRequest('Chat', rankedPaths, activeModel)
      systemContent = await buildAssistantSystemPrompt({
        project,
        userQuery: text,
        mode,
        repoTraceMode: repoMeta?.fileCount ? repoTraceMode : undefined,
        skipRanker: true,
      })
    } finally {
      setRepoSearching(false)
    }

    const apiMessages = [
      { role: 'system' as const, content: systemContent },
      ...compressChatMessages(messagesAfterUser),
    ]
    const promptChars =
      systemContent.length +
      apiMessages.reduce((n, m) => n + m.content.length, 0)

    abortRef.current = new AbortController()

    try {
      const assistantContent = await streamChatCompletion(
        settings,
        apiMessages,
        (full) => setStreamingContent(full),
        { signal: abortRef.current.signal, mode }
      )

      const assistantMsg: ChatMessage = {
        id: generateId(),
        role: 'assistant',
        content: assistantContent,
        mode,
        projectId: activeProjectId,
        createdAt: Date.now(),
      }

      const updated = useAppStore.getState().chatSessions.find((c) => c.id === chatId)!
      await updateChatSession({
        ...updated,
        messages: [...updated.messages, assistantMsg],
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      const msg =
        err instanceof AIError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Something went wrong'
      setError(msg)
    } finally {
      endRequest(promptChars)
      setLoading(false)
      setStreamingContent('')
      abortRef.current = null
    }
  }

  function handleStop() {
    abortRef.current?.abort()
    setLoading(false)
    setStreamingContent('')
  }

  async function handleSaveToMemory(content: string) {
    if (!activeProjectId) {
      setSaveNotice('Select a project first')
      return
    }
    const ok = await addMemoryNote(activeProjectId, content.slice(0, 2000))
    setSaveNotice(ok ? 'Saved to project memory' : 'Already saved or empty')
    setTimeout(() => setSaveNotice(null), 2500)
  }

  const messages = chat?.messages ?? []

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-bl-border px-4 py-3 shrink-0">
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold truncate">AI Assistant</h1>
          <p className="text-xs text-bl-muted truncate">
            {project?.name ?? 'No project'} · {getModeConfig(mode).label}
            {isConnected && ` · ${activeModel}`}
          </p>
        </div>
        <RepoStatusBar projectId={activeProjectId} />
        <OllamaStatusBadge status={ollamaStatus} compact />
        <PerformanceTierToggle compact />
        <div className="flex gap-2 shrink-0">
          <Button variant="secondary" size="sm" onClick={() => createChatSession(activeProjectId)}>
            <Plus className="h-4 w-4" />
            New
          </Button>
        </div>
      </div>

      <div className="border-b border-bl-border px-4 py-2 shrink-0 space-y-2">
        <SmartResponseModeBar onModePick={handleSmartModePick} />
        <ModeSelector value={mode} onChange={setMode} />
        {mode === 'ask-repo' && (
          <p className="text-xs text-bl-warning/90 border border-bl-warning/20 rounded-lg px-2 py-1.5 bg-bl-warning/5">
            Strict grounding — evidence only · temp capped at {ASK_REPO_TEMPERATURE}
          </p>
        )}
        {repoMeta?.fileCount && repoMeta.fileCount > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-[10px] uppercase tracking-wide text-bl-muted font-semibold">
              Repo trace
            </p>
            <RepoTraceTools
              value={repoTraceMode === 'auto' ? 'related' : repoTraceMode}
              onChange={(m) => setRepoTraceMode(m)}
              compact
            />
          </div>
        )}
      </div>

      {!isConnected && ollamaStatus !== 'checking' && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-bl-danger/30 bg-bl-danger/10 px-3 py-2 text-sm text-bl-danger shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {OLLAMA_OFFLINE_MESSAGE}
        </div>
      )}

      {error && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-bl-danger/30 bg-bl-danger/10 px-3 py-2 text-sm text-bl-danger shrink-0">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {saveNotice && (
        <p className="mx-4 mt-2 text-xs text-bl-success shrink-0">{saveNotice}</p>
      )}

      <div className="flex flex-1 min-h-0">
        <div className="hidden lg:flex w-52 shrink-0 flex-col border-r border-bl-border overflow-y-auto">
          <p className="px-3 py-2 text-[10px] font-semibold uppercase text-bl-muted">History</p>
          {chatSessions.length === 0 ? (
            <p className="px-3 text-xs text-bl-muted">No chats yet</p>
          ) : (
            chatSessions.map((s) => (
              <div
                key={s.id}
                className={`group flex items-center gap-1 px-2 py-1 ${
                  chat?.id === s.id ? 'bg-bl-surface-2' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveChat(s.id)}
                  className="flex-1 min-w-0 text-left px-2 py-2 rounded-lg text-xs truncate hover:bg-bl-surface-2"
                >
                  <span className="block truncate font-medium">{s.title}</span>
                  <span className="text-bl-muted">{formatDate(s.updatedAt)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteChatSession(s.id)}
                  className="opacity-0 group-hover:opacity-100 p-1 text-bl-muted hover:text-bl-danger rounded"
                  aria-label="Delete chat"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="flex flex-1 flex-col min-w-0">
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
            {messages.length === 0 && !loading && (
              <EmptyState
                icon={MessageSquare}
                title="Start a conversation"
                description="Ask coding questions, paste errors, or use Ask about Repo for strict evidence-only answers from your indexed codebase."
              />
            )}
            {messages.map((m) => (
              <ChatMessageBubble
                key={m.id}
                message={m}
                onSaveToMemory={m.role === 'assistant' ? handleSaveToMemory : undefined}
              />
            ))}
            {loading && streamingContent && (
              <ChatMessageBubble
                message={{
                  id: 'streaming',
                  role: 'assistant',
                  content: streamingContent,
                  mode,
                  projectId: activeProjectId,
                  createdAt: Date.now(),
                }}
              />
            )}
            {loading && !streamingContent && (
              <div className="flex items-center gap-2 text-sm text-bl-muted">
                <LoadingSpinner />
                {repoSearching
                  ? 'Analyzing codebase…'
                  : thinkingLabel || `Thinking (${tier})…`}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-bl-border p-4 shrink-0 bg-bl-surface space-y-2">
            <ContextFilesPreview />
            {thinkingLabel && (
              <p className="text-[10px] text-bl-muted">{thinkingLabel}</p>
            )}
            <div className="flex gap-2">
              <TextArea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask anything… paste code, errors, or describe a screenshot"
                rows={3}
                className="flex-1 min-h-[72px] max-h-40"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
              />
              <div className="flex flex-col gap-2 shrink-0">
                {loading ? (
                  <Button variant="secondary" onClick={handleStop}>
                    Stop
                  </Button>
                ) : (
                  <Button onClick={handleSend} disabled={!input.trim()}>
                    <Send className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
