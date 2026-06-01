const fs = require('fs')
const path = require('path')
const { runLoginShellCommand } = require('./node-tools.cjs')

function getBlaiSourceRoot() {
  return path.join(__dirname, '..')
}

function formatErrorLog(parsed, extra = {}) {
  const parts = [
    'internal_agent_source_error=true',
    parsed.missingExport ? `missingExport=${parsed.missingExport}` : null,
    parsed.modulePath ? `modulePath=${parsed.modulePath}` : null,
    parsed.importingFile ? `importingFile=${parsed.importingFile}` : null,
  ]
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined) parts.push(`${k}=${v}`)
  }
  return parts.filter(Boolean).join(' ')
}

function formatFailureMessage(parsed, repairSummary) {
  return [
    'BLAI internal source error (agent code, not your app).',
    formatErrorLog(parsed),
    repairSummary,
    'Restart npm run electron:dev after the patch is applied so Vite reloads modules.',
  ].join('\n')
}

function normalizeModulePath(raw) {
  let p = String(raw).trim().replace(/\\/g, '/')
  if (p.startsWith('@/')) p = `src/${p.slice(2)}`
  if (p.startsWith('/src/')) p = p.slice(1)
  if (!p.startsWith('src/')) {
    const idx = p.indexOf('src/lib/agent/')
    if (idx >= 0) p = p.slice(idx)
  }
  if (!p.endsWith('.ts') && !p.endsWith('.tsx')) {
    if (!p.endsWith('/')) p += '.ts'
  }
  return p
}

function exportDefinesSymbol(line, symbol) {
  if (new RegExp(`export\\s+const\\s+${symbol}\\b`).test(line)) return true
  if (new RegExp(`export\\s+function\\s+${symbol}\\b`).test(line)) return true
  if (new RegExp(`export\\s+\\{[^}]*\\b${symbol}\\b`).test(line)) return true
  if (new RegExp(`export\\s+type\\s+${symbol}\\b`).test(line)) return true
  return false
}

