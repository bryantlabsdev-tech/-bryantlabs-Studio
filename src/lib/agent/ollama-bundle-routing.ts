import type { AppSettings } from '@/types'
import { isAppEntryFile } from '@/lib/agent/app-creation-fallback'
import { isStylesheetPath } from '@/lib/agent/css-post-edit'
import {
  hasCloudCodingProvider,
  isForceLocalGeneration,
  shouldPreferCloudForGreenfield,
} from '@/lib/agent/greenfield-run-policy'
import { normalizeRepoPath } from '@/lib/repo/source-quality'

/** Never use JSON bundle mode at or below this count — raw single-file sequence instead. */
export const RAW_SINGLE_FILE_SEQUENCE_MAX_FILES = 3

/** 4–5 files → small batched bundle (max 3 paths per request). */
export const SMALL_BATCHED_BUNDLE_MAX_FILES = 5

/** Never request more than this many files in one provider bundle call. */
export const BUNDLE_MAX_FILES_PER_REQUEST = 3

/** @deprecated Use RAW_SINGLE_FILE_SEQUENCE_MAX_FILES — Ollama no longer one-shots JSON at ≤3. */
export const OLLAMA_ONE_SHOT_BUNDLE_MAX_FILES = RAW_SINGLE_FILE_SEQUENCE_MAX_FILES

/** 4–6 files → two bundle batches. */
export const OLLAMA_TWO_BATCH_MAX_FILES = 6

/** @deprecated Use BUNDLE_MAX_FILES_PER_REQUEST */
export const OLLAMA_LARGE_BATCH_SIZE = BUNDLE_MAX_FILES_PER_REQUEST

export type OllamaBroadUiGenerationMode = 'one_shot_bundle' | 'batch' | 'sequential'

export type BroadUiGenerationMode =
  | 'raw_single_file_sequence'
  | 'small_batched_bundle'
  | 'batched_bundle'

export function resolveBroadUiGenerationMode(
  plannedFilesCount: number
): BroadUiGenerationMode {
  if (plannedFilesCount <= RAW_SINGLE_FILE_SEQUENCE_MAX_FILES) {
    return 'raw_single_file_sequence'
  }
  if (plannedFilesCount <= SMALL_BATCHED_BUNDLE_MAX_FILES) {
    return 'small_batched_bundle'
  }
  return 'batched_bundle'
}

export function shouldUseRawSingleFileSequence(plannedFilesCount: number): boolean {
  return plannedFilesCount <= RAW_SINGLE_FILE_SEQUENCE_MAX_FILES
}

export function formatBroadUiGenerationModeLog(
  mode: BroadUiGenerationMode,
  plannedFilesCount: number
): string {
  return `generationMode=${mode} plannedFilesCount=${plannedFilesCount}`
}

export interface OllamaBroadUiGenerationRouting {
  useOllama: boolean
  mode: OllamaBroadUiGenerationMode
  batchSize: number
  batches: string[][]
  avoidOneShot: boolean
}

export function willUseOllamaForBroadUiGeneration(
  settings: AppSettings,
  scaffoldMode?: boolean
): boolean {
  if (isForceLocalGeneration(settings)) return true
  if (settings.aiProvider === 'ollama' && settings.offlineMode) return true
  if (scaffoldMode && !shouldPreferCloudForGreenfield(settings, true)) return true
  if (!hasCloudCodingProvider(settings)) return true
  return settings.aiProvider === 'ollama'
}

export function isGreenfieldShellPath(path: string): boolean {
  const norm = normalizeRepoPath(path)
  if (!norm) return false
  return isAppEntryFile(norm) || (isStylesheetPath(norm) && /index\.css$/i.test(norm))
}

/** Shell files (App.tsx, index.css) last so earlier batches can build components first. */
export function orderPathsForBatchGeneration(paths: string[]): string[] {
  const shell: string[] = []
  const rest: string[] = []
  for (const p of paths) {
    if (isGreenfieldShellPath(p)) shell.push(p)
    else rest.push(p)
  }
  return [...rest, ...shell]
}

export function splitPathsIntoOllamaBatches(
  paths: string[],
  mode: OllamaBroadUiGenerationMode
): string[][] {
  if (mode === 'one_shot_bundle' || paths.length === 0) {
    return [paths]
  }
  const ordered = orderPathsForBatchGeneration(paths)
  return chunkPathsByBatchSize(ordered, BUNDLE_MAX_FILES_PER_REQUEST)
}

export function resolveBundleGenerationBatches(
  plannedFilesCount: number,
  paths: string[]
): { batches: string[][]; batchSize: number; mode: BroadUiGenerationMode } {
  const mode = resolveBroadUiGenerationMode(plannedFilesCount)
  if (mode === 'raw_single_file_sequence') {
    return {
      batches: paths.map((p) => [p]),
      batchSize: 1,
      mode,
    }
  }
  const ordered = orderPathsForBatchGeneration(paths)
  const batches = chunkPathsByBatchSize(ordered, BUNDLE_MAX_FILES_PER_REQUEST)
  return {
    batches,
    batchSize: BUNDLE_MAX_FILES_PER_REQUEST,
    mode,
  }
}

