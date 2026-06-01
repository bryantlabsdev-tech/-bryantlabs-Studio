import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Circle, Globe, Loader2, Play, RotateCcw } from 'lucide-react'
import { useDesktopStore } from '@/store/useDesktopStore'
import { useAwarenessStore } from '@/store/useAwarenessStore'
import { useAppStore } from '@/store/useAppStore'
import { getElectronAPI } from '@/lib/electron/api'
import { isElectronDesktop } from '@/lib/platform'
import { PreviewToolbar, type PreviewDevice } from '@/components/agent/desktop/PreviewToolbar'
import { cn } from '@/lib/utils'
import { resolveActivePreviewUrl, resolveOpenPreviewUrl } from '@/lib/preview-url'
import { executeDomInspectOnWebview } from '@/lib/agent/preview-verification/inspect-preview-dom'
import { registerPreviewDomInspector } from '@/lib/preview/preview-dom-registry'

type PreviewState = 'idle' | 'loading' | 'ready' | 'error'

interface PreviewPanelProps {
  projectId?: string | null
}

export function PreviewPanel({ projectId }: PreviewPanelProps) {
  const previewUrl = useDesktopStore((s) => s.previewUrl)
  const previewReloadTick = useDesktopStore((s) => s.previewReloadTick)
  const previewReachable = useDesktopStore((s) => s.previewReachable)
  const devServerSession = useDesktopStore((s) => s.devServerSession)
  const devServerCommand = useDesktopStore((s) => s.devServerCommand)
  const devServerStatus = useDesktopStore((s) => s.devServerStatus)
  const repoPath = useDesktopStore((s) => s.repoPath)
  const setPreviewUrl = useDesktopStore((s) => s.setPreviewUrl)
  const bumpPreviewReload = useDesktopStore((s) => s.bumpPreviewReload)
  const previewRefreshing = useAwarenessStore((s) => s.previewRefreshing)

  const projectName = useAppStore((s) =>
    projectId ? s.projects.find((p) => p.id === projectId)?.name : undefined
  )

  const [urlInput, setUrlInput] = useState(previewUrl)
  const [state, setState] = useState<PreviewState>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [device, setDevice] = useState<PreviewDevice>('desktop')
  const [restarting, setRestarting] = useState(false)
  const webviewRef = useRef<HTMLElement | null>(null)
  const prevReachableRef = useRef(previewReachable)

  const processAlive = devServerSession?.processAlive ?? devServerSession?.alive ?? false
  const displayUrl = resolveActivePreviewUrl({
    runtimePreviewUrl: devServerSession?.previewUrl,
    storedPreviewUrl: previewUrl,
    processAlive,
    devServerStarting: devServerStatus === 'starting' || restarting,
  })
  const port = (() => {
    if (displayUrl) {
      try {
        const p = new URL(displayUrl).port
        if (p) return parseInt(p, 10)
      } catch {
        /* ignore */
      }
    }
    return devServerSession?.port ?? null
  })()
  const openBrowserUrl = resolveOpenPreviewUrl({ displayUrl, previewReachable })
  const online = previewReachable && !!displayUrl
  const warming =
    (processAlive && !!displayUrl && !previewReachable && !restarting) || previewRefreshing
  const offline = !!displayUrl && !previewReachable && !restarting && !warming
  const showOfflineOverlay =
    offline || (!displayUrl && !processAlive) || (state === 'error' && !online && !warming)

  const deviceWidth = device === 'mobile' ? 390 : device === 'tablet' ? 768 : '100%'

  useEffect(() => {
    setUrlInput(displayUrl || previewUrl)
  }, [displayUrl, previewUrl])

  useEffect(() => {
    if (prevReachableRef.current === false && previewReachable && displayUrl) {
      bumpPreviewReload()
    }
    prevReachableRef.current = previewReachable
  }, [previewReachable, displayUrl, bumpPreviewReload])

  const loadUrl = useCallback((url: string) => {
    const wv = webviewRef.current
    if (!wv || !url.trim()) return
    setState('loading')
    setErrorMsg(null)
    try {
      wv.setAttribute('src', url)
    } catch (e) {
      setState('error')
      setErrorMsg(e instanceof Error ? e.message : 'Failed to load URL')
    }
  }, [])

  useEffect(() => {
    const wv = webviewRef.current
    if (!wv) return

    const onStart = () => setState('loading')
    const onStop = () => setState('ready')
    const onFail = (e: Event) => {
      const err = (e as Event & { errorCode?: number; errorDescription?: string })
      setState('error')
      setErrorMsg(
        err.errorDescription ??
          (err.errorCode === -102
            ? 'Cannot connect — preview server may be offline'
            : `Load failed (${err.errorCode ?? 'unknown'})`)
      )
    }

    wv.addEventListener('did-start-loading', onStart)
    wv.addEventListener('did-stop-loading', onStop)
    wv.addEventListener('did-fail-load', onFail)

    if (!displayUrl) {
      setState('idle')
    } else if (online) {
      loadUrl(displayUrl)
    }

    return () => {
      wv.removeEventListener('did-start-loading', onStart)
      wv.removeEventListener('did-stop-loading', onStop)
      wv.removeEventListener('did-fail-load', onFail)
    }
  }, [displayUrl, online, loadUrl])

  useEffect(() => {
    if (previewReloadTick > 0 && displayUrl && online) loadUrl(displayUrl)
  }, [previewReloadTick, displayUrl, online, loadUrl])

  useEffect(() => {
    if (!projectId) return
    return registerPreviewDomInspector(projectId, async ({ previewUrl, timeoutMs }) => {
      const wv = getWebview()
      if (!wv || !online) {
        return {
          ok: false,
          visibleText: [],
          buttons: [],
          inputs: [],
          classCounts: {},
          url: previewUrl ?? displayUrl ?? null,
          unavailableReason: 'Preview webview not ready',
        }
      }
      return executeDomInspectOnWebview(wv, previewUrl ?? displayUrl ?? null, timeoutMs)
    })
  }, [projectId, online, displayUrl])

  async function handleRestartServer() {
    if (!projectId || !repoPath || !isElectronDesktop()) return
    setRestarting(true)
    setErrorMsg(null)
    try {
      const api = getElectronAPI()
      await api?.restartDevServer(projectId, devServerCommand)
      setPreviewUrl('', projectId)
      void api?.getDevServerStatus(projectId).then((p) => {
        useDesktopStore.getState().setDevServerSession(p.session)
        useDesktopStore.getState().setDevServerStatus(p.status)
        useDesktopStore.getState().setPreviewReachable(p.session?.previewReachable ?? false)
      })
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Restart failed')
    } finally {
      setRestarting(false)
    }
  }

  function handleRestartBrowser() {
    if (displayUrl && online) loadUrl(displayUrl)
    else if (displayUrl) bumpPreviewReload()
  }

  function handleNavigate() {
    const url = urlInput.trim()
    setPreviewUrl(url, projectId ?? undefined)
    if (online) loadUrl(url)
  }

  function getWebview(): Electron.WebviewTag | null {
    return webviewRef.current as Electron.WebviewTag | null
  }

  const statusLabel = online
    ? 'Online'
    : warming
      ? 'Warming up'
      : offline
        ? 'Offline'
        : devServerStatus === 'starting' || restarting
          ? 'Starting'
          : processAlive
            ? 'Starting'
            : 'No server'

  return (
    <div className="flex h-full flex-col min-h-0 bg-[#06070a]">
      <div className="shrink-0 flex items-center h-7 px-1 border-b border-bl-border/25 bg-[#0a0b0f] gap-1 ide-tab-strip">
        <div className="ide-tab ide-tab-active flex items-center gap-1.5 px-2.5 h-6 text-[10px] shrink-0 max-w-[200px]">
          <Globe className="h-3 w-3 text-violet-400 shrink-0" />
          <span className="truncate font-medium">{projectName ?? 'Preview'}</span>
          {port != null && <span className="font-mono text-bl-muted/70">:{port}</span>}
        </div>
        <span
          className={cn(
            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium shrink-0',
            online ? 'text-emerald-400' : warming ? 'text-violet-300' : 'text-amber-300/90'
          )}
        >
          <Circle className={cn('h-1.5 w-1.5 fill-current', online && 'animate-pulse')} />
          {statusLabel}
        </span>
        <div className="flex-1" />
        <button
          type="button"
          disabled={!displayUrl || restarting}
          onClick={handleRestartBrowser}
          className="text-[10px] px-2 h-6 rounded text-bl-muted hover:text-bl-text hover:bg-white/[0.04] disabled:opacity-40"
        >
          Restart browser
        </button>
        <button
          type="button"
          disabled={!projectId || !repoPath || restarting}
          onClick={() => void handleRestartServer()}
          className="text-[10px] px-2 h-6 rounded border border-violet-500/25 text-violet-200 hover:bg-violet-500/10 disabled:opacity-40 flex items-center gap-1"
        >
          {restarting ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
          Restart server
        </button>
        {!processAlive && repoPath && projectId && (
          <button
            type="button"
            disabled={restarting}
            onClick={async () => {
              const api = getElectronAPI()
              await api?.startDevServer(projectId, devServerCommand)
              useDesktopStore.getState().setPreviewUrl('', projectId)
            }}
            className="text-[10px] px-2 h-6 rounded bg-violet-500/15 text-violet-200 hover:bg-violet-500/25 disabled:opacity-40 flex items-center gap-1"
          >
            <Play className="h-3 w-3" />
            Start
          </button>
        )}
      </div>

      <PreviewToolbar
        urlInput={urlInput}
        onUrlChange={setUrlInput}
        onNavigate={handleNavigate}
        onBack={() => getWebview()?.canGoBack() && getWebview()?.goBack()}
        onForward={() => getWebview()?.canGoForward() && getWebview()?.goForward()}
        onRefresh={() => (online ? getWebview()?.reload() : displayUrl && online && loadUrl(displayUrl))}
        onOpenExternal={() => {
          if (openBrowserUrl) void getElectronAPI()?.openPreviewExternal(openBrowserUrl)
        }}
        openExternalDisabled={!openBrowserUrl}
        device={device}
        onDeviceChange={setDevice}
        loading={state === 'loading' || restarting}
      />

      <div className="flex-1 min-h-0 relative flex justify-center p-1.5">
        <div className="relative flex-1 min-h-0 flex justify-center border border-bl-border/25 rounded-md bg-[#040508] overflow-hidden">
          {(state === 'loading' || restarting || warming) && !showOfflineOverlay && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-[#06070a]/75 backdrop-blur-[2px]">
              <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
              {warming && (
                <p className="text-[11px] text-bl-muted">Dev server warming up — checking health…</p>
              )}
            </div>
          )}

          {showOfflineOverlay && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-6 text-center ide-empty-state">
              <AlertTriangle className="h-8 w-8 text-amber-400/80 mb-3" />
              <p className="text-sm font-medium text-bl-text">
                {!displayUrl ? 'No preview URL' : 'Preview offline'}
              </p>
              <p className="text-[11px] text-bl-muted mt-1.5 max-w-sm leading-relaxed">
                {!displayUrl
                  ? 'Start Create + Build or run the dev server from Dev Logs.'
                  : processAlive
                    ? 'Server is running but the URL is not responding yet.'
                    : 'The child dev server is not running.'}
              </p>
              {errorMsg && (
                <p className="text-[10px] text-bl-muted/80 mt-2 font-mono max-w-md truncate">{errorMsg}</p>
              )}
              <div className="flex flex-wrap gap-2 mt-4 justify-center">
                <button
                  type="button"
                  onClick={handleRestartBrowser}
                  disabled={!displayUrl}
                  className="px-3 py-1.5 text-[11px] rounded-md border border-bl-border/40 hover:bg-white/[0.04] disabled:opacity-40"
                >
                  Restart browser
                </button>
                <button
                  type="button"
                  onClick={() => void handleRestartServer()}
                  disabled={!projectId || !repoPath || restarting}
                  className="px-3 py-1.5 text-[11px] rounded-md bg-violet-500/20 text-violet-200 hover:bg-violet-500/30 disabled:opacity-40 flex items-center gap-1.5"
                >
                  {restarting ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                  Restart server
                </button>
              </div>
            </div>
          )}

          <div
            className="h-full transition-all duration-200 ease-out"
            style={{ width: deviceWidth, maxWidth: '100%' }}
          >
            {displayUrl ? (
              <webview
                ref={(el) => {
                  webviewRef.current = el
                }}
                src={online ? displayUrl : 'about:blank'}
                className={cn('w-full h-full', showOfflineOverlay && 'opacity-20')}
                style={{ display: 'inline-flex' }}
                allowpopups
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
