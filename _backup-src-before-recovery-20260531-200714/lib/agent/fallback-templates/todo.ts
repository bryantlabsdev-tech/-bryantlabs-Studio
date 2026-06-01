/** Deterministic todo app template. */
export function buildTodoAppTsx(): string {
  return `import { useState } from 'react'

type Todo = { id: number; text: string; done: boolean }

export default function App() {
  const [items, setItems] = useState<Todo[]>([])
  const [draft, setDraft] = useState('')

  const add = () => {
    const text = draft.trim()
    if (!text) return
    setItems((prev) => [...prev, { id: Date.now(), text, done: false }])
    setDraft('')
  }

  const toggle = (id: number) => {
    setItems((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))
  }

  const remove = (id: number) => {
    setItems((prev) => prev.filter((t) => t.id !== id))
  }

  return (
    <div className="todo-root">
      <div className="todo-shell">
        <h1>Todo</h1>
        <div className="todo-input-row">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="Add a task…"
            aria-label="New task"
          />
          <button type="button" onClick={add}>Add</button>
        </div>
        <ul className="todo-list">
          {items.map((t) => (
            <li key={t.id} className={t.done ? 'done' : ''}>
              <label>
                <input type="checkbox" checked={t.done} onChange={() => toggle(t.id)} />
                <span>{t.text}</span>
              </label>
              <button type="button" onClick={() => remove(t.id)} aria-label="Delete">
                ×
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
`
}

export function buildTodoIndexCss(): string {
  return `/* BLAI built-in todo template */
body { margin: 0; min-height: 100vh; font-family: system-ui, sans-serif; background: #0a0b10; color: #e8eaef; }
#root { min-height: 100vh; }
.todo-root { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1.5rem; }
.todo-shell { width: min(100%, 420px); background: #12141c; border: 1px solid #2a2f3d; border-radius: 1rem; padding: 1.25rem; }
.todo-input-row { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
.todo-input-row input { flex: 1; padding: 0.6rem 0.75rem; border-radius: 0.5rem; border: 1px solid #2a2f3d; background: #0a0b10; color: inherit; }
.todo-input-row button { padding: 0.6rem 1rem; border-radius: 0.5rem; border: none; background: #6c5ce7; color: white; cursor: pointer; }
.todo-list { list-style: none; margin: 0; padding: 0; }
.todo-list li { display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid #1a1d28; }
.todo-list li.done span { text-decoration: line-through; opacity: 0.55; }
.todo-list button { background: transparent; border: none; color: #f5a623; font-size: 1.25rem; cursor: pointer; }
`
}
