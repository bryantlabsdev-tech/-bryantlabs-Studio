/**
 * BryantLabs Agent is a fully local desktop app.
 * No BLAI cloud backend, no API keys, no remote project service.
 *
 * Network use is limited to:
 * - Local Ollama (default http://localhost:11434)
 * - Local dev preview (localhost ports)
 * - Optional npm registry when you run npm install
 */

/** When true, agent file writes and shell commands require Electron (no browser FSA fallback). */
export const LOCAL_FIRST_ENFORCED = true

/** Default Ollama endpoint — local only. */
export const LOCAL_OLLAMA_URL = 'http://localhost:11434'

/** Dexie database name (browser IndexedDB — still 100% on-device). */
export const LOCAL_DB_NAME = 'BryantLabsDevAssistant'
