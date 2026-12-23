const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('musewallDesktop', {
  isElectron: true,
  setTheme: (theme) => {
    ipcRenderer.send('musewall:set-theme', theme === 'light' ? 'light' : 'dark');
  },
});
