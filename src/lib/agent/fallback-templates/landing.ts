/** Deterministic simple landing page template. */
export function buildLandingAppTsx(): string {
  return `export default function App() {
  return (
    <div className="landing-root">
      <header className="landing-hero">
        <p className="landing-eyebrow">Welcome</p>
        <h1>Build something great</h1>
        <p className="landing-lead">
          A clean starter landing page with a modern dark layout.
        </p>
        <button type="button" className="landing-cta">Get started</button>
      </header>
    </div>
  )
}
`
}

export function buildLandingIndexCss(): string {
  return `/* BLAI built-in landing template */
body { margin: 0; min-height: 100vh; font-family: system-ui, sans-serif; background: #06070a; color: #e8eaef; }
#root { min-height: 100vh; }
.landing-root { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 2rem; }
.landing-hero { max-width: 560px; text-align: center; }
.landing-eyebrow { text-transform: uppercase; letter-spacing: 0.12em; font-size: 0.75rem; color: #8b9cff; }
.landing-hero h1 { font-size: clamp(2rem, 6vw, 3rem); margin: 0.5rem 0; }
.landing-lead { color: #a0a8b8; line-height: 1.6; }
.landing-cta { margin-top: 1.5rem; padding: 0.85rem 1.5rem; border: none; border-radius: 0.5rem; background: #6c5ce7; color: white; font-size: 1rem; cursor: pointer; }
`
}
