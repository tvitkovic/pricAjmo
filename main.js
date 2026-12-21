const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');

let mainWindow = null;

// Samo jedna pokrenuta aplikacija: drugi dvoklik na ikonu vraća postojeći prozor.
// (Dva prozora nad istim pločama značila su gubitak spremljenog.)
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

// Jezik izbornika i poruka: stranica (app.html) javi izbor, a pamti se i ovdje da izbornik odmah bude na pravom jeziku
const langFile = () => path.join(app.getPath('userData'), 'jezik.txt');
let uiLang = 'hr';
function L (hr, en) { return uiLang === 'en' ? en : hr; }
function readLang () {
  try { const l = fs.readFileSync(langFile(), 'utf8').trim(); if (l === 'hr' || l === 'en') uiLang = l; } catch (e) {}
}
ipcMain.on('ui-lang', (e, l) => {
  if (l !== 'hr' && l !== 'en') return;
  try { fs.writeFileSync(langFile(), l); } catch (err) {}
  if (l !== uiLang) { uiLang = l; buildMenu(); }
});
function chooseLang (l) { if (mainWindow) mainWindow.webContents.executeJavaScript('setLang("' + l + '")').catch(() => {}); }

// Odmah zapiši spremljeno na disk (inače Chromium čeka nekoliko sekundi)
ipcMain.on('flush-storage', (e) => { e.sender.session.flushStorageData(); });

/* ============================================================
   AUTOMATSKO AŽURIRANJE (GitHub Releases)
   ============================================================ */
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;

function checkForUpdates (silent) {
  autoUpdater.checkForUpdates().catch((err) => {
    if (!silent) dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'pričAjmo',
      message: L('Provjera ažuriranja nije uspjela.', 'Checking for updates failed.'),
      detail: L('Provjeri internetsku vezu i pokušaj ponovno kasnije.\n\n', 'Check your internet connection and try again later.\n\n') + (err && err.message ? err.message : ''),
      buttons: [L('U redu', 'OK')]
    });
  });
}

autoUpdater.on('update-available', (info) => {
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: L('pričAjmo — nova verzija', 'pričAjmo — new version'),
    message: L('Dostupna je nova verzija pričAjmo (', 'A new version of pričAjmo is available (') + info.version + ').',
    detail: L('Želiš li je preuzeti sada? Aplikacija će se ponovno pokrenuti nakon preuzimanja.', 'Do you want to download it now? The app will restart after the download.'),
    buttons: [L('Preuzmi', 'Download'), L('Kasnije', 'Later')],
    cancelId: 1,
    defaultId: 0
  }).then((res) => {
    if (res.response === 0) {
      autoUpdater.downloadUpdate();
      dialog.showMessageBox(mainWindow, {
        type: 'info', title: 'pričAjmo', message: L('Preuzimanje u tijeku…', 'Downloading…'),
        detail: L('Javit ćemo se kad bude spremno za instalaciju.', 'You will be told when it is ready to install.'), buttons: [L('U redu', 'OK')]
      });
    }
  });
});

autoUpdater.on('update-not-available', () => {
  if (global._pricajmoManualCheck) {
    dialog.showMessageBox(mainWindow, { type: 'info', title: 'pričAjmo', message: L('Već koristiš najnoviju verziju.', 'You already have the latest version.'), buttons: [L('U redu', 'OK')] });
    global._pricajmoManualCheck = false;
  }
});

autoUpdater.on('error', () => { global._pricajmoManualCheck = false; });

autoUpdater.on('update-downloaded', () => {
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: L('pričAjmo — ažuriranje spremno', 'pričAjmo — update ready'),
    message: L('Nova verzija je preuzeta.', 'The new version has been downloaded.'),
    detail: L('Ponovno pokreni aplikaciju da se ažuriranje primijeni. Spremljene ploče ostaju sačuvane.', 'Restart the app to apply the update. Your saved boards are kept.'),
    buttons: [L('Ponovno pokreni sada', 'Restart now'), L('Kasnije', 'Later')],
    cancelId: 1,
    defaultId: 0
  }).then((res) => { if (res.response === 0) autoUpdater.quitAndInstall(); });
});

