const { BrowserWindow } = require('electron')
const PREVIEW_DOM_INSPECT_SCRIPT = require('./preview-dom-inspect-script.cjs')

function parseInspectResult(raw, url) {
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch {
      return {
        ok: false,
        visibleText: [],
        buttons: [],
        inputs: [],
        classCounts: {},
        layout: null,
        url,
        unavailableReason: 'Invalid DOM inspect payload',
      }
    }
  }
  if (!data || typeof data !== 'object') {
    return {
      ok: false,
      visibleText: [],
      buttons: [],
      inputs: [],
      classCounts: {},
      layout: null,
      url,
      unavailableReason: 'Empty DOM inspect payload',
    }
  }
  return {
    ok: Boolean(data.ok),
    visibleText: data.visibleText ?? [],
    buttons: data.buttons ?? [],
    inputs: data.inputs ?? [],
    classCounts: data.classCounts ?? {},
    layout: data.layout ?? null,
    elementMetrics: data.elementMetrics ?? null,
    metricsCollectionError: data.metricsCollectionError,
    metricsCollectionErrors: data.metricsCollectionErrors,
    url: data.url ?? url,
    unavailableReason: data.unavailableReason,
    timestamp: Date.now(),
  }
}

/**
 * Load preview URL in a hidden window and snapshot DOM for outcome verification.
 */
async function inspectPreviewDomInHiddenWindow(url, timeoutMs = 12_000) {
  if (!url || !/^https?:\/\//i.test(url)) {
    return {
      ok: false,
      visibleText: [],
      buttons: [],
      inputs: [],
      classCounts: {},
      layout: null,
      url: url ?? null,
      unavailableReason: 'No valid preview URL for DOM inspection',
    }
  }

  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  })

  const destroy = () => {
    if (!win.isDestroyed()) win.destroy()
  }

  try {
    await Promise.race([
      new Promise((resolve, reject) => {
        const fail = (_e, code, desc) => {
          reject(new Error(desc || `Preview load failed (${code})`))
        }
        win.webContents.once('did-finish-load', resolve)
        win.webContents.once('did-fail-load', fail)
        void win.loadURL(url)
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('Preview DOM inspection timed out')), timeoutMs)
      ),
    ])

    await new Promise((r) => setTimeout(r, 700))

    const raw = await win.webContents.executeJavaScript(PREVIEW_DOM_INSPECT_SCRIPT, true)
    return parseInspectResult(raw, url)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Preview DOM inspection failed'
    const kind = /timed out/i.test(msg) ? 'timeout' : 'evaluate_failed'
    return {
      ok: false,
      visibleText: [],
      buttons: [],
      inputs: [],
      classCounts: {},
      layout: null,
      url,
      unavailableReason: msg,
      metricsCollectionErrors: [{ kind, message: msg }],
      timestamp: Date.now(),
    }
  } finally {
    destroy()
  }
}

module.exports = { inspectPreviewDomInHiddenWindow }
