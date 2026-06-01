import { memo, useCallback, useMemo, useState } from 'react'
import type { AgentRunSummary } from '@/types/agent-run'
import { formatAgentRunSummaryAsText } from '@/lib/agent/format-run-summary-text'
import { RunSummaryPanel } from '@/components/agent/composer/RunSummaryPanel'
import {
  copyTextToClipboard,
  ModalCopyCloseFooter,
  ResizableRunModal,
} from '@/components/agent/composer/ResizableRunModal'

export const RunSummaryExpandedModal = memo(function RunSummaryExpandedModal({
  open,
  onClose,
  summary,
}: {
  open: boolean
  onClose: () => void
  summary: AgentRunSummary
}) {
  const [copied, setCopied] = useState(false)
  const text = useMemo(() => formatAgentRunSummaryAsText(summary), [summary])

  const handleCopy = useCallback(async () => {
    await copyTextToClipboard(text)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1500)
  }, [text])

  return (
    <ResizableRunModal
      open={open}
      onClose={onClose}
      title="Run Summary — clean overview"
      defaultWidth={980}
      defaultHeight={820}
      footer={
        <ModalCopyCloseFooter
          onCopy={handleCopy}
          onClose={onClose}
          copyLabel="Copy Summary"
          copied={copied}
        />
      }
    >
      <RunSummaryPanel summary={summary} expanded />
    </ResizableRunModal>
  )
})