function modulePathToImportSpecifier(modulePath) {
  const withoutSrc = modulePath.replace(/^src\//, '').replace(/\.tsx?$/, '')
  return `@/${withoutSrc}`
}

function fixImportSource(content, symbol, wrongSpec, rightSpec) {
  const escaped = wrongSpec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(
    `(import\\s*\\{[^}]*\\b${symbol}\\b[^}]*\\}\\s*from\\s*['"])${escaped}(['"])`,
    'g'
  )
  return content.replace(re, `$1${rightSpec}$2`)
}

async function runRipgrep(root, pattern, glob) {
  const cmd = `rg --no-heading --line-number -g '${glob}' '${pattern.replace(/'/g, "'\\''")}' src/lib/agent`
  const res = await runLoginShellCommand(cmd, { cwd: root, timeoutMs: 30_000 })
  if (!res.ok && !res.output) return []
  return (res.output ?? '')
    .split('\n')
    .filter(Boolean)
    .map((row) => {
      const m = row.match(/^([^:]+):(\d+):(.*)$/)
      if (!m) return null
      const abs = m[1]
      const rel = abs.includes(root) ? abs.slice(root.length + 1).replace(/\\/g, '/') : abs
      return { file: rel.replace(/^\//, ''), line: m[3] ?? '' }
    })
    .filter(Boolean)
}

function readAgentSourceFile(root, relPath) {
  const abs = path.join(root, relPath)
  try {
    return fs.readFileSync(abs, 'utf8')
  } catch {
    return null
  }
}

function writeAgentSourceFile(root, relPath, content) {
  const abs = path.join(root, relPath)
  try {
    fs.writeFileSync(abs, content, 'utf8')
    return true
  } catch {
    return false
  }
}

async function findSymbolDefinitionFile(root, symbol) {
  const hits = await runRipgrep(root, `export.*\\b${symbol}\\b`, '*.ts')
  for (const hit of hits) {
    if (exportDefinesSymbol(hit.line, symbol)) return hit.file
  }
  return null
}

async function findWrongImportFiles(root, symbol, wrongModulePath) {
  const wrongBase = wrongModulePath.replace(/^src\//, '').replace(/\.ts$/, '')
  const importPattern = `from ['"]@/${wrongBase}['"]`
  const hits = await runRipgrep(root, importPattern, '*.ts')
  const files = []
  for (const hit of hits) {
    const content = readAgentSourceFile(root, hit.file)
    if (!content) continue
    if (
      new RegExp(`import\\s*\\{[^}]*\\b${symbol}\\b[^}]*\\}\\s*from`).test(content) &&
      !files.includes(hit.file)
    ) {
      files.push(hit.file)
    }
  }
  return files
}

function tryReExportInModule(root, modulePath, symbol, defPath) {
  const content = readAgentSourceFile(root, modulePath)
  if (!content) return false
  if (exportDefinesSymbol(content, symbol)) return true
  if (content.includes(`export { ${symbol}`)) return true
  const defSpec = modulePathToImportSpecifier(defPath)
  const insert = `export { ${symbol} } from '${defSpec}'\n`
  return writeAgentSourceFile(root, modulePath, insert + content)
}

async function runBlaiRepoValidation(root) {
  const build = await runLoginShellCommand('npm run build', { cwd: root, timeoutMs: 120_000 })
  if (build.ok) return true
  const tsc = await runLoginShellCommand('npx tsc -b --pretty false', {
    cwd: root,
    timeoutMs: 90_000,
  })
  return !!tsc.ok
}

/**
 * @param {import('../src/lib/agent/internal-agent-source-error').ParsedInternalAgentSourceError} parsed
 */
async function attemptAgentSelfRepair(parsed) {
  const logs = []
  const emit = (line) => logs.push(line)

  emit(formatErrorLog(parsed, { selfRepairStarted: true }))

  const root = getBlaiSourceRoot()
  const symbol = parsed.missingExport
  const modulePath = parsed.modulePath
    ? normalizeModulePath(parsed.modulePath)
    : undefined

  if (!symbol || !modulePath) {
    const userMessage = formatFailureMessage(
      parsed,
      'Could not parse missing export or module path — manual fix required.'
    )
    emit('selfRepairPatchApplied=false')
    return {
      ok: false,
      patchApplied: false,
      validationPassed: false,
      logs,
      userMessage,
    }
  }

  const defPath = await findSymbolDefinitionFile(root, symbol)
  if (!defPath) {
    const userMessage = formatFailureMessage(
      parsed,
      `Symbol ${symbol} not found under src/lib/agent — search the repo and add the export or fix the import.`
    )
    emit('selfRepairPatchApplied=false')
    return {
      ok: false,
      patchApplied: false,
      validationPassed: false,
      logs,
      userMessage,
    }
  }

  emit(`selfRepairFoundDefinition=${defPath}`)

  const wrongSpec = modulePathToImportSpecifier(modulePath)
  const rightSpec = modulePathToImportSpecifier(defPath)
  let patchApplied = false
  let patchDescription = ''

  if (defPath !== modulePath) {
    const importers = await findWrongImportFiles(root, symbol, modulePath)
    for (const file of importers) {
      const content = readAgentSourceFile(root, file)
      if (!content) continue
      const next = fixImportSource(content, symbol, wrongSpec, rightSpec)
      if (next !== content && writeAgentSourceFile(root, file, next)) {
        patchApplied = true
        patchDescription = `Updated import in ${file}: ${wrongSpec} → ${rightSpec}`
        emit(`selfRepairFixedImport file=${file}`)
      }
    }
    if (!patchApplied && tryReExportInModule(root, modulePath, symbol, defPath)) {
      patchApplied = true
      patchDescription = `Re-exported ${symbol} from ${rightSpec} in ${modulePath}`
      emit(`selfRepairReExport file=${modulePath}`)
    }
  } else {
    emit('selfRepairDefinitionInTargetModule=true')
    patchDescription = `Symbol defined in ${modulePath}`
  }

  emit(`selfRepairPatchApplied=${patchApplied}`)
  emit(`selfRepairApplied=${patchApplied}`)

  let validationPassed = false
  if (patchApplied) {
    validationPassed = await runBlaiRepoValidation(root)
    emit(`selfRepairValidationPassed=${validationPassed}`)
    emit(`selfRepairVerified=${validationPassed}`)
  }

  const repairSummary = patchApplied
    ? `${patchDescription}. Validation: ${validationPassed ? 'passed' : 'skipped or failed — verify with npm run build'}.`
    : 'No automatic patch applied.'

  const userMessage = formatFailureMessage(parsed, repairSummary)

  return {
    ok: patchApplied && validationPassed,
    patchApplied,
    validationPassed,
    logs,
    userMessage,
    patchDescription,
  }
}

function registerAgentSelfRepairIpc(ipcMain) {
  ipcMain.handle('agent:attempt-self-repair', async (_e, parsed) => {
    if (!parsed || typeof parsed !== 'object') {
      return {
        ok: false,
        patchApplied: false,
        validationPassed: false,
        logs: ['selfRepairPatchApplied=false'],
        userMessage: 'Invalid self-repair payload.',
      }
    }
    try {
      return await attemptAgentSelfRepair(parsed)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Self-repair failed'
      return {
        ok: false,
        patchApplied: false,
        validationPassed: false,
        logs: [`selfRepairError=${msg}`],
        userMessage: `BLAI internal self-repair failed: ${msg}`,
      }
    }
  })
}

module.exports = {
  registerAgentSelfRepairIpc,
  attemptAgentSelfRepair,
  getBlaiSourceRoot,
}
