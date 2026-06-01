/** Cursor-like IDE panel sizing — viewport-relative on desktop. */

export const DESKTOP_LAYOUT_MIN_WIDTH = 768

export function getViewportWidth(): number {
  if (typeof window === 'undefined') return 1280
  return window.innerWidth
}

export function getViewportHeight(): number {
  if (typeof window === 'undefined') return 800
  return window.innerHeight
}

export function isDesktopLayout(): boolean {
  return getViewportWidth() >= DESKTOP_LAYOUT_MIN_WIDTH
}

export function computeAgentPanelBounds(viewportWidth: number, desktop: boolean) {
  const w = viewportWidth
  if (!desktop) {
    const min = 260
    const max = Math.max(min, w - 100)
    return { min, max, default: Math.min(320, Math.round(w * 0.88)) }
  }
  const min = Math.max(260, Math.round(w * 0.18))
  const max = Math.max(min + 40, Math.round(w * 0.45))
  const defaultWidth = Math.round(w * 0.28)
  return {
    min,
    max,
    default: Math.max(min, Math.min(max, defaultWidth)),
  }
}

export function getAgentPanelBounds() {
  return computeAgentPanelBounds(getViewportWidth(), isDesktopLayout())
}

export function clampAgentPanelWidth(width: number): number {
  const { min, max } = getAgentPanelBounds()
  return Math.max(min, Math.min(max, width))
}

export function getRightPanelBounds() {
  return { min: 220, max: 320, default: 248 }
}

export function clampRightPanelWidth(width: number): number {
  const { min, max } = getRightPanelBounds()
  return Math.max(min, Math.min(max, width))
}

export function getBottomPanelBounds() {
  const h = getViewportHeight()
  if (!isDesktopLayout()) {
    return { min: 120, max: Math.round(h * 0.4), default: 160 }
  }
  return {
    min: Math.round(h * 0.2),
    max: Math.round(h * 0.35),
    default: Math.round(h * 0.26),
  }
}

export function clampBottomPanelHeight(height: number): number {
  const { min, max } = getBottomPanelBounds()
  return Math.max(min, Math.min(max, height))
}

const CONVO_HEIGHT_KEY = 'bl-composer-conversation-height'
const DEFAULT_CONVO_HEIGHT = 128

export function loadComposerConversationHeight(): number {
  try {
    const n = Number(localStorage.getItem(CONVO_HEIGHT_KEY))
    if (Number.isFinite(n)) return clampComposerConversationHeight(n)
  } catch {
    /* ignore */
  }
  return DEFAULT_CONVO_HEIGHT
}

export function persistComposerConversationHeight(height: number): void {
  try {
    localStorage.setItem(CONVO_HEIGHT_KEY, String(height))
  } catch {
    /* ignore */
  }
}

/** Conversation block inside the agent column (px). */
export function clampComposerConversationHeight(height: number): number {
  const min = 72
  const max = Math.max(160, Math.round(getViewportHeight() * 0.42))
  return Math.max(min, Math.min(max, height))
}
