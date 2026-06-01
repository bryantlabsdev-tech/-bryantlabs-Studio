import { useEffect, useState } from 'react'
import { db } from '@/db/database'

const cache = new Map<string, string[]>()

export function invalidateRepoFileIndex(projectId: string) {
  cache.delete(projectId)
}

/** Memoized repo file paths — uses Dexie index, no rescan */
export function useRepoFileIndex(projectId: string | null | undefined): string[] {
  const [paths, setPaths] = useState<string[]>(() =>
    projectId ? (cache.get(projectId) ?? []) : []
  )

  useEffect(() => {
    if (!projectId) {
      setPaths([])
      return
    }

    const cached = cache.get(projectId)
    if (cached) {
      setPaths((prev) => (prev === cached ? prev : cached))
      return
    }

    let cancelled = false
    db.repoFiles
      .where('projectId')
      .equals(projectId)
      .toArray()
      .then((rows) => {
        if (cancelled) return
        const list = rows.map((r) => r.path.replace(/\\/g, '/'))
        cache.set(projectId, list)
        setPaths(list)
      })
      .catch(() => {
        if (!cancelled) setPaths([])
      })

    return () => {
      cancelled = true
    }
  }, [projectId])

  return paths
}
