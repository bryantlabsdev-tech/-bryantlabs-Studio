const { spawn } = require('child_process')
const path = require('path')

function runGit(cwd, args) {
  return new Promise((resolve) => {
    const child = spawn('git', args, { cwd, env: process.env })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => { stdout += d })
    child.stderr.on('data', (d) => { stderr += d })
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout: stdout.trim(), stderr: stderr.trim() })
    })
    child.on('error', (err) => {
      resolve({ code: 1, stdout: '', stderr: err.message })
    })
  })
}

function parseStatus(porcelain) {
  const files = []
  for (const line of porcelain.split('\n').filter(Boolean)) {
    const xy = line.slice(0, 2)
    const file = line.slice(3).split(' -> ').pop()?.trim() ?? line.slice(3).trim()
    let status = 'modified'
    if (xy.includes('?')) status = 'untracked'
    else if (xy.includes('A')) status = 'added'
    else if (xy.includes('D')) status = 'deleted'
    else if (xy.includes('M')) status = 'modified'
    const staged = xy[0] !== ' ' && xy[0] !== '?'
    files.push({ path: file, status, staged })
  }
  return files
}

function registerGitIpc(ipcMain, getRepoPath) {
  ipcMain.handle('git:is-repo', async (_e, projectId) => {
    const cwd = getRepoPath(projectId)
    if (!cwd) return { ok: false, isRepo: false }
    const r = await runGit(cwd, ['rev-parse', '--is-inside-work-tree'])
    return { ok: true, isRepo: r.code === 0 }
  })

  ipcMain.handle('git:status', async (_e, projectId) => {
    const cwd = getRepoPath(projectId)
    if (!cwd) return { ok: false, error: 'No repo folder linked' }
    const r = await runGit(cwd, ['status', '--porcelain'])
    if (r.code !== 0) return { ok: false, error: r.stderr || 'Not a git repository' }
    return { ok: true, files: parseStatus(r.stdout), branch: await getBranch(cwd) }
  })

  ipcMain.handle('git:diff', async (_e, projectId, filePath) => {
    const cwd = getRepoPath(projectId)
    if (!cwd) return { ok: false, error: 'No repo folder' }
    const args = filePath ? ['diff', 'HEAD', '--', filePath] : ['diff', 'HEAD']
    const r = await runGit(cwd, args)
    return { ok: r.code === 0, diff: r.stdout, error: r.stderr }
  })

  ipcMain.handle('git:stage', async (_e, projectId, filePath) => {
    const cwd = getRepoPath(projectId)
    if (!cwd) return { ok: false }
    const r = await runGit(cwd, ['add', '--', filePath])
    return { ok: r.code === 0, error: r.stderr }
  })

  ipcMain.handle('git:unstage', async (_e, projectId, filePath) => {
    const cwd = getRepoPath(projectId)
    if (!cwd) return { ok: false }
    const r = await runGit(cwd, ['restore', '--staged', '--', filePath])
    return { ok: r.code === 0, error: r.stderr }
  })

  ipcMain.handle('git:commit', async (_e, projectId, message) => {
    const cwd = getRepoPath(projectId)
    if (!cwd) return { ok: false, error: 'No repo folder' }
    if (!message?.trim()) return { ok: false, error: 'Commit message required' }
    const r = await runGit(cwd, ['commit', '-m', message.trim()])
    return { ok: r.code === 0, error: r.stderr, output: r.stdout }
  })
}

async function getBranch(cwd) {
  const r = await runGit(cwd, ['branch', '--show-current'])
  return r.stdout || 'unknown'
}

module.exports = { registerGitIpc }
