const { app, Menu, shell, ipcMain } = require('electron')
const { loadRecent } = require('./recent-folders.cjs')

let recentsListenerRegistered = false

/** @type {((action: string, payload?: unknown) => void) | null} */
let sendMenuAction = null

function dispatch(action, payload) {
  if (sendMenuAction) sendMenuAction(action, payload)
}

function buildRecentSubmenu() {
  const items = loadRecent()
  if (!items.length) {
    return [{ label: 'No Recent Folders', enabled: false }]
  }
  return items.map((item) => ({
    label: `${item.name || item.path}`,
    toolTip: item.path,
    click: () => dispatch('open-recent', { path: item.path, projectId: item.projectId }),
  }))
}

function buildApplicationMenu() {
  const isMac = process.platform === 'darwin'

  const fileMenu = {
    label: 'File',
    submenu: [
      {
        label: 'New Project',
        accelerator: 'CmdOrCtrl+N',
        click: () => dispatch('new-project'),
      },
      { type: 'separator' },
      {
        label: 'Open Folder…',
        accelerator: 'CmdOrCtrl+O',
        click: () => dispatch('open-folder'),
      },
      {
        label: 'Open File…',
        accelerator: 'CmdOrCtrl+Shift+O',
        click: () => dispatch('open-file'),
      },
      {
        label: 'Open Recent',
        submenu: buildRecentSubmenu(),
      },
      { type: 'separator' },
      {
        label: 'Close Folder',
        click: () => dispatch('close-folder'),
      },
      { type: 'separator' },
      {
        label: 'Save',
        accelerator: 'CmdOrCtrl+S',
        click: () => dispatch('save'),
      },
      {
        label: 'Save As…',
        accelerator: 'CmdOrCtrl+Alt+S',
        click: () => dispatch('save-as'),
      },
      {
        label: 'Save All',
        accelerator: 'CmdOrCtrl+Shift+S',
        click: () => dispatch('save-all'),
      },
      { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit' },
    ],
  }

  const editMenu = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ],
  }

  const viewMenu = {
    label: 'View',
    submenu: [
      { role: 'reload' },
      { role: 'forceReload' },
      { role: 'toggleDevTools' },
      { type: 'separator' },
      { role: 'resetZoom' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'togglefullscreen' },
    ],
  }

  const windowMenu = {
    label: 'Window',
    submenu: [{ role: 'minimize' }, { role: 'zoom' }, ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [{ role: 'close' }])],
  }

  const helpMenu = {
    role: 'help',
    submenu: [
      {
        label: 'BryantLabs Agent Documentation',
        click: () => shell.openExternal('https://github.com'),
      },
    ],
  }

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    fileMenu,
    editMenu,
    viewMenu,
    windowMenu,
    helpMenu,
  ]

  return Menu.buildFromTemplate(template)
}

function setupApplicationMenu(getMainWindow) {
  sendMenuAction = (action, payload) => {
    const win = getMainWindow()
    if (!win || win.isDestroyed()) return
    win.webContents.send('app-menu:action', { action, payload })
  }

  if (!recentsListenerRegistered) {
    recentsListenerRegistered = true
    ipcMain.on('menu:refresh-recents', () => {
      refreshApplicationMenu()
    })
  }

  const menu = buildApplicationMenu()
  Menu.setApplicationMenu(menu)
}

function refreshApplicationMenu() {
  const menu = buildApplicationMenu()
  Menu.setApplicationMenu(menu)
}

module.exports = { setupApplicationMenu, refreshApplicationMenu }
