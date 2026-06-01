# BryantLabs Dev Assistant

Local-first AI coding assistant for BryantLabs projects. Runs **100% free on your Mac** via [Ollama](https://ollama.com) — no API keys, no cloud, no login.

Optimized for **MacBook Air M1 (8GB RAM)** with lightweight 3B models.

## Quick Start

### 1. Install Ollama (one time)

```bash
brew install ollama
ollama pull qwen2.5-coder:3b
ollama pull llama3.2:3b
ollama serve
```

Keep `ollama serve` running (or use the Ollama menu bar app).

### 2. Run the desktop app (recommended)

```bash
npm install
npm run electron:dev
```

This opens the **local-first** BryantLabs Agent window. There is **no BLAI cloud backend** — files, terminal, preview, and agent runs all use Electron + Ollama on your Mac.

Optional browser UI (limited — no autonomous agent):

```bash
npm run dev
```

### 3. Configure

1. **Ollama Setup** — verify connection and installed models
2. **Settings** — pick active / coding / general models
3. **Projects** — fill in context per app
4. **Repository** — select your local project folder and **Scan** (indexes code for AI search)
5. **Assistant** — use **Ask about Repo** mode or any mode (matching files are injected automatically)

## Models

| Model | Use |
|-------|-----|
| `qwen2.5-coder:3b` | Coding, debug, SQL, refactor (default) |
| `llama3.2:3b` | General chat, business, deployment |

## BryantLabs Agent (`/agent`)

Local Cursor-style agent (Ollama on `localhost:11434`, no API keys, no backend server):

- **Desktop required** for Run Agent, terminal, preview, and filesystem edits
- **Tool loop** (local only): `read_file`, `list_dir`, `grep`, `codebase_search`, `edit_file`, `run_terminal`, `run_tests`, `git_status`, `git_diff`, `read_diagnostics`, `done`
- **Semantic search** (after repo Scan): `ollama pull nomic-embed-text` — powers `codebase_search` and hybrid retrieval
- **Persistence**: IndexedDB (projects, runs, checkpoints, settings) on your machine
- **Offline mode** (Settings): skip `npm install` during agent runs; editor and preview still work

1. **Plan** — repo-aware implementation plan, files, risk levels  
2. **Approve plan** → **Generate patch** — structured JSON patches with diff preview  
3. **Apply patch** — writes to linked folder (File System Access API), local backup + **Undo**  
4. **Commands** — suggested `npm`/`git` commands (copy only, never auto-run)  
5. **Error fix loop** — paste terminal errors → plan → patch → apply  

Requires **Repository** folder linked + scanned first.

## Features

- **Project workspaces** — BryantLabs, TrackoraAI, TrackoraHQ, Ummah, etc.
- **Local repository index** — pick a folder, scan files (skips `node_modules`, `dist`, `.git`), keyword search, inject snippets into Ollama context
- **Ask about Repo** mode — answers grounded in your indexed codebase
- **AI chat** — 12 modes with project memory + repo context + mode-specific prompts
- **Prompt Generator** — Cursor Agent prompts
- **Code Helper** — explain, debug, improve, plan
- **IndexedDB** — persists projects, chats, settings; export/import JSON

## Connection status

- **Connected** — Ollama reachable at `http://localhost:11434`
- **Ollama not running** — run `ollama serve` in Terminal

## Mac desktop app (Electron)

BryantLabs Agent can run as a native Mac app from your **Applications** folder (same React/Vite UI, Ollama at `http://localhost:11434`, IndexedDB, repo folder picker).

### Desktop dev mode

```bash
npm install
npm run electron:dev
```

This starts the Vite dev server **and** opens an Electron window. Browser dev still works separately:

```bash
npm run dev
```

### Build the Mac app

```bash
npm install
npm run dist:mac
```

Or step by step:

```bash
npm run electron:build   # Vite production build with relative paths for Electron
electron-builder --mac   # same as dist:mac second step
```

**First build** downloads Electron (~150MB) and may take several minutes.

### Where install files are created

After `npm run dist:mac`, artifacts are in the **`release/`** folder:

| File | Purpose |
|------|---------|
| `release/BryantLabs Agent-{version}-arm64.dmg` | Drag-and-drop installer (Apple Silicon) |
| `release/BryantLabs Agent-{version}-arm64-mac.zip` | Zipped `.app` |
| `release/mac-arm64/BryantLabs Agent.app` | Built app bundle (before DMG) |

On Intel Macs, the filename may include `x64` instead of `arm64`.

### Install on your Mac

1. Run `npm run dist:mac`
2. Open `release/BryantLabs Agent-1.0.0-arm64.dmg` (version may differ)
3. Drag **BryantLabs Agent** into **Applications**
4. First launch: if macOS blocks the app (“unidentified developer”), open **System Settings → Privacy & Security → Open Anyway**, or right-click the app → **Open**
5. Start Ollama before using the app: `ollama serve`

Desktop app data (projects, chats, repo index) lives in the app’s **IndexedDB** profile, separate from the browser unless you use the same profile path.

### Desktop vs browser

| Feature | Browser (`npm run dev`) | Desktop (`npm run electron:dev`) |
|---------|-------------------------|----------------------------------|
| Ollama | `localhost:11434` | Same |
| IndexedDB | Yes | Yes |
| Repo folder picker | Chrome/Edge Directory Picker | Native folder dialog + path |
| Apply patches | Needs linked folder | Same |
| Built-in preview | Hidden | Preview tab (webview) |
| Dev server controls | Hidden | Start / Stop / Restart (`npm run dev`) |
| Integrated terminal | Hidden | xterm + pipe-based shell in repo folder |

### Using the IDE layout (desktop only)

Open **BryantLabs Agent** (`/agent`) in the desktop app.

1. **Link repo folder** — Settings tab → *Select folder…* (or Dev logs bar → *Link folder*). Required for terminal and dev server; separate from Repository index scan.
2. **Repository** — Still scan/index on the Repository page for AI context.
3. **Preview tab** — Child app preview defaults to `http://localhost:4100` (auto-increments if busy); edit URL, refresh, back/forward, open in Safari/Chrome.
4. **Dev logs tab** — Click **Start** to run `npm run dev` in the linked repo (confirmation required). Logs stream in the panel.
5. **Terminal tab** — Real shell in the repo folder; `npm install`, `git status`, etc. Destructive commands (`rm -rf`, `sudo`, …) require confirmation.
6. **Agent tab** — Plan → approve → generate patch → diff (right) → apply → undo (unchanged).

Nothing runs automatically: dev server, terminal commands, and patch apply all require explicit clicks.

**Terminal:** Uses a pipe-based shell (no `node-pty` / no native compile). Works well for `npm`, `git`, `npm run dev`, and builds. Full interactive PTY (e.g. `vim`, password prompts) may be added later via optional `node-pty` — not required for install or `dist:mac`.

### Rebuild Mac app after changes

```bash
npm run dist:mac
```

Install from `release/BryantLabs Agent-1.0.0-arm64.dmg` as above.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Browser development server (unchanged) |
| `npm run build` | Web production build |
| `npm run preview` | Preview web production build |
| `npm run electron:dev` | Desktop dev — Vite + Electron window (IDE layout) |
| `npm run electron:build` | Build web assets for Electron (`base: ./`) |
| `npm run electron:build:mac` | Build assets + run electron-builder (no DMG only if you pass flags) |
| `npm run dist:mac` | Full macOS DMG + `.app` in `release/` |

## Tech Stack

- Vite + React 19 + TypeScript
- Electron + electron-builder (macOS desktop)
- Tailwind CSS v4
- Dexie (IndexedDB)
- Zustand
- React Router
- Ollama local API

## Repository index

- **Select folder** — Chrome/Edge use the Directory Picker (persisted for rescan); other browsers use folder upload
- **Ignores** — `node_modules`, `dist`, `.git`, `.next`, `build`, `coverage`, binaries, lockfiles
- **Search** — keyword match on paths + file contents before each AI reply
- **Coming soon** — semantic embeddings search

Export/import JSON includes the file index (not folder handles — re-select folder after import to rescan).

## Privacy

No login. No backend. Code stays on your Mac. AI runs locally via Ollama.

## License

Private — BryantLabs internal use.
