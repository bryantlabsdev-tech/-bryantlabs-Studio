/** BryantLabs Agent UI (Vite) — not child project preview */
const BLAI_AGENT_DEV_PORT = 5173

/** Default port for child project Vite dev servers started by BLAI */
const CHILD_PREVIEW_DEFAULT_PORT = 4100

function childPreviewUrl(port = CHILD_PREVIEW_DEFAULT_PORT) {
  return `http://localhost:${port}`
}

module.exports = {
  BLAI_AGENT_DEV_PORT,
  CHILD_PREVIEW_DEFAULT_PORT,
  childPreviewUrl,
}