export function shouldUseCloudBundleBatching(plannedFilesCount: number): boolean {
  return plannedFilesCount > RAW_SINGLE_FILE_SEQUENCE_MAX_FILES
}

/** Ollama/local batch rules — independent of whether cloud is tried first. */
export function resolveOllamaLocalBundleRouting(
  plannedFilesCount: number,
  paths: string[]
): OllamaBroadUiGenerationRouting {
  if (shouldUseRawSingleFileSequence(plannedFilesCount)) {
    return {
      useOllama: true,
      mode: 'sequential',
      batchSize: 1,
      batches: paths.map((p) => [p]),
      avoidOneShot: true,
    }
  }

  const plan = resolveBundleGenerationBatches(plannedFilesCount, paths)
  return {
    useOllama: true,
    mode: 'batch',
    batchSize: plan.batchSize,
    batches: plan.batches,
    avoidOneShot: true,
  }
}

export function resolveOllamaBroadUiGenerationRouting(
  settings: AppSettings,
  plannedFilesCount: number,
  paths: string[],
  opts?: { scaffoldMode?: boolean }
): OllamaBroadUiGenerationRouting {
  const useOllama = willUseOllamaForBroadUiGeneration(settings, opts?.scaffoldMode)
  if (!useOllama) {
    const plan = resolveBundleGenerationBatches(plannedFilesCount, paths)
    return {
      useOllama: false,
      mode: plan.batches.length > 1 ? 'batch' : 'one_shot_bundle',
      batchSize: plan.batchSize,
      batches: plan.batches,
      avoidOneShot: shouldUseCloudBundleBatching(plannedFilesCount),
    }
  }
  return resolveOllamaLocalBundleRouting(plannedFilesCount, paths)
}

export function shouldUseOllamaBatchedBundle(paths: string[]): boolean {
  const routing = resolveOllamaLocalBundleRouting(paths.length, paths)
  return routing.avoidOneShot && routing.batches.length > 1
}

export function formatOllamaLargeBundleAvoidedLog(plannedFilesCount: number): string {
  return `ollamaLargeBundleAvoided=true plannedFilesCount=${plannedFilesCount}`
}

export function formatOllamaGenerationModeLog(
  mode: OllamaBroadUiGenerationMode,
  batchSize: number
): string {
  return `generationMode=${mode} batchSize=${batchSize}`
}

export function shouldUseOneShotBundleForRouting(
  routing: OllamaBroadUiGenerationRouting
): boolean {
  return !routing.avoidOneShot && routing.mode === 'one_shot_bundle'
}

export function chunkPathsByBatchSize(paths: string[], batchSize: number): string[][] {
  if (batchSize < 1 || paths.length === 0) return []
  const size = Math.max(1, Math.floor(batchSize))
  const batches: string[][] = []
  for (let i = 0; i < paths.length; i += size) {
    batches.push(paths.slice(i, i + size))
  }
  return batches
}

export function pathsNotYetApplied(paths: string[], applied: string[]): string[] {
  const appliedSet = new Set(applied)
  return paths.filter((p) => !appliedSet.has(p))
}

/** Subset of planned batches that still contain at least one target path. */
export function batchesForPaths(
  plannedBatches: string[][],
  targetPaths: string[]
): string[][] {
  const target = new Set(targetPaths)
  return plannedBatches
    .map((batch) => batch.filter((p) => target.has(p)))
    .filter((batch) => batch.length > 0)
}

export function formatOllamaBatchUnstableLog(batchIndex: number, totalBatches: number): string {
  return `ollamaBatchUnstable=true batch=${batchIndex}/${totalBatches}`
}

export function formatDowngradingOllamaBatchSizeLog(batchSize: number): string {
  return `downgradingOllamaBatchSize=${batchSize}`
}

export function formatRetryingFailedBatchAsSingleFilesLog(): string {
  return 'retryingFailedBatchAsSingleFiles=true'
}

export function formatSingleFileGenerationStartedLog(path: string): string {
  return `singleFileGenerationStarted path=${path}`
}

export function formatSingleFileGenerationSucceededLog(path: string): string {
  return `singleFileGenerationSucceeded path=${path}`
}

export function formatOllamaAdaptiveBatchSizeLog(batchSize: number): string {
  return `ollamaAdaptiveBatchSize=${batchSize}`
}

export function formatBatchGenerationStartedLog(batch: number, files: number): string {
  return `batchGenerationStarted batch=${batch} files=${files}`
}

export function formatBatchGenerationSucceededLog(
  batch: number,
  applied: number
): string {
  return `batchGenerationSucceeded batch=${batch} applied=${applied}`
}

export function formatBatchGenerationFailedLog(batch: number, reason: string): string {
  const safe = reason.replace(/\s+/g, '_').slice(0, 80)
  return `batchGenerationFailed batch=${batch} reason=${safe}`
}
