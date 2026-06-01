import { useCallback, useEffect, useState } from 'react'
import { checkOllamaConnection, listOllamaModels } from '@/lib/ollama'
import { useAppStore } from '@/store/useAppStore'

export type OllamaConnectionStatus = 'checking' | 'connected' | 'offline'

export function useOllama(pollMs = 15000) {
  const ollamaBaseUrl = useAppStore((s) => s.settings.ollamaBaseUrl)
  const [status, setStatus] = useState<OllamaConnectionStatus>('checking')
  const [models, setModels] = useState<string[]>([])

  const refresh = useCallback(async () => {
    setStatus('checking')
    const ok = await checkOllamaConnection(ollamaBaseUrl)
    if (!ok) {
      setStatus('offline')
      setModels([])
      return
    }
    try {
      const list = await listOllamaModels(ollamaBaseUrl)
      setModels(list)
      setStatus('connected')
    } catch {
      setStatus('offline')
      setModels([])
    }
  }, [ollamaBaseUrl])

  useEffect(() => {
    refresh()
    const id = setInterval(refresh, pollMs)
    return () => clearInterval(id)
  }, [refresh, pollMs])

  return { status, models, refresh, isConnected: status === 'connected' }
}
