// Draait de app echt en controleert het veilige gedrag. Vereist: playwright + electron.
const { _electron: electron } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { pathToFileURL } = require('node:url')

async function mockDialog (app, result) {
  await app.evaluate(({ dialog }, r) => { dialog.showOpenDialog = async () => r }, result)
}

;(async () => {
  // Standaard mét de OS-sandbox van Chromium. Alleen waar die niet kan (als root, of in CI zonder user
  // namespaces) zet je ELECTRON_NO_SANDBOX=1; dan is test 6 het enige bewijs voor sandbox: true.
  const extra = process.env.ELECTRON_NO_SANDBOX === '1' ? ['--no-sandbox'] : []
  extra.push('--use-fake-device-for-media-stream') // een nep-microfoon voor test 9 (zonder de nep-toestemming)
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

  // 8. Navigatie weg en nieuwe vensters worden tegengehouden, ook in een ánder venster van de app
  //    (de blokkade geldt app-breed via web-contents-created). Deterministisch: een luisteraar in main
  //    die ná die van de app is geregistreerd, ziet of will-navigate is tegengehouden.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ofd-nav-'))
  const startPagina = path.join(tmp, 'start.html')
  const doelPagina = path.join(tmp, 'doel.html')
  fs.writeFileSync(startPagina, '<p>start</p>')
  fs.writeFileSync(doelPagina, '<p>doel</p>')
  const nav = await app.evaluate(async ({ BrowserWindow }, { start, doelUrl }) => {
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
    await w.loadFile(start)
    const tegengehouden = new Promise((resolve) => {
      w.webContents.once('will-navigate', (event) => setImmediate(() => resolve(event.defaultPrevented)))
    })
    w.webContents.executeJavaScript(`location.href = ${JSON.stringify(doelUrl)}`)
    const result = {
      tegengehouden: await tegengehouden,
      open: await w.webContents.executeJavaScript('String(window.open("about:blank"))'),
      vensters: BrowserWindow.getAllWindows().length
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    result.url = w.webContents.getURL()
    w.destroy()
    return result
  }, { start: startPagina, doelUrl: pathToFileURL(doelPagina).href })
  assert.equal(nav.tegengehouden, true, 'will-navigate tegengehouden')
  assert.ok(nav.url.endsWith('/start.html'), `bleef op de startpagina, niet ${nav.url}`)
  assert.equal(nav.open, 'null', 'window.open geeft null')
  assert.equal(nav.vensters, 2, 'geen extra venster (hoofdvenster + testvenster)')
  pass('navigatie weg en nieuwe vensters geblokkeerd, ook in een ander venster')

  // 9. Permissies worden geweigerd: meldingen via de check-handler, de microfoon via de request-handler.
  //    Met een nep-microfoon (--use-fake-device-for-media-stream) bestaat er een apparaat, dus een
  //    weigering komt van de handler en niet van "geen apparaat".
  assert.equal(await page.evaluate(() => Notification.permission), 'denied')
  const media = await page.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'toegestaan', (e) => e.name))
  assert.equal(media, 'NotAllowedError')
  pass('permissieverzoeken geweigerd door de handlers')

  // 10. De CSP zelf houdt inline script en iframes tegen: Chromium meldt welke regel het tegenhield.
  const csp = await page.evaluate(() => new Promise((resolve) => {
    const regels = []
    document.addEventListener('securitypolicyviolation', (e) => regels.push(e.violatedDirective))
    const s = document.createElement('script')
    s.textContent = 'window.__inline = true'
    document.body.appendChild(s)
    const f = document.createElement('iframe')
    f.src = 'index.html'
    document.body.appendChild(f)
    setTimeout(() => { f.remove(); resolve({ inline: window.__inline === true, regels }) }, 500)
  }))
  assert.equal(csp.inline, false)
  assert.ok(csp.regels.some((r) => r.startsWith('script-src')), `script-src gemeld: ${csp.regels}`)
  assert.ok(csp.regels.includes('frame-src'), `frame-src gemeld: ${csp.regels}`)
  pass('CSP blokkeert inline script (script-src) en iframes (frame-src)')

  await app.close()
  console.log(`\n${ok}/10 tests geslaagd`)
})().catch((e) => { console.error('FAIL', e); process.exit(1) })
