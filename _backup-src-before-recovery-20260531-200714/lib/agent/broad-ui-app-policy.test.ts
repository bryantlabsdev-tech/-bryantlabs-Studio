import { describe, expect, it } from 'vitest'
import {
  isSimpleOrPlaceholderAppContent,
  shouldUseBroadUiFullContentPolicy,
} from '@/lib/agent/broad-ui-app-policy'

const SIMPLE = `import { useState } from 'react'
export default function App() {
  const [n, setN] = useState(0)
  return <button>{n}</button>
}
`

const COMPLEX = `import { BrowserRouter } from 'react-router-dom'
import { useReducer } from 'react'
export default function App() {
  const [s, d] = useReducer(() => ({}), {})
  return <BrowserRouter />
}
`

describe('broad-ui-app-policy', () => {
  it('detects simple vite starter as placeholder-eligible', () => {
    expect(isSimpleOrPlaceholderAppContent(SIMPLE)).toBe(true)
    expect(isSimpleOrPlaceholderAppContent(COMPLEX)).toBe(false)
  })

  it('enables broad full content for simple App + calculator objective', () => {
    expect(
      shouldUseBroadUiFullContentPolicy({
        path: 'src/App.tsx',
        objective: 'Create a production-quality calculator UI',
        beforeContent: SIMPLE,
      })
    ).toBe(true)
  })
})
