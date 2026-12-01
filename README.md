# open-file-dialog-veilig

De `open-file-dialog`-flow uit [electron/electron-api-demos](https://github.com/electron/electron-api-demos),
herschreven naar het veilige, moderne Electron-patroon.

## Wat is er veranderd

| Origineel | Deze versie |
|---|---|
| `nodeIntegration: true` – pagina heeft volledige Node-toegang | `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true` |
| `ipcRenderer` direct in de pagina | Preload stelt via `contextBridge` alleen `window.fileDialog.open()` beschikbaar |
| Twee losse kanalen (`send` heen, `send` terug) | Eén `ipcRenderer.invoke` ↔ `ipcMain.handle` |
| Geen afzendercontrole | Main accepteert alleen verzoeken van de eigen `index.html`, in het hoofdframe |
| Pad via `innerHTML` (XSS → Node-toegang) | `textContent` + strenge Content-Security-Policy (`default-src 'none'`, geen inline script of style, geen iframes, `base-uri` en `form-action` dicht) |
| Oude callback-API van `showOpenDialog` | Promise-API, gekoppeld aan het venster |
| — | Nieuwe vensters, navigatie (ook in iframes) en `<webview>` geblokkeerd, voor élk venster van de app (`web-contents-created`) |
| — | Alle permissieverzoeken (camera, microfoon, locatie, meldingen …) geweigerd |
| — | Een ondersteunde Electron-versie (45) en een `package-lock.json` |

## Flow

```
renderer.js                 preload.js (contextBridge)          main.js
await window.fileDialog ──► ipcRenderer.invoke(           ──► ipcMain.handle('dialog:openFile')
        .open()               'dialog:openFile')                1. afzender controleren
                                                                2. await dialog.showOpenDialog()
output.textContent = …  ◄──────── Promise met gekozen paden ◄──┘
```

## Gebruik

```bash
npm ci
npm start
```

Electron ondersteunt alleen de drie nieuwste hoofdversies (ongeveer elke 8 weken een nieuwe). Wie dit
patroon overneemt, houdt Electron dus bij, bijvoorbeeld met Dependabot of Renovate: een oude Electron
mist patches van Chromium, en daar beschermen sandbox en contextIsolation niet tegen.

Twee dingen die bij een echte app horen en hier bewust ontbreken:
- bij het verpakken de Electron-fuses zetten (`@electron/fuses`: o.a. `RunAsNode` en
  `EnableNodeOptionsEnvironmentVariable` uit, `OnlyLoadAppFromAsar` en
  `EnableEmbeddedAsarIntegrityValidation` aan);
- een eigen protocol (`protocol.handle` met bijvoorbeeld `app://`) in plaats van `file://`, zodat
  `'self'` in de CSP niet "elk lokaal bestand" betekent.

Let op: Windows en Linux kunnen bestand en map niet samen kiezen; met `['openFile', 'openDirectory']`
toont de dialoog daar een mapkiezer.

## Tests

`test.js` start de echte app met Playwright en controleert:

1. de pagina heeft geen `require`/`process`/`ipcRenderer`, alleen `fileDialog.open`;
2. het gekozen pad komt terug;
3. HTML in een bestandsnaam wordt niet uitgevoerd;
4. annuleren geeft een nette melding;
5. een vreemde pagina met hetzelfde preload-script wordt geweigerd;
6. de renderer draait met `sandbox`, `contextIsolation` en zonder `nodeIntegration`;
7. een andere lokale `file://`-pagina met hetzelfde preload-script wordt ook geweigerd;
8. navigatie weg van de pagina en nieuwe vensters worden tegengehouden;
9. permissieverzoeken worden geweigerd;
10. de CSP houdt inline script en iframes tegen.

```bash
npm ci
npm test
```

Op Linux zonder scherm: `xvfb-run -a npm test`. De test draait standaard mét de OS-sandbox van Chromium.
Kan dat niet (als root, of in CI zonder user namespaces), zet dan `ELECTRON_NO_SANDBOX=1`; test 6
controleert dan nog steeds dat het venster met `sandbox: true` is gemaakt.
