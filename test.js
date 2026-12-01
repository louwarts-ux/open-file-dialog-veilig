// Draait de app echt en controleert het veilige gedrag. Vereist: playwright + electron.
const { _electron: electron } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

async function mockDialog (app, result) {
  await app.evaluate(({ dialog }, r) => { dialog.showOpenDialog = async () => r }, result)
}

;(async () => {
  // Standaard mét de OS-sandbox van Chromium. Alleen waar die niet kan (als root, of in CI zonder user
  // namespaces) zet je ELECTRON_NO_SANDBOX=1; dan is test 6 het enige bewijs voor sandbox: true.
  const extra = process.env.ELECTRON_NO_SANDBOX === '1' ? ['--no-sandbox'] : []
  const app = await electron.launch({ executablePath: require('electron'), args: [path.join(__dirname, '.'), ...extra] })
  const page = await app.firstWindow()
  await page.waitForSelector('#select-directory')
  let ok = 0
  const pass = (name) => { ok++; console.log('OK  ', name) }

  // 1. Geen Node en geen ipcRenderer in de pagina; alleen de ene functie.
  const g = await page.evaluate(() => ({
    require: typeof window.require,
    process: typeof window.process,
    ipc: typeof window.ipcRenderer,
    api: Object.keys(window.fileDialog)
  }))
  assert.deepEqual(g, { require: 'undefined', process: 'undefined', ipc: 'undefined', api: ['open'] })
  pass('pagina heeft geen Node-toegang, alleen window.fileDialog.open')

  // 2. Normale keuze wordt getoond.
  await mockDialog(app, { canceled: false, filePaths: ['/home/user/foto.png'] })
  await page.click('#select-directory')
  await page.waitForFunction(() => document.getElementById('selected-file').textContent !== '')
  assert.equal(await page.textContent('#selected-file'), 'You selected: /home/user/foto.png')
  pass('gekozen pad komt via invoke/handle terug')

  // 3. Kwaadaardige bestandsnaam wordt tekst, geen HTML.
  const evil = '/tmp/<img src=x onerror="document.title=\'gehackt\'">.txt'
  await mockDialog(app, { canceled: false, filePaths: [evil] })
  await page.click('#select-directory')
  await page.waitForFunction((e) => document.getElementById('selected-file').textContent.includes(e), evil)
  assert.equal(await page.locator('#selected-file img').count(), 0)
  assert.notEqual(await page.title(), 'gehackt')
  pass('HTML in bestandsnaam wordt niet uitgevoerd (textContent)')

  // 4. Annuleren.
  await mockDialog(app, { canceled: true, filePaths: [] })
  await page.click('#select-directory')
  await page.waitForFunction(() => document.getElementById('selected-file').textContent === 'Geen keuze gemaakt')
  pass('annuleren geeft nette melding')

  // 5. Een andere pagina met hetzelfde preload-script wordt door main geweigerd.
  const rejected = await app.evaluate(async ({ BrowserWindow }, preload) => {
    const w = new BrowserWindow({ show: false, webPreferences: { preload, contextIsolation: true, sandbox: true } })
    await w.loadURL('data:text/html,<p>vreemde pagina</p>')
    const r = await w.webContents.executeJavaScript(
      'window.fileDialog.open().then(() => "toegestaan", e => "geweigerd: " + e.message)')
    w.destroy()
    return r
  }, path.join(__dirname, 'preload.js'))
  assert.match(rejected, /^geweigerd: .*onbekende afzender/)
  pass('verzoek van vreemde pagina geweigerd (afzendercontrole)')

  // 6. De renderer draait met sandbox, contextIsolation en zonder Node.
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const p = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return { sandbox: p.sandbox, contextIsolation: p.contextIsolation, nodeIntegration: p.nodeIntegration }
  })
  assert.deepEqual(prefs, { sandbox: true, contextIsolation: true, nodeIntegration: false })
  pass('sandbox, contextIsolation en geen nodeIntegration staan aan zoals bedoeld')

  // 7. Een andere file://-pagina met hetzelfde preload-script wordt ook geweigerd.
  const vreemd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ofd-')), 'index.html')
  fs.writeFileSync(vreemd, '<p>andere lokale pagina</p>')
  const rejectedFile = await app.evaluate(async ({ BrowserWindow }, { preload, file }) => {
    const w = new BrowserWindow({ show: false, webPreferences: { preload, contextIsolation: true, sandbox: true } })
    await w.loadFile(file)
    const r = await w.webContents.executeJavaScript(
      'window.fileDialog.open().then(() => "toegestaan", e => "geweigerd: " + e.message)')
    w.destroy()
    return r
  }, { preload: path.join(__dirname, 'preload.js'), file: vreemd })
  assert.match(rejectedFile, /^geweigerd: .*onbekende afzender/)
  pass('verzoek van een andere file://-pagina geweigerd')

  // 8. Navigatie weg van de eigen pagina en nieuwe vensters worden tegengehouden.
  const voor = page.url()
  await page.evaluate(() => { window.location.href = 'https://example.com/' })
  await page.waitForTimeout(500)
  assert.equal(page.url(), voor)
  assert.equal(await page.evaluate(() => window.open('https://example.com/')), null)
  assert.equal((await app.windows()).length, 1)
  pass('navigatie weg en nieuwe vensters geblokkeerd')

  // 9. Permissies (meldingen, camera, ...) worden geweigerd.
  assert.equal(await page.evaluate(() => Notification.permission), 'denied')
  const media = await page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'toegestaan', (e) => e.name))
  assert.notEqual(media, 'toegestaan')
  pass('permissieverzoeken geweigerd')

  // 10. De CSP houdt inline script en iframes tegen.
  const csp = await page.evaluate(() => new Promise((resolve) => {
    const s = document.createElement('script')
    s.textContent = 'window.__inline = true'
    document.body.appendChild(s)
    const f = document.createElement('iframe')
    f.src = 'index.html'
    document.body.appendChild(f)
    setTimeout(() => resolve({ inline: window.__inline === true, frames: window.frames.length && (() => { try { return window.frames[0].location.href } catch { return 'geblokkeerd' } })() }), 300)
  }))
  assert.equal(csp.inline, false)
  assert.notEqual(csp.frames, new URL('index.html', voor).href)
  pass('CSP blokkeert inline script en iframes')

  await app.close()
  console.log(`\n${ok}/10 tests geslaagd`)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