function createWindow () {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'pričAjmo',
    backgroundColor: '#eef1f5',
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'app.html'));

  // Vanjske poveznice (npr. arasaac.org) otvori u zadanom pregledniku
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (/^file:/.test(url) && url.split(/[?#]/)[0] === mainWindow.webContents.getURL().split(/[?#]/)[0]) return;
    e.preventDefault();
    if (/^(https?|mailto):/.test(url)) shell.openExternal(url);
  });

  // Izvoz datoteka (PNG / SVG / JSON / piktogram) preko dijaloga "Spremi kao"
  mainWindow.webContents.session.on('will-download', (event, item) => {
    const name = item.getFilename();
    const ext = (path.extname(name).replace('.', '') || '').toLowerCase();
    const filters = ext
      ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: L('Sve datoteke', 'All files'), extensions: ['*'] }]
      : [{ name: L('Sve datoteke', 'All files'), extensions: ['*'] }];
    // Samo JEDAN dijalog: postavke se predaju Electronovom vlastitom dijalogu
    // "Spremi kao" (ne otvaramo svoj dodatni — to je uzrokovalo dva klika).
    item.setSaveDialogOptions({ title: L('Spremi kao', 'Save as'), defaultPath: name, filters });
  });

  // Upozorenje o nespremljenim promjenama prilikom zatvaranja prozora.
  // (beforeunload iz web stranice ne otvara pouzdan dijalog u Electronu na
  // Windowsima, pa se umjesto toga pita izravno preko Electron dialoga.)
  let forceCloseApproved = false;
  mainWindow.on('close', (e) => {
    if (forceCloseApproved) return;
    e.preventDefault();
    const closeNow = () => { forceCloseApproved = true; if (mainWindow) mainWindow.destroy(); };
    // Provjera nespremljenih promjena uz vremensko ograničenje (da se zatvaranje
    // nikad ne zaglavi ako je stranica zauzeta). destroy() zaobilazi beforeunload
    // iz web stranice, koji bi inače mogao blokirati zatvaranje.
    let settled = false;
    const guard = setTimeout(() => { if (!settled) { settled = true; closeNow(); } }, 1500);
    mainWindow.webContents.executeJavaScript('(typeof dirty !== "undefined" && dirty) ? 1 : 0')
      .then((isDirty) => {
        if (settled) return; settled = true; clearTimeout(guard);
        if (!isDirty) { closeNow(); return; }
        dialog.showMessageBox(mainWindow, {
          type: 'warning',
          title: L('pričAjmo — nespremljene promjene', 'pričAjmo — unsaved changes'),
          message: L('Ova ploča ima nespremljene promjene.', 'This board has unsaved changes.'),
          detail: L('Ako zatvoriš sada, te promjene će biti izgubljene.', 'If you close now, these changes will be lost.'),
          buttons: [L('Zatvori bez spremanja', 'Close without saving'), L('Odustani', 'Cancel')],
          cancelId: 1,
          defaultId: 1,
          noLink: true
        }).then((result) => {
          // korisnik je svjesno odbacio izmjene, pa se ne nude pri sljedećem pokretanju
          if (result.response === 0) mainWindow.webContents.executeJavaScript('clearDraft()').catch(() => {}).then(closeNow);
        }).catch(() => closeNow());
      })
      .catch(() => { if (settled) return; settled = true; clearTimeout(guard); closeNow(); });
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

function buildMenu () {
  const isMac = process.platform === 'darwin';
  const tpl = [];

  if (isMac) {
    tpl.push({
      label: app.name,
      submenu: [
        { role: 'about', label: L('O programu pričAjmo', 'About pričAjmo') },
        { type: 'separator' },
        { role: 'hide', label: L('Sakrij', 'Hide') },
        { role: 'hideOthers', label: L('Sakrij ostale', 'Hide others') },
        { role: 'unhide', label: L('Prikaži sve', 'Show all') },
        { type: 'separator' },
        { role: 'quit', label: L('Izlaz', 'Exit') }
      ]
    });
  }

  tpl.push({
    label: L('Datoteka', 'File'),
    submenu: [
      {
        label: L('Ispis / spremi kao PDF…', 'Print / save as PDF…'),
        accelerator: 'CmdOrCtrl+P',
        click: () => { if (mainWindow) mainWindow.webContents.executeJavaScript('(typeof openPrintPreview === "function") ? openPrintPreview() : window.print()'); }
      },
      { type: 'separator' },
      isMac ? { role: 'close', label: L('Zatvori prozor', 'Close window') } : { role: 'quit', label: L('Izlaz', 'Exit') }
    ]
  });

  tpl.push({
    label: L('Uredi', 'Edit'),
    submenu: [
      { role: 'undo', label: L('Poništi', 'Undo') },
      { role: 'redo', label: L('Ponovi', 'Redo') },
      { type: 'separator' },
      { role: 'cut', label: L('Izreži', 'Cut') },
      { role: 'copy', label: L('Kopiraj', 'Copy') },
      { role: 'paste', label: L('Zalijepi', 'Paste') },
      { role: 'selectAll', label: L('Označi sve', 'Select all') }
    ]
  });

  tpl.push({
    label: L('Prikaz', 'View'),
    submenu: [
      { role: 'reload', label: L('Ponovno učitaj', 'Reload') },
      { role: 'resetZoom', label: L('Stvarna veličina', 'Actual size') },
      { role: 'zoomIn', label: L('Povećaj prikaz', 'Zoom in') },
      { role: 'zoomOut', label: L('Smanji prikaz', 'Zoom out') },
      { type: 'separator' },
      { role: 'togglefullscreen', label: L('Cijeli zaslon', 'Full screen') },
      { type: 'separator' },
      { role: 'toggleDevTools', label: L('Alati za razvoj', 'Developer tools') }
    ]
  });

  tpl.push({
    label: 'Jezik / Language',
    submenu: [
      { label: 'Hrvatski', type: 'radio', checked: uiLang === 'hr', click: () => chooseLang('hr') },
      { label: 'English', type: 'radio', checked: uiLang === 'en', click: () => chooseLang('en') }
    ]
  });

  tpl.push({
    label: L('Pomoć', 'Help'),
    submenu: [
      { label: L('Provjeri ažuriranja…', 'Check for updates…'), click: () => { global._pricajmoManualCheck = true; checkForUpdates(false); } },
      { type: 'separator' },
      { label: 'ARASAAC (web)', click: () => shell.openExternal('https://arasaac.org') },
      { label: L('Povratne informacije (e-pošta)', 'Feedback (e-mail)'), click: () => shell.openExternal('mailto:tomislav.vitkovic.reh@gmail.com?subject=' + encodeURIComponent(L('pričAjmo — povratne informacije', 'pričAjmo — feedback'))) },
      { label: L('O Fitzgeraldovu ključu (web)', 'About the Fitzgerald Key (web)'), click: () => shell.openExternal('https://www.assistiveware.com/learn-aac/symbols-and-color-coding') }
    ]
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

app.whenReady().then(() => {
  if (!isFirstInstance) return;
  readLang();
  createWindow();
  buildMenu();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  setTimeout(() => checkForUpdates(true), 3000);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
    setTimeout(() => { app.exit(0); }, 2000);
  }
});
