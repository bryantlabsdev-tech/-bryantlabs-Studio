import { describe, expect, it } from 'vitest'
import {
  BUNDLE_PARSE_NO_FILES,
  classifyBundleParseFailureReason,
  collectBundleJsonParseAttempts,
  extractBalancedJsonSlice,
  formatBundleParseDiagnosticLog,
  collectBundleParseDiagnostics,
  JSON_TRUNCATED_CODE,
  matchPlannedBundlePath,
  parseMultiFileBundleResponse,
  repairAndParseMultiFileBundleResponse,
} from '@/lib/agent/multi-file-bundle-parse'

describe('parseMultiFileBundleResponse', () => {
  it('parses JSON files array', () => {
    const raw = JSON.stringify({
      files: [
        { path: 'src/App.tsx', content: 'export default function App() { return <div /> }\n' },
        { path: 'src/index.css', content: 'body { margin: 0; }\n' },
      ],
    })
    const result = parseMultiFileBundleResponse(raw, ['src/App.tsx', 'src/index.css'])
    expect(result.ok).toBe(true)
    expect(result.files).toHaveLength(2)
    expect(result.files[0]?.path).toBe('src/App.tsx')
  })

  it('rejects paths outside plan', () => {
    const raw = JSON.stringify({
      files: [{ path: 'src/Other.tsx', content: 'export {}\n' }],
    })
    const result = parseMultiFileBundleResponse(raw, ['src/App.tsx'])
    expect(result.ok).toBe(false)
  })
})

describe('collectBundleJsonParseAttempts', () => {
  it('direct-parses response that starts with { "files": [...] }', () => {
    const raw = JSON.stringify({
      files: [{ path: 'src/App.tsx', content: 'export default function App() { return null }\n' }],
    })
    const { attempts, direct } = collectBundleJsonParseAttempts(raw)
    expect(direct.attempted).toBe(true)
    expect(direct.passed).toBe(true)
    expect(direct.extracted?.length).toBeGreaterThan(0)
    expect(attempts.length).toBeGreaterThan(0)
  })

  it('direct-parses raw array of file objects', () => {
    const raw = JSON.stringify([
      { path: 'src/App.tsx', content: 'export default function App() { return null }\n' },
    ])
    const { direct } = collectBundleJsonParseAttempts(raw)
    expect(direct.attempted).toBe(true)
    expect(direct.passed).toBe(true)
  })

  it('extracts JSON from markdown fences when not starting with brace', () => {
    const inner = JSON.stringify({
      files: [{ path: 'src/App.tsx', content: 'export default function App() { return null }\n' }],
    })
    const raw = 'Here is the bundle:\n```json\n' + inner + '\n```'
    const { attempts, direct } = collectBundleJsonParseAttempts(raw)
    expect(direct.attempted).toBe(false)
    expect(attempts.length).toBeGreaterThan(0)
  })

  it('extracts JSON object from surrounding prose', () => {
    const inner = JSON.stringify({
      files: [{ path: 'src/App.tsx', content: 'export default function App() { return null }\n' }],
    })
    const raw = `Sure — here is the app:\n${inner}\nLet me know if you need changes.`
    const { attempts } = collectBundleJsonParseAttempts(raw)
    expect(attempts.length).toBeGreaterThan(0)
    expect(attempts[0]?.extracted).toContain('"files"')
  })
})

describe('repairAndParseMultiFileBundleResponse', () => {
  const planned = ['src/App.tsx', 'src/components/Panel.tsx']

  it('parses leading JSON object with files key and sets extractedJsonChars', () => {
    const raw = `{ "files": [ { "path": "src/App.tsx", "content": "export default function App() { return null }\\n" } ] }`
    const result = repairAndParseMultiFileBundleResponse(raw, ['src/App.tsx'])
    expect(result.ok).toBe(true)
    expect(result.diagnostics.directJsonParseAttempted).toBe(true)
    expect(result.diagnostics.directJsonParsePassed).toBe(true)
    expect(result.diagnostics.extractedJsonChars).toBeGreaterThan(0)
  })

  it('extracts JSON from markdown fences', () => {
    const inner = JSON.stringify({
      files: [{ path: 'src/App.tsx', content: 'export default function App() { return null }\n' }],
    })
    const raw = 'Here is the bundle:\n```json\n' + inner + '\n```'
    const result = repairAndParseMultiFileBundleResponse(raw, ['src/App.tsx'])
    expect(result.ok).toBe(true)
    expect(result.diagnostics.containsJsonFence).toBe(true)
    expect(result.diagnostics.extractedJsonChars).toBeGreaterThan(0)
  })

  it('parses raw array of file objects', () => {
    const raw = JSON.stringify([
      { path: 'src/App.tsx', content: 'export default function App() { return null }\n' },
    ])
    const result = repairAndParseMultiFileBundleResponse(raw, ['src/App.tsx'])
    expect(result.ok).toBe(true)
    expect(result.files).toHaveLength(1)
  })

  it('matches filename to planned path', () => {
    expect(matchPlannedBundlePath('Panel.tsx', planned)).toBe('src/components/Panel.tsx')
    const raw = JSON.stringify({
      files: [{ filename: 'Panel.tsx', content: '.panel { padding: 1rem; }\n' }],
    })
    const result = repairAndParseMultiFileBundleResponse(raw, planned)
    expect(result.ok).toBe(true)
    expect(result.files[0]?.path).toBe('src/components/Panel.tsx')
  })

  it('returns bundle_parse_no_files when repair cannot extract files', () => {
    const result = repairAndParseMultiFileBundleResponse('not json at all', planned)
    expect(result.ok).toBe(false)
    expect(result.errors).toContain(BUNDLE_PARSE_NO_FILES)
    expect(result.diagnostics.rawResponseChars).toBeGreaterThan(0)
  })

  it('uses balanced extraction for prose-wrapped JSON', () => {
    const inner = JSON.stringify({
      files: [{ path: 'src/App.tsx', content: 'export default function App() { return null }\n' }],
    })
    const balanced = extractBalancedJsonSlice(inner, inner.indexOf('{'))
    expect(balanced).toBe(inner)
    const result = repairAndParseMultiFileBundleResponse(`Output:\n${inner}`, ['src/App.tsx'])
    expect(result.ok).toBe(true)
    expect(result.diagnostics.extractedJsonChars).toBeGreaterThan(0)
  })
})

describe('classifyBundleParseFailureReason', () => {
  it('returns json_truncated for unterminated JSON parse errors', () => {
    const result = repairAndParseMultiFileBundleResponse(
      '{ "files": [ { "path": "src/App.tsx", "content": "export default',
      ['src/App.tsx']
    )
    expect(result.ok).toBe(false)
    expect(classifyBundleParseFailureReason(result)).toBe(JSON_TRUNCATED_CODE)
    expect(classifyBundleParseFailureReason(result)).not.toBe(BUNDLE_PARSE_NO_FILES)
  })
})

describe('formatBundleParseDiagnosticLog', () => {
  it('includes direct parse diagnostic fields', () => {
    const line = formatBundleParseDiagnosticLog(
      collectBundleParseDiagnostics('{"files":[]}', {
        extractedJson: '{"files":[]}',
        directJsonParseAttempted: true,
        directJsonParsePassed: true,
      })
    )
    expect(line).toContain('directJsonParseAttempted=true')
    expect(line).toContain('directJsonParsePassed=true')
    expect(line).toContain('extractedJsonChars=')
  })
})
