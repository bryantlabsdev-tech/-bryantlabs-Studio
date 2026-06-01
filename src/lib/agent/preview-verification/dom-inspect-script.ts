/**
 * Script executed inside the preview page (webview or hidden BrowserWindow).
 * Must be self-contained — no imports.
 */
export const PREVIEW_DOM_INSPECT_SCRIPT = `
(function () {
  try {
    function rect(el) {
      var r = el.getBoundingClientRect()
      return { width: r.width, height: r.height, top: r.top, left: r.left }
    }
    function probeEl(selector) {
      var el = document.querySelector(selector)
      if (!el) {
        return { selector: selector, exists: false, error: 'null_element' }
      }
      try {
        var r = el.getBoundingClientRect()
        var cs = window.getComputedStyle(el)
        return {
          selector: selector,
          exists: true,
          rect: { width: r.width, height: r.height, top: r.top, left: r.left },
          display: cs.display,
          justifyContent: cs.justifyContent,
          alignItems: cs.alignItems,
          gridTemplateColumns: cs.gridTemplateColumns || '',
          minHeight: cs.minHeight,
          height: cs.height,
        }
      } catch (err) {
        return {
          selector: selector,
          exists: true,
          error: err && err.message ? err.message : 'evaluate_failed',
        }
      }
    }
    function numPx(v) {
      var n = parseFloat(String(v || ''))
      return isFinite(n) ? n : 0
    }
    function countGridColumns(template) {
      var t = String(template || '').trim().toLowerCase()
      if (!t || t === 'none') return 0
      var m = t.match(/repeat\\s*\\(\\s*(\\d+)/)
      if (m && m[1]) return parseInt(m[1], 10) || 0
      return t.split(/\\s+/).filter(function (p) { return p && p !== 'none' }).length
    }
    function hasMediaQueryInDocument() {
      try {
        for (var i = 0; i < document.styleSheets.length; i++) {
          var sheet = document.styleSheets[i]
          var rules = sheet.cssRules || sheet.rules
          if (!rules) continue
          for (var j = 0; j < rules.length; j++) {
            if (rules[j].type === CSSRule.MEDIA_RULE) return true
          }
        }
      } catch (e) { /* cross-origin stylesheet */ }
      return false
    }

    var buttons = Array.from(document.querySelectorAll('button')).map(function (b) {
      return {
        text: (b.textContent || '').trim().slice(0, 48),
        ariaLabel: b.getAttribute('aria-label') || undefined,
      }
    })
    var inputs = Array.from(document.querySelectorAll('input')).map(function (i) {
      return {
        placeholder: i.getAttribute('placeholder') || undefined,
        ariaLabel: i.getAttribute('aria-label') || undefined,
        value: i.value || undefined,
        type: i.getAttribute('type') || undefined,
      }
    })
    var classCounts = {}
    for (var el of document.querySelectorAll('[class]')) {
      for (var c of el.classList) {
        if (c.indexOf('calc-') === 0) classCounts[c] = (classCounts[c] || 0) + 1
      }
    }

    function flexCentered(cs) {
      if (!cs) return false
      var d = String(cs.display || '').toLowerCase()
      if (d.indexOf('flex') < 0) return false
      var jc = String(cs.justifyContent || '').toLowerCase()
      var ai = String(cs.alignItems || '').toLowerCase()
      var jcOk = jc.indexOf('center') >= 0 || jc === 'space-around' || jc === 'space-evenly'
      var aiOk = ai.indexOf('center') >= 0
      return jcOk && aiOk
    }
    function shellNearViewportCenter(el) {
      if (!el) return false
      var r = el.getBoundingClientRect()
      if (r.width < 80 || r.height < 80) return false
      var vw = window.innerWidth || document.documentElement.clientWidth
      var vh = window.innerHeight || document.documentElement.clientHeight
      var shellCx = r.left + r.width / 2
      var shellCy = r.top + r.height / 2
      var tolX = Math.max(24, vw * 0.12)
      var tolY = Math.max(24, vh * 0.12)
      return (
        Math.abs(shellCx - vw / 2) <= tolX &&
        Math.abs(shellCy - vh / 2) <= tolY
      )
    }

    var shell = document.querySelector('.calc-shell')
    var root = document.querySelector('.calc-root')
    var display = document.querySelector('.calc-display')
    var grid = document.querySelector('.calc-grid')
    var rootEl = document.getElementById('root')
    var body = document.body
    var shellParent = shell ? shell.parentElement : null
    var rootCs = root ? window.getComputedStyle(root) : null
    var bodyCs = body ? window.getComputedStyle(body) : null
    var rootIdCs = rootEl ? window.getComputedStyle(rootEl) : null
    var shellParentCs = shellParent ? window.getComputedStyle(shellParent) : null
    var metricsCollectionErrors = []
    var elementMetrics = {
      calcShell: probeEl('.calc-shell'),
      calcDisplay: probeEl('.calc-display'),
      calcGrid: probeEl('.calc-grid'),
      calcBtn: probeEl('.calc-grid .calc-btn'),
      body: probeEl('body'),
      root: probeEl('#root'),
    }
    for (var key in elementMetrics) {
      var p = elementMetrics[key]
      if (p && p.error) {
        metricsCollectionErrors.push({
          kind: p.error === 'null_element' ? 'null_element' : 'evaluate_failed',
          message: p.error,
          selector: p.selector,
        })
      }
    }

    var shellR = shell ? rect(shell) : { width: 0, height: 0, top: 0, left: 0 }
    var displayR = display ? rect(display) : { width: 0, height: 0, top: 0, left: 0 }
    var displayCs = display ? window.getComputedStyle(display) : null
    var gridCs = grid ? window.getComputedStyle(grid) : null
    var gridButtons = grid ? Array.from(grid.querySelectorAll('button')) : []
    var gridBtnCalc = gridButtons.filter(function (b) {
      return b.classList && b.classList.contains('calc-btn')
    }).length
    var sampleBtn = gridButtons[0] || document.querySelector('.calc-btn') || document.querySelector('button')
    var sampleR = sampleBtn ? rect(sampleBtn) : { width: 0, height: 0, top: 0, left: 0 }

    var centeringSource = 'none'
    if (shellNearViewportCenter(shell)) centeringSource = 'viewport'
    else if (flexCentered(rootIdCs)) centeringSource = '#root'
    else if (flexCentered(bodyCs)) centeringSource = 'body'
    else if (flexCentered(rootCs)) centeringSource = '.calc-root'
    else if (flexCentered(shellParentCs)) centeringSource = 'shell-parent'

    var layout = {
      hasCalcShell: !!shell,
      hasCalcDisplay: !!display,
      hasCalcGrid: !!grid,
      hasCalcRoot: !!root,
      shellWidth: shellR.width,
      shellHeight: shellR.height,
      displayWidth: displayR.width,
      displayHeight: displayR.height,
      displayFontSizePx: displayCs ? numPx(displayCs.fontSize) : 0,
      gridDisplay: gridCs ? gridCs.display : '',
      gridTemplateColumns: gridCs ? gridCs.gridTemplateColumns : '',
      gridColumnCount: gridCs ? countGridColumns(gridCs.gridTemplateColumns) : 0,
      rootDisplay: rootCs ? rootCs.display : '',
      rootJustifyContent: rootCs ? rootCs.justifyContent : '',
      rootAlignItems: rootCs ? rootCs.alignItems : '',
      bodyDisplay: bodyCs ? bodyCs.display : '',
      bodyJustifyContent: bodyCs ? bodyCs.justifyContent : '',
      bodyAlignItems: bodyCs ? bodyCs.alignItems : '',
      rootIdDisplay: rootIdCs ? rootIdCs.display : '',
      rootIdJustifyContent: rootIdCs ? rootIdCs.justifyContent : '',
      rootIdAlignItems: rootIdCs ? rootIdCs.alignItems : '',
      shellParentDisplay: shellParentCs ? shellParentCs.display : '',
      shellParentJustifyContent: shellParentCs ? shellParentCs.justifyContent : '',
      shellParentAlignItems: shellParentCs ? shellParentCs.alignItems : '',
      shellCenteredInViewport: shellNearViewportCenter(shell),
      centeringSource: centeringSource,
      buttonSampleWidth: sampleR.width,
      buttonSampleHeight: sampleR.height,
      buttonCountInGrid: gridButtons.length,
      gridButtonsWithCalcBtnClass: gridBtnCalc,
      gridButtonsAllCalcBtn: gridButtons.length > 0 && gridBtnCalc === gridButtons.length,
      hasMediaQueryRule: hasMediaQueryInDocument(),
    }

    var visibleText = Array.from(document.querySelectorAll('h1,h2,h3,[class*="display"],[aria-live]'))
      .map(function (el) { return (el.textContent || '').trim() })
      .filter(Boolean)
      .slice(0, 12)

    var interaction = {
      storageAvailable: typeof localStorage !== 'undefined',
      storageWriteOk: false,
      buttonPresent: buttons.length > 0,
      buttonClickResponsive: false,
      formPresent: !!document.querySelector('form'),
      reactRootPresent: !!(document.getElementById('root') || document.getElementById('app')),
      routeSignal: !!(location.hash || document.querySelector('[data-route], nav a, [role="navigation"]')),
    }
    try {
      localStorage.setItem('__blai_probe', '1')
      interaction.storageWriteOk = localStorage.getItem('__blai_probe') === '1'
      localStorage.removeItem('__blai_probe')
    } catch (probeErr) { interaction.storageWriteOk = false }
    var probeBtn = document.querySelector('button:not([disabled])')
    if (probeBtn) {
      var textBefore = (document.body && document.body.innerText) ? document.body.innerText.length : 0
      try {
        probeBtn.click()
        var textAfter = (document.body && document.body.innerText) ? document.body.innerText.length : 0
        interaction.buttonClickResponsive =
          textAfter !== textBefore ||
          document.querySelectorAll('button[aria-pressed], [data-active], .active').length > 0
      } catch (clickErr) {
        interaction.buttonClickResponsive = false
      }
    }

    return JSON.stringify({
      ok: true,
      visibleText: visibleText,
      buttons: buttons,
      inputs: inputs,
      classCounts: classCounts,
      layout: layout,
      elementMetrics: elementMetrics,
      metricsCollectionErrors: metricsCollectionErrors,
      interaction: interaction,
      url: location.href,
    })
  } catch (e) {
    return JSON.stringify({
      ok: false,
      visibleText: [],
      buttons: [],
      inputs: [],
      classCounts: {},
      layout: null,
      elementMetrics: null,
      metricsCollectionErrors: [
        {
          kind: 'evaluate_failed',
          message: e && e.message ? e.message : 'DOM inspect script failed',
        },
      ],
      unavailableReason: e && e.message ? e.message : 'DOM inspect script failed',
    })
  }
})()
`
