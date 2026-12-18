const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const path = require('path');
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
      message: 'Provjera ažuriranja nije uspjela.',
      detail: 'Provjeri internetsku vezu i pokušaj ponovno kasnije.\n\n' + (err && err.message ? err.message : ''),
      buttons: ['U redu']
    });
  });
}

autoUpdater.on('update-available', (info) => {
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'pričAjmo — nova verzija',
    message: 'Dostupna je nova verzija pričAjmo (' + info.version + ').',
    detail: 'Želiš li je preuzeti sada? Aplikacija će se ponovno pokrenuti nakon preuzimanja.',
    buttons: ['Preuzmi', 'Kasnije'],
    cancelId: 1,
    defaultId: 0
  }).then((res) => {
    if (res.response === 0) {
      autoUpdater.downloadUpdate();
      dialog.showMessageBox(mainWindow, {
        type: 'info', title: 'pričAjmo', message: 'Preuzimanje u tijeku…',
        detail: 'Javit ćemo se kad bude spremno za instalaciju.', buttons: ['U redu']
      });
    }
  });
});

autoUpdater.on('update-not-available', () => {
  if (global._pricajmoManualCheck) {
    dialog.showMessageBox(mainWindow, { type: 'info', title: 'pričAjmo', message: 'Već koristiš najnoviju verziju.', buttons: ['U redu'] });
    global._pricajmoManualCheck = false;
  }
});

autoUpdater.on('error', () => { global._pricajmoManualCheck = false; });

autoUpdater.on('update-downloaded', () => {
  dialog.showMessageBox(mainWindow, {
    type: 'info',
    title: 'pričAjmo — ažuriranje spremno',
    message: 'Nova verzija je preuzeta.',
    detail: 'Ponovno pokreni aplikaciju da se ažuriranje primijeni. Spremljene ploče ostaju sačuvane.',
    buttons: ['Ponovno pokreni sada', 'Kasnije'],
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
      ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: 'Sve datoteke', extensions: ['*'] }]
      : [{ name: 'Sve datoteke', extensions: ['*'] }];
    // Samo JEDAN dijalog: postavke se predaju Electronovom vlastitom dijalogu
    // "Spremi kao" (ne otvaramo svoj dodatni — to je uzrokovalo dva klika).
    item.setSaveDialogOptions({ title: 'Spremi kao', defaultPath: name, filters });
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
          title: 'pričAjmo — nespremljene promjene',
          message: 'Ova ploča ima nespremljene promjene.',
          detail: 'Ako zatvoriš sada, te promjene će biti izgubljene.',
          buttons: ['Zatvori bez spremanja', 'Odustani'],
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
        { role: 'about', label: 'O programu pričAjmo' },
        { type: 'separator' },
        { role: 'hide', label: 'Sakrij' },
        { role: 'hideOthers', label: 'Sakrij ostale' },
        { role: 'unhide', label: 'Prikaži sve' },
        { type: 'separator' },
        { role: 'quit', label: 'Izlaz' }
      ]
    });
  }

  tpl.push({
    label: 'Datoteka',
    submenu: [
      {
        label: 'Ispis / spremi kao PDF…',
        accelerator: 'CmdOrCtrl+P',
        click: () => { if (mainWindow) mainWindow.webContents.executeJavaScript('(typeof openPrintPreview === "function") ? openPrintPreview() : window.print()'); }
      },
      { type: 'separator' },
      isMac ? { role: 'close', label: 'Zatvori prozor' } : { role: 'quit', label: 'Izlaz' }
    ]
  });

  tpl.push({
    label: 'Uredi',
    submenu: [
      { role: 'undo', label: 'Poništi' },
      { role: 'redo', label: 'Ponovi' },
      { type: 'separator' },
      { role: 'cut', label: 'Izreži' },
      { role: 'copy', label: 'Kopiraj' },
      { role: 'paste', label: 'Zalijepi' },
      { role: 'selectAll', label: 'Označi sve' }
    ]
  });

  tpl.push({
    label: 'Prikaz',
    submenu: [
      { role: 'reload', label: 'Ponovno učitaj' },
      { role: 'resetZoom', label: 'Stvarna veličina' },
      { role: 'zoomIn', label: 'Povećaj prikaz' },
      { role: 'zoomOut', label: 'Smanji prikaz' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: 'Cijeli zaslon' },
      { type: 'separator' },
      { role: 'toggleDevTools', label: 'Alati za razvoj' }
    ]
  });

  tpl.push({
    label: 'Pomoć',
    submenu: [
      { label: 'Provjeri ažuriranja…', click: () => { global._pricajmoManualCheck = true; checkForUpdates(false); } },
      { type: 'separator' },
      { label: 'ARASAAC (web)', click: () => shell.openExternal('https://arasaac.org') },
      { label: 'Povratne informacije (e-pošta)', click: () => shell.openExternal('mailto:tomislav.vitkovic.reh@gmail.com?subject=' + encodeURIComponent('pričAjmo — povratne informacije')) },
      { label: 'O Fitzgeraldovu ključu (web)', click: () => shell.openExternal('https://www.assistiveware.com/learn-aac/symbols-and-color-coding') }
    ]
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

app.whenReady().then(() => {
  if (!isFirstInstance) return;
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
