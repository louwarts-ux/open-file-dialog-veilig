const { app, BrowserWindow, ipcMain, dialog, session } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const INDEX_FILE = path.join(__dirname, 'index.html')
const INDEX_URL = pathToFileURL(INDEX_FILE).href

// Alleen onze eigen pagina, in het hoofdframe van het venster, mag IPC-verzoeken doen.
// Een iframe met dezelfde index.html telt niet mee, ook niet als subframes ooit de preload krijgen.
function isTrustedSender (frame) {
  return frame != null && frame.parent === null && frame.url === INDEX_URL
}

// Voor élk webContents van de app (ook vensters die later bijkomen), niet alleen het hoofdvenster:
// geen nieuwe vensters en geen navigatie weg van onze eigen pagina, ook niet in een iframe.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (url !== INDEX_URL) event.preventDefault()
  })
  contents.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame) event.preventDefault()
  })
  contents.on('will-attach-webview', (event) => event.preventDefault())
})

function createWindow () {
  const win = new BrowserWindow({
    width: 800,
    height: 500,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, // pagina en preload in gescheiden werelden
      nodeIntegration: false, // geen require()/Node in de pagina
      sandbox: true // renderer draait in de OS-sandbox
    }
  })
  win.loadFile(INDEX_FILE)
  return win
}

// invoke/handle: één verzoek, één antwoord (een Promise) in plaats van twee losse kanalen.
ipcMain.handle('dialog:openFile', async (event) => {
  if (!isTrustedSender(event.senderFrame)) {
    throw new Error('IPC-verzoek van onbekende afzender geweigerd')
  }
  const win = BrowserWindow.fromWebContents(event.sender)
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    // Let op: Windows en Linux kunnen bestand en map niet samen kiezen; daar wordt dit een mapkiezer.
    properties: ['openFile', 'openDirectory']
  })
  return canceled ? [] : filePaths
})

app.whenReady().then(() => {
  // Deze app heeft geen enkele permissie nodig (camera, microfoon, locatie, meldingen, klembord...).
  // Zonder deze handlers keurt Electron zulke verzoeken standaard goed.
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
