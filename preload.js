const { contextBridge, ipcRenderer } = require('electron');

// Jedina veza stranice s aplikacijom: „zapiši spremljeno na disk odmah”.
contextBridge.exposeInMainWorld('pricajmo', {
  flush: () => ipcRenderer.send('flush-storage')
});
