import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/types'
import {
  BUNDLE_MAX_FILES_PER_REQUEST,
  RAW_SINGLE_FILE_SEQUENCE_MAX_FILES,
  batchesForPaths,
  orderPathsForBatchGeneration,
  resolveBroadUiGenerationMode,
  resolveBundleGenerationBatches,
  resolveOllamaBroadUiGenerationRouting,
  resolveOllamaLocalBundleRouting,
  shouldUseCloudBundleBatching,
  shouldUseRawSingleFileSequence,
  splitPathsIntoOllamaBatches,
  willUseOllamaForBroadUiGeneration,
} from '@/lib/agent/ollama-bundle-routing'

const paths = (n: number) =>
  Array.from({ length: n }, (_, i) => `src/components/File${i + 1}.tsx`)

describe('broad-ui generation mode', () => {
  it('uses raw_single_file_sequence for <=3 files', () => {
    expect(resolveBroadUiGenerationMode(2)).toBe('raw_single_file_sequence')
    expect(resolveBroadUiGenerationMode(3)).toBe('raw_single_file_sequence')
    expect(shouldUseRawSingleFileSequence(2)).toBe(true)
  })

  it('uses small_batched_bundle for 4-5 files', () => {
    expect(resolveBroadUiGenerationMode(4)).toBe('small_batched_bundle')
    expect(resolveBroadUiGenerationMode(5)).toBe('small_batched_bundle')
  })

  it('uses batched_bundle for 6+ files', () => {
    expect(resolveBroadUiGenerationMode(6)).toBe('batched_bundle')
    expect(resolveBroadUiGenerationMode(11)).toBe('batched_bundle')
  })

  it('requires cloud batching when more than 3 files', () => {
    expect(shouldUseCloudBundleBatching(3)).toBe(false)
    expect(shouldUseCloudBundleBatching(4)).toBe(true)
    expect(shouldUseCloudBundleBatching(11)).toBe(true)
  })
})

describe('resolveBundleGenerationBatches', () => {
  it('chunks 11 files into batches of at most 3 with shell last', () => {
    const paths = [
      'src/types/index.ts',
      'src/lib/auth.ts',
      'src/lib/csv.ts',
      'src/lib/api.ts',
      'src/components/EntryForm.tsx',
      'src/components/ItemTable.tsx',
      'src/components/SummaryPanel.tsx',
      'src/components/DetailPanel.tsx',
      'src/components/AuthScreen.tsx',
      'src/App.tsx',
      'src/index.css',
    ]
    const plan = resolveBundleGenerationBatches(11, paths)
    expect(plan.batches.length).toBe(4)
    expect(plan.batches.every((b) => b.length <= BUNDLE_MAX_FILES_PER_REQUEST)).toBe(
      true
    )
    const last = plan.batches[plan.batches.length - 1]!
    expect(last).toContain('src/App.tsx')
    expect(last).toContain('src/index.css')
  })

  it('batchesForPaths returns only batches with missing files', () => {
    const batches = [
      ['a.ts', 'b.ts'],
      ['c.ts', 'd.ts', 'e.ts'],
      ['f.ts'],
    ]
    expect(batchesForPaths(batches, ['c.ts', 'f.ts']).map((b) => b.join(','))).toEqual([
      'c.ts',
      'f.ts',
    ])
  })

  it('orderPathsForBatchGeneration puts shell files last', () => {
    const ordered = orderPathsForBatchGeneration([
      'src/App.tsx',
      'src/lib/api.ts',
      'src/index.css',
    ])
    expect(ordered).toEqual(['src/lib/api.ts', 'src/App.tsx', 'src/index.css'])
  })
})

describe('ollama-bundle-routing', () => {
  it('uses sequential raw per-file for Ollama with <=3 files', () => {
    const p = ['src/App.tsx', 'src/index.css']
    const r = resolveOllamaBroadUiGenerationRouting(
      { ...DEFAULT_SETTINGS, forceLocalGeneration: true },
      2,
      p,
      { scaffoldMode: true }
    )
    expect(r.avoidOneShot).toBe(true)
    expect(r.mode).toBe('sequential')
    expect(r.batchSize).toBe(1)
    expect(r.batches).toEqual([['src/App.tsx'], ['src/index.css']])
    expect(shouldUseRawSingleFileSequence(2)).toBe(true)
    expect(2).toBeLessThanOrEqual(RAW_SINGLE_FILE_SEQUENCE_MAX_FILES)
  })

  it('splits 6 files into 2 batches for Ollama', () => {
    const p = paths(6)
    const r = resolveOllamaBroadUiGenerationRouting(
      { ...DEFAULT_SETTINGS, forceLocalGeneration: true },
      6,
      p,
      { scaffoldMode: true }
    )
    expect(r.avoidOneShot).toBe(true)
    expect(r.mode).toBe('batch')
    expect(r.batchSize).toBe(3)
    expect(r.batches.length).toBe(2)
    expect(r.batches[0].length + r.batches[1].length).toBe(6)
  })

  it('uses batchSize 3 for 7+ files on Ollama', () => {
    const p = paths(8)
    const r = resolveOllamaBroadUiGenerationRouting(
      { ...DEFAULT_SETTINGS, forceLocalGeneration: true },
      8,
      p,
      { scaffoldMode: true }
    )
    expect(r.avoidOneShot).toBe(true)
    expect(r.mode).toBe('batch')
    expect(r.batchSize).toBe(BUNDLE_MAX_FILES_PER_REQUEST)
    expect(r.batches.length).toBe(3)
    expect(r.batches.every((b) => b.length <= BUNDLE_MAX_FILES_PER_REQUEST)).toBe(true)
  })

  it('cloud-preferred 8-file plans use batched bundles not one-shot', () => {
    const p = paths(8)
    const settings = {
      ...DEFAULT_SETTINGS,
      forceLocalGeneration: false,
      aiProvider: 'gemini' as const,
      geminiApiKey: 'test-key',
      cloudBoostDisabled: false,
    }
    expect(willUseOllamaForBroadUiGeneration(settings, true)).toBe(false)
    const r = resolveOllamaBroadUiGenerationRouting(settings, 8, p, { scaffoldMode: true })
    expect(r.avoidOneShot).toBe(true)
    expect(r.batches.length).toBeGreaterThan(1)
    expect(r.batches.flat().length).toBe(8)
    expect(resolveBroadUiGenerationMode(8)).toBe('batched_bundle')
  })

  it('splitPathsIntoOllamaBatches chunks by 3 for large sets', () => {
    const p = paths(8)
    const batches = splitPathsIntoOllamaBatches(p, 'batch')
    expect(batches.map((b) => b.length)).toEqual([3, 3, 2])
  })

  it('resolveOllamaLocalBundleRouting batches 11 files regardless of cloud primary', () => {
    const p = paths(11)
    const r = resolveOllamaLocalBundleRouting(11, p)
    expect(r.avoidOneShot).toBe(true)
    expect(r.mode).toBe('batch')
    expect(r.batchSize).toBe(BUNDLE_MAX_FILES_PER_REQUEST)
    expect(r.batches.length).toBe(4)
    expect(r.batches.map((b) => b.length)).toEqual([3, 3, 3, 2])
  })
})
