import { useEditorStore } from '@/store/useEditorStore'

/** Stable key for editor layout — ignores tab content changes (typing). */
export function useEditorTabPathsKey(): string {
  return useEditorStore((s) => s.tabs.map((t) => t.path).join('\0'))
}
