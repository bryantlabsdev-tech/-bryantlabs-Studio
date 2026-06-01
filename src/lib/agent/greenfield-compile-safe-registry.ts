import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** Last known compile-safe file bodies for revert after failed UI enhancement. */
export class GreenfieldCompileSafeRegistry {
  private readonly snapshots = new Map<string, string>()

  private key(path: string): string {
    return normalizeRepoPath(path) || path
  }

  register(path: string, content: string): void {
    if (!content.trim()) return
    this.snapshots.set(this.key(path), content)
  }

  get(path: string): string | undefined {
    return this.snapshots.get(this.key(path))
  }

  has(path: string): boolean {
    return this.snapshots.has(this.key(path))
  }

  revert(path: string): string | undefined {
    return this.get(path)
  }
}
