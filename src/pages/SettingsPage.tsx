import { useEffect, useRef, useState } from 'react'
import { Settings, Download, Upload, Trash2, Cpu, Cloud } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { exportAllData, importAllData, clearAllData } from '@/db/database'
import { ModelSelector } from '@/components/ollama/ModelSelector'
import { useOllama } from '@/hooks/useOllama'
import { useAiProviderStatus } from '@/hooks/useAiProviderStatus'
import { ProviderStatusInline } from '@/components/ai/ProviderStatusIndicator'
import {
  DEFAULT_CODING_MODEL,
  DEFAULT_GENERAL_MODEL,
  RECOMMENDED_MODELS,
} from '@/lib/ollama'
import { SystemToolsCard } from '@/components/settings/SystemToolsCard'
import { syncSystemToolsFromSettings } from '@/lib/system-tools'
import { resetBlaiState } from '@/lib/reset-blai-state'
import { activateProject } from '@/lib/active-project'
import { LOCAL_AGENT_TOOLS, LOCAL_FIRST_TAGLINE, ollamaUrlWarning } from '@/lib/local-runtime'
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TEMPERATURE,
  hasGeminiApiKey,
  maskGeminiApiKey,
} from '@/lib/ai/settings'
import {
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_TEMPERATURE,
  hasOpenRouterApiKey,
  maskOpenRouterApiKey,
  OPENROUTER_FREE_MODELS,
  resolveOpenRouterModelList,
} from '@/lib/ai/openrouter-settings'
import { OPENROUTER_MODEL_ID_NOTE } from '@/lib/ai/openrouter-errors'
import {
  testOpenRouterConnection,
  type OpenRouterConnectionTestResult,
} from '@/lib/ai/openrouter-connection-test'
import {
  DEFAULT_GROQ_MODEL,
  DEFAULT_GROQ_TEMPERATURE,
  hasGroqApiKey,
  maskGroqApiKey,
  resolveGroqModelList,
} from '@/lib/ai/groq-settings'
import { testGroqConnection, type GroqConnectionTestResult } from '@/lib/ai/groq-connection-test'
import {
  DEFAULT_ANTHROPIC_MODEL,
  DEFAULT_ANTHROPIC_TEMPERATURE,
  hasAnthropicApiKey,
  maskAnthropicApiKey,
  normalizeAnthropicModelId,
  resolveAnthropicModelDisplayList,
  supportsAnthropicTemperature,
} from '@/lib/ai/anthropic-settings'
import {
  testAnthropicConnection,
  type AnthropicConnectionTestResult,
} from '@/lib/ai/anthropic-connection-test'
import {
  geminiConnectionInlineLabel,
  geminiConnectionTestToStatusSnapshot,
  testGeminiConnection,
  type GeminiConnectionTestResult,
} from '@/lib/ai/gemini-connection-test'
import { useProviderConnectionTestStore } from '@/store/useProviderConnectionTestStore'
import type { AIProviderPreference } from '@/types'

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings)
  const setSettings = useAppStore((s) => s.setSettings)
  const hydrate = useAppStore((s) => s.hydrate)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const { models } = useOllama()
  const providerStatus = useAiProviderStatus(15000)

  const [model, setModel] = useState(settings.model)
  const [codingModel, setCodingModel] = useState(settings.codingModel)
  const [generalModel, setGeneralModel] = useState(settings.generalModel)
  const [temperature, setTemperature] = useState(String(settings.temperature))
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState(settings.ollamaBaseUrl)
  const [offlineMode, setOfflineMode] = useState(settings.offlineMode ?? false)
  const [useEmergencyTemplateFallback, setUseEmergencyTemplateFallback] = useState(
    settings.useEmergencyTemplateFallback ?? false
  )
  const [forceLocalGeneration, setForceLocalGeneration] = useState(
    settings.forceLocalGeneration ?? false
  )
  const [aiProvider, setAiProvider] = useState<AIProviderPreference>(
    settings.aiProvider ?? 'ollama'
  )
  const [geminiApiKey, setGeminiApiKey] = useState(settings.geminiApiKey ?? '')
  const [showGeminiKey, setShowGeminiKey] = useState(false)
  const [geminiModel, setGeminiModel] = useState(
    settings.geminiModel ?? DEFAULT_GEMINI_MODEL
  )
  const [geminiTemperature, setGeminiTemperature] = useState(
    String(settings.geminiTemperature ?? DEFAULT_GEMINI_TEMPERATURE)
  )
  const [geminiTestRunning, setGeminiTestRunning] = useState(false)
  const [geminiTestResult, setGeminiTestResult] =
    useState<GeminiConnectionTestResult | null>(null)
  const [cloudBoostDisabled, setCloudBoostDisabled] = useState(
    settings.cloudBoostDisabled ?? false
  )
  const [cloudTokenSaverDisabled, setCloudTokenSaverDisabled] = useState(
    settings.cloudTokenSaverDisabled ?? false
  )
  const [openrouterApiKey, setOpenrouterApiKey] = useState(settings.openrouterApiKey ?? '')
  const [showOpenrouterKey, setShowOpenrouterKey] = useState(false)
  const [openrouterModel, setOpenrouterModel] = useState(
    settings.openrouterModel ?? DEFAULT_OPENROUTER_MODEL
  )
  const [openrouterTemperature, setOpenrouterTemperature] = useState(
    String(settings.openrouterTemperature ?? DEFAULT_OPENROUTER_TEMPERATURE)
  )
  const [openrouterFreeModelsOnly, setOpenrouterFreeModelsOnly] = useState(
    settings.openrouterFreeModelsOnly ?? true
  )
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [openrouterTestRunning, setOpenrouterTestRunning] = useState(false)
  const [openrouterTestResult, setOpenrouterTestResult] =
    useState<OpenRouterConnectionTestResult | null>(null)
  const [groqApiKey, setGroqApiKey] = useState(settings.groqApiKey ?? '')
  const [showGroqKey, setShowGroqKey] = useState(false)
  const [groqModel, setGroqModel] = useState(settings.groqModel ?? DEFAULT_GROQ_MODEL)
  const [groqTemperature, setGroqTemperature] = useState(
    String(settings.groqTemperature ?? DEFAULT_GROQ_TEMPERATURE)
  )
  const [groqTestRunning, setGroqTestRunning] = useState(false)
  const [groqTestResult, setGroqTestResult] = useState<GroqConnectionTestResult | null>(null)
  const [anthropicApiKey, setAnthropicApiKey] = useState(settings.anthropicApiKey ?? '')
  const [showAnthropicKey, setShowAnthropicKey] = useState(false)
  const [anthropicModel, setAnthropicModel] = useState(
    settings.anthropicModel ?? DEFAULT_ANTHROPIC_MODEL
  )
  const [anthropicCustomModelId, setAnthropicCustomModelId] = useState(
    settings.anthropicCustomModelId ?? ''
  )
  const [anthropicTemperature, setAnthropicTemperature] = useState(
    String(settings.anthropicTemperature ?? DEFAULT_ANTHROPIC_TEMPERATURE)
  )
  const [anthropicAutoFallbackModel, setAnthropicAutoFallbackModel] = useState(
    settings.anthropicAutoFallbackModel ?? true
  )
  const [anthropicTestRunning, setAnthropicTestRunning] = useState(false)
  const [anthropicTestResult, setAnthropicTestResult] =
    useState<AnthropicConnectionTestResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const effectiveOpenRouterKey =
    openrouterApiKey.trim() || settings.openrouterApiKey?.trim() || ''

  const effectiveGroqKey = groqApiKey.trim() || settings.groqApiKey?.trim() || ''
  const effectiveAnthropicKey =
    anthropicApiKey.trim() || settings.anthropicApiKey?.trim() || ''
  const effectiveGeminiKey =
    geminiApiKey.trim() || settings.geminiApiKey?.trim() || ''

  async function handleTestGroqConnection() {
    setGroqTestRunning(true)
    setGroqTestResult(null)
    try {
      const result = await testGroqConnection(effectiveGroqKey, groqModel)
      setGroqTestResult(result)
    } finally {
      setGroqTestRunning(false)
    }
  }

  async function handleTestOpenRouterConnection() {
    setOpenrouterTestRunning(true)
    setOpenrouterTestResult(null)
    try {
      const result = await testOpenRouterConnection(effectiveOpenRouterKey)
      setOpenrouterTestResult(result)
    } finally {
      setOpenrouterTestRunning(false)
    }
  }

  async function handleTestGeminiConnection() {
    setGeminiTestRunning(true)
    setGeminiTestResult(null)
    try {
      const result = await testGeminiConnection(effectiveGeminiKey, geminiModel)
      setGeminiTestResult(result)
      useProviderConnectionTestStore
        .getState()
        .setGeminiSnapshot(geminiConnectionTestToStatusSnapshot(result))
    } finally {
      setGeminiTestRunning(false)
    }
  }

  async function handleTestAnthropicConnection() {
    setAnthropicTestRunning(true)
    setAnthropicTestResult(null)
    try {
      const effectiveModel = normalizeAnthropicModelId(
        anthropicCustomModelId.trim() || anthropicModel.trim() || DEFAULT_ANTHROPIC_MODEL
      )
      const result = await testAnthropicConnection(
        effectiveAnthropicKey,
        effectiveModel,
        { autoFallbackModel: anthropicAutoFallbackModel }
      )
      setAnthropicTestResult(result)
    } finally {
      setAnthropicTestRunning(false)
    }
  }

  useEffect(() => {
    void syncSystemToolsFromSettings(settings.systemTools)
  }, [settings.systemTools])

  useEffect(() => {
    setOfflineMode(settings.offlineMode ?? false)
    setForceLocalGeneration(settings.forceLocalGeneration ?? false)
    setOllamaBaseUrl(settings.ollamaBaseUrl)
    setAiProvider(settings.aiProvider ?? 'ollama')
    setGeminiApiKey(settings.geminiApiKey ?? '')
    setGeminiModel(settings.geminiModel ?? DEFAULT_GEMINI_MODEL)
    setGeminiTemperature(String(settings.geminiTemperature ?? DEFAULT_GEMINI_TEMPERATURE))
    setCloudBoostDisabled(settings.cloudBoostDisabled ?? false)
    setCloudTokenSaverDisabled(settings.cloudTokenSaverDisabled ?? false)
    setOpenrouterApiKey(settings.openrouterApiKey ?? '')
    setOpenrouterModel(settings.openrouterModel ?? DEFAULT_OPENROUTER_MODEL)
    setOpenrouterTemperature(
      String(settings.openrouterTemperature ?? DEFAULT_OPENROUTER_TEMPERATURE)
    )
    setOpenrouterFreeModelsOnly(settings.openrouterFreeModelsOnly ?? true)
    setGroqApiKey(settings.groqApiKey ?? '')
    setGroqModel(settings.groqModel ?? DEFAULT_GROQ_MODEL)
    setGroqTemperature(String(settings.groqTemperature ?? DEFAULT_GROQ_TEMPERATURE))
    setAnthropicApiKey(settings.anthropicApiKey ?? '')
    setAnthropicModel(settings.anthropicModel ?? DEFAULT_ANTHROPIC_MODEL)
    setAnthropicCustomModelId(settings.anthropicCustomModelId ?? '')
    setAnthropicTemperature(
      String(settings.anthropicTemperature ?? DEFAULT_ANTHROPIC_TEMPERATURE)
    )
    setAnthropicAutoFallbackModel(settings.anthropicAutoFallbackModel ?? true)
  }, [
    settings.offlineMode,
    settings.forceLocalGeneration,
    settings.useEmergencyTemplateFallback,
    settings.ollamaBaseUrl,
    settings.aiProvider,
    settings.geminiApiKey,
    settings.geminiModel,
    settings.geminiTemperature,
    settings.cloudBoostDisabled,
    settings.cloudTokenSaverDisabled,
    settings.openrouterApiKey,
    settings.openrouterModel,
    settings.openrouterTemperature,
    settings.openrouterFreeModelsOnly,
    settings.groqApiKey,
    settings.groqModel,
    settings.groqTemperature,
    settings.anthropicApiKey,
    settings.anthropicModel,
    settings.anthropicCustomModelId,
    settings.anthropicTemperature,
    settings.anthropicAutoFallbackModel,
  ])

  const groqModelOptions = resolveGroqModelList({
    ...settings,
    groqModel,
  }).map((m) => ({ value: m, label: m }))

  const openrouterModelOptions = resolveOpenRouterModelList({
    ...settings,
    openrouterModel,
    openrouterFreeModelsOnly,
  }).map((m) => ({ value: m, label: m }))
  const anthropicModelOptions = resolveAnthropicModelDisplayList({
    ...settings,
    anthropicModel,
  }).map((m) => ({ value: m.id, label: `${m.label} (${m.id})` }))
  const effectiveAnthropicModelId = normalizeAnthropicModelId(
    anthropicCustomModelId.trim() || anthropicModel.trim() || DEFAULT_ANTHROPIC_MODEL
  )
  const anthropicTempSupported = supportsAnthropicTemperature(effectiveAnthropicModelId)

  const modelOptions = (current: string) => {
    const list =
      models.length > 0
        ? models
        : [...RECOMMENDED_MODELS]
    const opts = list.map((m) => ({ value: m, label: m }))
    if (current && !opts.some((o) => o.value === current)) {
      opts.unshift({ value: current, label: current })
    }
    return opts
  }

  async function saveSettings() {
    const temp = parseFloat(temperature)
    const gemTemp = parseFloat(geminiTemperature)
    const orTemp = parseFloat(openrouterTemperature)
    const groqTemp = parseFloat(groqTemperature)
    const anthropicTemp = parseFloat(anthropicTemperature)
    try {
      const payload = {
        model,
        codingModel,
        generalModel,
        temperature: Number.isFinite(temp) ? Math.min(2, Math.max(0, temp)) : 0.7,
        ollamaBaseUrl: ollamaBaseUrl.trim() || 'http://localhost:11434',
        aiProvider,
        geminiApiKey: geminiApiKey.trim(),
        geminiModel: geminiModel.trim() || DEFAULT_GEMINI_MODEL,
        geminiTemperature: Number.isFinite(gemTemp)
          ? Math.min(2, Math.max(0, gemTemp))
          : DEFAULT_GEMINI_TEMPERATURE,
        cloudBoostDisabled,
        cloudTokenSaverDisabled,
        openrouterApiKey: openrouterApiKey.trim(),
        openrouterModel: openrouterModel.trim() || DEFAULT_OPENROUTER_MODEL,
        openrouterTemperature: Number.isFinite(orTemp)
          ? Math.min(2, Math.max(0, orTemp))
          : DEFAULT_OPENROUTER_TEMPERATURE,
        openrouterFreeModelsOnly,
        groqApiKey: groqApiKey.trim(),
        groqModel: groqModel.trim() || DEFAULT_GROQ_MODEL,
        groqTemperature: Number.isFinite(groqTemp)
          ? Math.min(2, Math.max(0, groqTemp))
          : DEFAULT_GROQ_TEMPERATURE,
        anthropicApiKey: anthropicApiKey.trim(),
        anthropicModel: normalizeAnthropicModelId(
          anthropicModel.trim() || DEFAULT_ANTHROPIC_MODEL
        ),
        anthropicCustomModelId: anthropicCustomModelId.trim(),
        anthropicTemperature: Number.isFinite(anthropicTemp)
          ? Math.min(2, Math.max(0, anthropicTemp))
          : DEFAULT_ANTHROPIC_TEMPERATURE,
        anthropicAutoFallbackModel,
        useEmergencyTemplateFallback,
        offlineMode,
        forceLocalGeneration,
      }
      await setSettings(payload)
      await hydrate()
      const saved = useAppStore.getState().settings
      const persistedOk =
        saved.anthropicApiKey === payload.anthropicApiKey &&
        saved.anthropicModel === payload.anthropicModel &&
        (saved.anthropicCustomModelId ?? '') === payload.anthropicCustomModelId &&
        saved.anthropicTemperature === payload.anthropicTemperature &&
        (saved.anthropicAutoFallbackModel ?? true) === payload.anthropicAutoFallbackModel
      if (!persistedOk) {
        throw new Error('Anthropic settings did not persist after reload')
      }
      setStatusMsg(aiProvider === 'anthropic' ? 'Anthropic settings saved' : 'Settings saved locally')
      setTimeout(() => setStatusMsg(null), 2500)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings'
      setStatusMsg(`Save failed: ${msg}`)
      setTimeout(() => setStatusMsg(null), 3500)
    }
  }

  async function handleExport() {
    const json = await exportAllData()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `bryantlabs-dev-assistant-${Date.now()}.json`
    a.click()
    URL.revokeObjectURL(url)
    setStatusMsg('Export downloaded')
    setTimeout(() => setStatusMsg(null), 2500)
  }

  async function handleImport(file: File) {
    try {
      const text = await file.text()
      await importAllData(text)
      await hydrate()
      const s = useAppStore.getState().settings
      setModel(s.model)
      setCodingModel(s.codingModel)
      setGeneralModel(s.generalModel)
      setOllamaBaseUrl(s.ollamaBaseUrl)
      setStatusMsg('Import successful')
    } catch {
      setStatusMsg('Import failed — invalid JSON')
    }
    setTimeout(() => setStatusMsg(null), 3000)
  }

  async function handleClear() {
    const ok = window.confirm(
      'Clear ALL local data? This removes projects, chats, memory, and settings. This cannot be undone.'
    )
    if (!ok) return

    const double = window.confirm('Are you absolutely sure?')
    if (!double) return

    await clearAllData()
    await hydrate()
    const s = useAppStore.getState().settings
    setModel(s.model)
    setCodingModel(s.codingModel)
    setGeneralModel(s.generalModel)
    setOllamaBaseUrl(s.ollamaBaseUrl)
    setStatusMsg('All local data cleared and defaults restored')
    setTimeout(() => setStatusMsg(null), 3000)
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-bl-border px-4 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold flex items-center gap-2">
            <Settings className="h-5 w-5 text-bl-accent" />
            Settings
          </h1>
          <ProviderStatusInline
            statusText={providerStatus.statusText}
            state={providerStatus.state}
            className="text-xs"
          />
        </div>
        <p className="text-sm text-bl-muted mt-1">{LOCAL_FIRST_TAGLINE}</p>
      </div>

      <div className="p-4 space-y-4 max-w-lg">
        {statusMsg && (
          <p className="text-sm text-bl-success rounded-lg bg-bl-success/10 border border-bl-success/30 px-3 py-2">
            {statusMsg}
          </p>
        )}

        <Card className="space-y-3">
          <CardHeader>
            <CardTitle>Local architecture</CardTitle>
          </CardHeader>
          <p className="text-xs text-bl-muted leading-relaxed">
            No BLAI backend server. Electron reads/writes files and runs terminal commands.
            AI defaults to Ollama on this Mac; optional Gemini, OpenRouter, Groq, or Anthropic
            cloud handles heavy coding tasks. State and API keys live in IndexedDB on disk only.
          </p>
          <p className="text-[10px] font-mono text-bl-muted/90">
            Agent tools: {LOCAL_AGENT_TOOLS.join(', ')}
          </p>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={offlineMode}
              onChange={(e) => setOfflineMode(e.target.checked)}
              className="rounded border-bl-border"
            />
            Offline mode (skip npm install during agent runs; IDE still works)
          </label>
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={useEmergencyTemplateFallback}
              onChange={(e) => setUseEmergencyTemplateFallback(e.target.checked)}
              className="rounded border-bl-border mt-0.5"
            />
            <span>
              Use emergency template fallback (built-in calculator/counter templates when the
              agent cannot produce valid UI; default off — normal runs use the model tool loop)
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm cursor-pointer border border-amber-500/30 rounded-lg p-3 bg-amber-500/5">
            <input
              type="checkbox"
              checked={forceLocalGeneration}
              onChange={(e) => setForceLocalGeneration(e.target.checked)}
              className="rounded border-bl-border mt-0.5"
            />
            <span>
              <strong className="text-amber-200/90">Debug: force local generation</strong> —
              skip Gemini and all cloud providers for broad UI / greenfield file generation;
              use Ollama only (save settings, then run agent). Logs: provider_selection=local_only.
            </span>
          </label>
        </Card>

        <Card className="space-y-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cloud className="h-4 w-4 text-sky-400" />
              AI provider
            </CardTitle>
          </CardHeader>

          <Select
            label="Provider"
            value={aiProvider}
            onChange={(e) => {
              const next = e.target.value as AIProviderPreference
              setAiProvider(next)
              void useAppStore.getState().setSettings({ aiProvider: next })
            }}
            options={[
              { value: 'ollama', label: 'Local Ollama' },
              { value: 'gemini_boost', label: 'Gemini Cloud Boost' },
              { value: 'openrouter', label: 'OpenRouter' },
              { value: 'groq', label: 'Groq' },
              { value: 'anthropic', label: 'Anthropic Claude' },
            ]}
          />
          <p className="text-xs text-bl-muted -mt-2 leading-relaxed">
            Local Ollama keeps everything on-device. Cloud providers handle broad rebuilds, full
            TSX regeneration, multi-file plans, and recovery after local failures — quick edits
            still use Ollama when possible.
          </p>

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={cloudBoostDisabled}
              onChange={(e) => setCloudBoostDisabled(e.target.checked)}
              className="rounded border-bl-border"
            />
            Disable cloud completely (never call Gemini, OpenRouter, Groq, or Anthropic)
          </label>

          {!cloudBoostDisabled && (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={!cloudTokenSaverDisabled}
                onChange={(e) => setCloudTokenSaverDisabled(!e.target.checked)}
                className="rounded border-bl-border"
              />
              Cloud Token Saver (default ON — caps repo context, strips telemetry, micro-edit routing)
            </label>
          )}

          {aiProvider === 'gemini_boost' && !cloudBoostDisabled && (
            <div className="space-y-3 rounded-lg border border-sky-500/25 bg-sky-500/5 p-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-bl-muted uppercase tracking-wide">
                  Gemini API key
                </label>
                <div className="flex gap-2">
                  <input
                    type={showGeminiKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={geminiApiKey}
                    placeholder={
                      !geminiApiKey && hasGeminiApiKey(settings)
                        ? maskGeminiApiKey(settings.geminiApiKey ?? '')
                        : 'Paste API key from Google AI Studio'
                    }
                    onChange={(e) => {
                      setGeminiApiKey(e.target.value)
                      setGeminiTestResult(null)
                      useProviderConnectionTestStore.getState().setGeminiSnapshot(null)
                    }}
                    className="flex-1 rounded-lg border border-bl-border bg-bl-surface-2 px-3 py-2.5 text-sm font-mono text-bl-text"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowGeminiKey((v) => !v)}
                  >
                    {showGeminiKey ? 'Hide' : 'Show'}
                  </Button>
                </div>
                <p className="text-[10px] text-bl-muted">
                  Stored locally in IndexedDB. Never logged or included in exports (redacted).
                  Get a free key at Google AI Studio.
                </p>
              </div>

              <Input
                label="Gemini model"
                value={geminiModel}
                onChange={(e) => {
                  setGeminiModel(e.target.value)
                  setGeminiTestResult(null)
                  useProviderConnectionTestStore.getState().setGeminiSnapshot(null)
                }}
                placeholder={DEFAULT_GEMINI_MODEL}
              />

              <div className="space-y-2 pt-1 border-t border-sky-500/20">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={!effectiveGeminiKey || geminiTestRunning}
                  onClick={() => void handleTestGeminiConnection()}
                >
                  {geminiTestRunning ? 'Testing Gemini…' : 'Test Gemini'}
                </Button>
                <p className="text-[10px] text-bl-muted leading-relaxed">
                  Sends a tiny request (“Reply with OK”, max 8 output tokens) to the
                  selected model — does not start an agent run. API keys are never
                  logged. The header status bar reflects this result when{' '}
                  <span className="text-bl-text/90">Gemini Cloud Boost</span> is your
                  selected provider.
                </p>
                {geminiTestResult?.ok && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 space-y-1">
                    <p className="text-sm font-medium text-emerald-300">
                      {geminiConnectionInlineLabel('success')}
                    </p>
                    <ul className="text-[10px] text-bl-muted space-y-0.5 font-mono">
                      <li>Model: {geminiTestResult.returnedModel}</li>
                      <li>Reply: {geminiTestResult.content}</li>
                      <li>Time: {geminiTestResult.responseTimeMs} ms</li>
                    </ul>
                  </div>
                )}
                {geminiTestResult && !geminiTestResult.ok && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 space-y-1.5">
                    <p className="text-sm font-medium text-red-300">
                      {geminiConnectionInlineLabel(geminiTestResult.uiKind)}
                    </p>
                    <p className="text-[10px] text-red-200/90 break-words">
                      {geminiTestResult.error}
                    </p>
                    <p className="text-[10px] text-bl-muted tabular-nums">
                      HTTP {geminiTestResult.httpStatus ?? '—'} ·{' '}
                      {geminiTestResult.responseTimeMs} ms
                    </p>
                  </div>
                )}
              </div>

              <Input
                label="Gemini temperature (0–2)"
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={geminiTemperature}
                onChange={(e) => setGeminiTemperature(e.target.value)}
              />

              {settings.cloudContextConsentAt ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-bl-muted flex-1">
                    Repo context cloud consent granted{' '}
                    {new Date(settings.cloudContextConsentAt).toLocaleString()}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void setSettings({ cloudContextConsentAt: null })}
                  >
                    Revoke consent
                  </Button>
                </div>
              ) : (
                <p className="text-xs text-amber-200/90">
                  You will be asked to confirm before the first cloud request that includes
                  repository context.
                </p>
              )}
            </div>
          )}

          {aiProvider === 'openrouter' && !cloudBoostDisabled && (
            <div className="space-y-3 rounded-lg border border-violet-500/25 bg-violet-500/5 p-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-bl-muted uppercase tracking-wide">
                  OpenRouter API key
                </label>
                <div className="flex gap-2">
                  <input
                    type={showOpenrouterKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={openrouterApiKey}
                    placeholder={
                      !openrouterApiKey && hasOpenRouterApiKey(settings)
                        ? maskOpenRouterApiKey(settings.openrouterApiKey ?? '')
                        : 'Paste API key from openrouter.ai'
                    }
                    onChange={(e) => setOpenrouterApiKey(e.target.value)}
                    className="flex-1 rounded-lg border border-bl-border bg-bl-surface-2 px-3 py-2.5 text-sm font-mono text-bl-text"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowOpenrouterKey((v) => !v)}
                  >
                    {showOpenrouterKey ? 'Hide' : 'Show'}
                  </Button>
                </div>
                <p className="text-[10px] text-bl-muted">
                  Stored locally in IndexedDB. Get a key at openrouter.ai — free models available
                  with `:free` suffix.
                </p>
              </div>

              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={openrouterFreeModelsOnly}
                  onChange={(e) => setOpenrouterFreeModelsOnly(e.target.checked)}
                  className="rounded border-bl-border"
                />
                Free models only
              </label>

              <Select
                label="OpenRouter model"
                value={openrouterModel}
                onChange={(e) => setOpenrouterModel(e.target.value)}
                options={
                  openrouterModelOptions.length
                    ? openrouterModelOptions
                    : OPENROUTER_FREE_MODELS.map((m) => ({ value: m, label: m }))
                }
              />
              <p className="text-[10px] text-amber-200/90 -mt-1 leading-relaxed">
                {OPENROUTER_MODEL_ID_NOTE}
              </p>

              <Input
                label="OpenRouter temperature (0–2)"
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={openrouterTemperature}
                onChange={(e) => setOpenrouterTemperature(e.target.value)}
              />

              <div className="space-y-2 pt-1 border-t border-violet-500/20">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={!effectiveOpenRouterKey || openrouterTestRunning}
                  onClick={() => void handleTestOpenRouterConnection()}
                >
                  {openrouterTestRunning
                    ? 'Testing OpenRouter…'
                    : 'Test OpenRouter Connection'}
                </Button>
                <p className="text-[10px] text-bl-muted leading-relaxed">
                  Sends a tiny non-streaming request to{' '}
                  <span className="font-mono text-bl-text/90">openrouter/auto</span> — does
                  not start an agent run.
                </p>
                {openrouterTestResult?.ok && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 space-y-1">
                    <p className="text-sm font-medium text-emerald-300">
                      {openrouterTestResult.message}
                    </p>
                    <ul className="text-[10px] text-bl-muted space-y-0.5 font-mono">
                      <li>Model: {openrouterTestResult.returnedModel}</li>
                      <li>Reply: {openrouterTestResult.content}</li>
                      <li>Time: {openrouterTestResult.responseTimeMs} ms</li>
                    </ul>
                  </div>
                )}
                {openrouterTestResult && !openrouterTestResult.ok && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 space-y-1.5">
                    <p className="text-sm font-medium text-red-300">Connection failed</p>
                    <p className="text-[10px] text-red-200/90 break-words">
                      {openrouterTestResult.error}
                    </p>
                    <p className="text-[10px] text-bl-muted tabular-nums">
                      {openrouterTestResult.httpStatus != null &&
                        `HTTP ${openrouterTestResult.httpStatus} · `}
                      {openrouterTestResult.responseTimeMs} ms
                    </p>
                    <pre className="text-[9px] font-mono text-bl-text/80 whitespace-pre-wrap break-all max-h-40 overflow-y-auto rounded bg-black/30 p-2 border border-red-500/15">
                      {openrouterTestResult.providerResponse}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {aiProvider === 'groq' && !cloudBoostDisabled && (
            <div className="space-y-3 rounded-lg border border-orange-500/25 bg-orange-500/5 p-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-bl-muted uppercase tracking-wide">
                  Groq API key
                </label>
                <div className="flex gap-2">
                  <input
                    type={showGroqKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={groqApiKey}
                    placeholder={
                      !groqApiKey && hasGroqApiKey(settings)
                        ? maskGroqApiKey(settings.groqApiKey ?? '')
                        : 'Paste API key from console.groq.com'
                    }
                    onChange={(e) => setGroqApiKey(e.target.value)}
                    className="flex-1 rounded-lg border border-bl-border bg-bl-surface-2 px-3 py-2.5 text-sm font-mono text-bl-text"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowGroqKey((v) => !v)}
                  >
                    {showGroqKey ? 'Hide' : 'Show'}
                  </Button>
                </div>
                <p className="text-[10px] text-bl-muted">
                  Stored locally in IndexedDB. Never logged or included in exports.
                </p>
              </div>

              <Select
                label="Groq model"
                value={groqModel}
                onChange={(e) => setGroqModel(e.target.value)}
                options={
                  groqModelOptions.length
                    ? groqModelOptions
                    : [{ value: DEFAULT_GROQ_MODEL, label: DEFAULT_GROQ_MODEL }]
                }
              />
              <Input
                label="Custom model ID (optional)"
                value={groqModel}
                onChange={(e) => setGroqModel(e.target.value)}
                placeholder={DEFAULT_GROQ_MODEL}
              />

              <Input
                label="Groq temperature (0–2)"
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={groqTemperature}
                onChange={(e) => setGroqTemperature(e.target.value)}
              />

              <div className="space-y-2 pt-1 border-t border-orange-500/20">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={!effectiveGroqKey || groqTestRunning}
                  onClick={() => void handleTestGroqConnection()}
                >
                  {groqTestRunning ? 'Testing Groq…' : 'Test Groq Connection'}
                </Button>
                <p className="text-[10px] text-bl-muted leading-relaxed">
                  Tiny non-streaming request with the selected model — does not start an agent
                  run.
                </p>
                {groqTestResult?.ok && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 space-y-1">
                    <p className="text-sm font-medium text-emerald-300">
                      {groqTestResult.message}
                    </p>
                    <ul className="text-[10px] text-bl-muted space-y-0.5 font-mono">
                      <li>Model: {groqTestResult.returnedModel}</li>
                      <li>Reply: {groqTestResult.content}</li>
                      <li>Time: {groqTestResult.responseTimeMs} ms</li>
                    </ul>
                  </div>
                )}
                {groqTestResult && !groqTestResult.ok && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 space-y-1.5">
                    <p className="text-sm font-medium text-red-300">Connection failed</p>
                    <p className="text-[10px] text-red-200/90 break-words">{groqTestResult.error}</p>
                    <p className="text-[10px] text-bl-muted tabular-nums">
                      {groqTestResult.httpStatus != null &&
                        `HTTP ${groqTestResult.httpStatus} · `}
                      {groqTestResult.responseTimeMs} ms
                    </p>
                    <pre className="text-[9px] font-mono text-bl-text/80 whitespace-pre-wrap break-all max-h-40 overflow-y-auto rounded bg-black/30 p-2 border border-red-500/15">
                      {groqTestResult.providerResponse}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {aiProvider === 'anthropic' && !cloudBoostDisabled && (
            <div className="space-y-3 rounded-lg border border-fuchsia-500/25 bg-fuchsia-500/5 p-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-bl-muted uppercase tracking-wide">
                  Anthropic API key
                </label>
                <div className="flex gap-2">
                  <input
                    type={showAnthropicKey ? 'text' : 'password'}
                    autoComplete="off"
                    value={anthropicApiKey}
                    placeholder={
                      !anthropicApiKey && hasAnthropicApiKey(settings)
                        ? maskAnthropicApiKey(settings.anthropicApiKey ?? '')
                        : 'Paste API key from console.anthropic.com'
                    }
                    onChange={(e) => setAnthropicApiKey(e.target.value)}
                    className="flex-1 rounded-lg border border-bl-border bg-bl-surface-2 px-3 py-2.5 text-sm font-mono text-bl-text"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowAnthropicKey((v) => !v)}
                  >
                    {showAnthropicKey ? 'Hide' : 'Show'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setAnthropicApiKey('')}
                  >
                    Clear Key
                  </Button>
                </div>
                <p className="text-[10px] text-bl-muted">
                  Stored locally in IndexedDB only. Never logged, exported, or sent in telemetry.
                </p>
              </div>

              <Select
                label="Anthropic model"
                value={anthropicModel}
                onChange={(e) => setAnthropicModel(e.target.value)}
                options={
                  anthropicModelOptions.length
                    ? anthropicModelOptions
                    : [{ value: DEFAULT_ANTHROPIC_MODEL, label: DEFAULT_ANTHROPIC_MODEL }]
                }
              />
              <Input
                label="Custom model ID (optional)"
                value={anthropicCustomModelId}
                onChange={(e) => setAnthropicCustomModelId(e.target.value)}
                placeholder={DEFAULT_ANTHROPIC_MODEL}
              />
              <div className="flex gap-2 -mt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={async () => {
                    const id = normalizeAnthropicModelId(
                      anthropicCustomModelId.trim() ||
                        anthropicModel.trim() ||
                        DEFAULT_ANTHROPIC_MODEL
                    )
                    await navigator.clipboard.writeText(id)
                    setStatusMsg('Copied Anthropic model ID')
                    setTimeout(() => setStatusMsg(null), 1800)
                  }}
                >
                  Copy current Anthropic model ID
                </Button>
              </div>

              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={anthropicAutoFallbackModel}
                  onChange={(e) => setAnthropicAutoFallbackModel(e.target.checked)}
                  className="rounded border-bl-border"
                />
                Auto-fallback to closest valid model on 404 not_found_error
              </label>

              <Input
                label="Anthropic temperature (0–2)"
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={anthropicTemperature}
                onChange={(e) => setAnthropicTemperature(e.target.value)}
                disabled={!anthropicTempSupported}
              />
              {!anthropicTempSupported && (
                <p className="text-[10px] text-bl-muted -mt-2">
                  Temperature disabled for this Claude model.
                </p>
              )}

              <div className="space-y-2 pt-1 border-t border-fuchsia-500/20">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  disabled={!effectiveAnthropicKey || anthropicTestRunning}
                  onClick={() => void handleTestAnthropicConnection()}
                >
                  {anthropicTestRunning
                    ? 'Testing Anthropic…'
                    : 'Test Anthropic Connection'}
                </Button>
                <p className="text-[10px] text-bl-muted leading-relaxed">
                  Tiny non-streaming request with selected Claude model — does not start an agent
                  run.
                </p>
                {anthropicTestResult?.ok && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 space-y-1">
                    <p className="text-sm font-medium text-emerald-300">
                      {anthropicTestResult.message}
                    </p>
                    <ul className="text-[10px] text-bl-muted space-y-0.5 font-mono">
                      <li>Model: {anthropicTestResult.returnedModel}</li>
                      <li>Reply: {anthropicTestResult.content}</li>
                      <li>Time: {anthropicTestResult.responseTimeMs} ms</li>
                    </ul>
                  </div>
                )}
                {anthropicTestResult && !anthropicTestResult.ok && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 space-y-1.5">
                    <p className="text-sm font-medium text-red-300">Connection failed</p>
                    <p className="text-[10px] text-red-200/90 break-words">
                      {anthropicTestResult.error}
                    </p>
                    {anthropicTestResult.diagnostics && (
                      <ul className="text-[10px] text-bl-muted space-y-0.5 font-mono">
                        <li>Started: {anthropicTestResult.diagnostics.requestStartedAt}</li>
                        <li>Endpoint: {anthropicTestResult.diagnostics.endpoint}</li>
                        <li>Headers: {JSON.stringify(anthropicTestResult.diagnostics.headers)}</li>
                        {anthropicTestResult.diagnostics.responseStatus != null && (
                          <li>Status: {anthropicTestResult.diagnostics.responseStatus}</li>
                        )}
                        {anthropicTestResult.diagnostics.networkFailureReason && (
                          <li>Network: {anthropicTestResult.diagnostics.networkFailureReason}</li>
                        )}
                        {anthropicTestResult.diagnostics.timeoutReason && (
                          <li>Timeout: {anthropicTestResult.diagnostics.timeoutReason}</li>
                        )}
                        {anthropicTestResult.diagnostics.retryAttempted && <li>Retry: attempted once</li>}
                      </ul>
                    )}
                    <p className="text-[10px] text-bl-muted tabular-nums">
                      {anthropicTestResult.httpStatus != null &&
                        `HTTP ${anthropicTestResult.httpStatus} · `}
                      {anthropicTestResult.responseTimeMs} ms
                    </p>
                    <pre className="text-[9px] font-mono text-bl-text/80 whitespace-pre-wrap break-all max-h-40 overflow-y-auto rounded bg-black/30 p-2 border border-red-500/15">
                      {anthropicTestResult.providerResponse}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-4 w-4" />
              Ollama (Local AI)
            </CardTitle>
          </CardHeader>

          <Input
            label="Ollama URL"
            value={ollamaBaseUrl}
            onChange={(e) => setOllamaBaseUrl(e.target.value)}
            placeholder="http://localhost:11434"
          />
          {ollamaUrlWarning(ollamaBaseUrl.trim()) && (
            <p className="text-xs text-amber-200/90 -mt-2">{ollamaUrlWarning(ollamaBaseUrl.trim())}</p>
          )}

          <ModelSelector label="Active model" value={model} onChange={setModel} />

          <Select
            label="Coding model (debug, SQL, refactor…)"
            value={codingModel}
            onChange={(e) => setCodingModel(e.target.value)}
            options={modelOptions(codingModel)}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="!py-1 -mt-2"
            onClick={() => setCodingModel(DEFAULT_CODING_MODEL)}
          >
            Use default: {DEFAULT_CODING_MODEL}
          </Button>

          <Select
            label="General model (chat, business, deployment…)"
            value={generalModel}
            onChange={(e) => setGeneralModel(e.target.value)}
            options={modelOptions(generalModel)}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="!py-1 -mt-2"
            onClick={() => setGeneralModel(DEFAULT_GENERAL_MODEL)}
          >
            Use default: {DEFAULT_GENERAL_MODEL}
          </Button>

          <Input
            label="Temperature (0–2)"
            type="number"
            min="0"
            max="2"
            step="0.1"
            value={temperature}
            onChange={(e) => setTemperature(e.target.value)}
          />
          <p className="text-xs text-bl-muted -mt-2">
            Lower = more focused. 0.7 is a good default for coding on 8GB RAM.
          </p>

          <Button onClick={saveSettings} className="w-full">
            Save Settings
          </Button>
        </Card>

        <SystemToolsCard />

        <Card className="space-y-3">
          <CardHeader>
            <CardTitle>Troubleshooting</CardTitle>
          </CardHeader>
          <Button
            variant="secondary"
            className="w-full"
            onClick={async () => {
              const ok = window.confirm(
                'Reset BLAI state? Clears stale preview URLs, patch queues, tabs, and dev sessions. Your repo files are not deleted.'
              )
              if (!ok) return
              await resetBlaiState(activeProjectId)
              if (activeProjectId) await activateProject(activeProjectId)
              setStatusMsg('BLAI state reset')
              setTimeout(() => setStatusMsg(null), 2500)
            }}
          >
            Reset BLAI state
          </Button>
        </Card>

        <Card className="space-y-3">
          <CardHeader>
            <CardTitle>Data Management</CardTitle>
          </CardHeader>
          <Button variant="secondary" className="w-full" onClick={handleExport}>
            <Download className="h-4 w-4" />
            Export Project Memory (JSON)
          </Button>
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => fileRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            Import JSON
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) handleImport(file)
              e.target.value = ''
            }}
          />
          <Button variant="danger" className="w-full" onClick={handleClear}>
            <Trash2 className="h-4 w-4" />
            Clear All Local Memory
          </Button>
        </Card>
      </div>
    </div>
  )
}
