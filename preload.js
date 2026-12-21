const { contextBridge, ipcRenderer } = require('electron');

// Veza stranice s aplikacijom: „zapiši spremljeno na disk odmah” i jezik izbornika.
contextBridge.exposeInMainWorld('pricajmo', {
  flush: () => ipcRenderer.send('flush-storage'),
  setLang: (l) => ipcRenderer.send('ui-lang', l)
});
