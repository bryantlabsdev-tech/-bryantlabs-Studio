import { RefreshCw } from 'lucide-react'
import { Select } from '@/components/ui/Select'
import { Button } from '@/components/ui/Button'
import { useOllama } from '@/hooks/useOllama'
import { RECOMMENDED_MODELS } from '@/lib/ollama'

interface ModelSelectorProps {
  label?: string
  value: string
  onChange: (model: string) => void
  showRefresh?: boolean
}

export function ModelSelector({
  label = 'Model',
  value,
  onChange,
  showRefresh = true,
}: ModelSelectorProps) {
  const { status, models, refresh } = useOllama()

  const options =
    models.length > 0
      ? models.map((m) => ({ value: m, label: m }))
      : RECOMMENDED_MODELS.map((m) => ({
          value: m,
          label: `${m} (pull required)`,
        }))

  const hasValue = options.some((o) => o.value === value)
  const allOptions = hasValue
    ? options
    : [{ value, label: `${value} (not installed)` }, ...options]

  return (
    <div className="space-y-2">
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <Select
            label={label}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            options={allOptions}
            disabled={status === 'offline' && models.length === 0}
          />
        </div>
        {showRefresh && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => refresh()}
            title="Refresh installed models"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        )}
      </div>
      {status === 'offline' && (
        <p className="text-xs text-bl-danger">
          Ollama is not running. Open Terminal and run: ollama serve
        </p>
      )}
      {status === 'connected' && models.length === 0 && (
        <p className="text-xs text-bl-warning">
          No models installed. See Setup to pull qwen2.5-coder:3b and llama3.2:3b.
        </p>
      )}
    </div>
  )
}
