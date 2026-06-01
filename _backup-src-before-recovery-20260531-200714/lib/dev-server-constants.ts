/** BryantLabs Agent UI dev server (Electron loads this in dev). Not child project preview. */
export const BLAI_AGENT_DEV_URL = 'http://localhost:5173'

export const BLAI_AGENT_DEV_PORT = 5173

/**
 * Default port for child project Vite/preview dev servers started by BLAI.
 * Auto-increments (4101, 4102, …) when occupied — see electron/dev-server.cjs.
 */
export const CHILD_PREVIEW_DEFAULT_PORT = 4100

export function childPreviewUrl(port: number = CHILD_PREVIEW_DEFAULT_PORT): string {
  return `http://localhost:${port}`
}

/** Poll interval for child preview health checks (ms). */
export const CHILD_PREVIEW_HEALTH_MS = 3500
