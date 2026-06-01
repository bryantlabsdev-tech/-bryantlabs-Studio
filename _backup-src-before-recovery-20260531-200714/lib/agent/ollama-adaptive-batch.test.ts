import { describe, expect, it } from 'vitest'
import {
  chunkPathsByBatchSize,
  pathsNotYetApplied,
} from '@/lib/agent/ollama-bundle-routing'
import { OLLAMA_UNSTABLE_CODE, OLLAMA_UNSTABLE_SINGLE_FILE_CODE } from '@/lib/agent/provider-failure-classification'

describe('ollama adaptive batch helpers', () => {
  it('chunks remaining paths by adaptive batch size', () => {
    const paths = ['a', 'b', 'c', 'd', 'e']
    expect(chunkPathsByBatchSize(paths, 3).map((b) => b.length)).toEqual([3, 2])
    expect(chunkPathsByBatchSize(paths, 1).map((b) => b.length)).toEqual([1, 1, 1, 1, 1])
  })

  it('pathsNotYetApplied excludes applied', () => {
    expect(pathsNotYetApplied(['a', 'b', 'c'], ['b'])).toEqual(['a', 'c'])
  })
})

describe('ollama unstable single file code', () => {
  it('exports distinct terminal reason', () => {
    expect(OLLAMA_UNSTABLE_SINGLE_FILE_CODE).toBe('ollama_unstable_single_file')
    expect(OLLAMA_UNSTABLE_SINGLE_FILE_CODE).not.toBe(OLLAMA_UNSTABLE_CODE)
  })
})
