import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Layout } from '@/components/layout/Layout'
import { SettingsPage } from '@/pages/SettingsPage'
import { AgentPage } from '@/pages/AgentPage'
import { initializeDatabase } from '@/db/database'
import { useAppStore } from '@/store/useAppStore'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { CURSOR_LITE_MODE } from '@/config/cursor-lite'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { getToolSchemaBootError } from '@/lib/agent/tool-schema/boot'

const toolSchemaBootError = getToolSchemaBootError()

function AppBootstrap({ children }: { children: React.ReactNode }) {
  const hydrated = useAppStore((s) => s.hydrated)
  const hydrate = useAppStore((s) => s.hydrate)

  useEffect(() => {
    initializeDatabase().then(() => hydrate())
  }, [hydrate])

  if (!hydrated) {
    return (
      <div className="flex h-screen items-center justify-center gap-3 text-bl-muted">
        <LoadingSpinner className="h-8 w-8" />
        <span>Loading BryantLabs Agent…</span>
      </div>
    )
  }

  return <>{children}</>
}

function ToolSchemaBootFailure({ message }: { message: string }) {
  return (
    <div className="flex h-screen flex-col items-center justify-center gap-4 bg-bl-bg px-6 text-center">
      <h1 className="text-lg font-semibold text-bl-text">BryantLabs Agent failed to start</h1>
      <p className="max-w-md text-sm text-bl-muted">{message}</p>
      <p className="text-xs text-bl-muted">
        Try restarting the app. If this persists, run <code className="text-bl-text">npm run build</code>{' '}
        and check the terminal for errors.
      </p>
    </div>
  )
}

export default function App() {
  if (toolSchemaBootError) {
    return <ToolSchemaBootFailure message={toolSchemaBootError} />
  }

  return (
    <ErrorBoundary label="App">
    <BrowserRouter>
      <AppBootstrap>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Navigate to="/agent" replace />} />
            <Route path="agent" element={<AgentPage />} />
            {CURSOR_LITE_MODE ? (
              <>
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/agent" replace />} />
              </>
            ) : (
              <>
                {/* Legacy routes kept for dev; hidden from nav in cursor-lite */}
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/agent" replace />} />
              </>
            )}
          </Route>
        </Routes>
      </AppBootstrap>
    </BrowserRouter>
    </ErrorBoundary>
  )
}
