const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  getConfig: () => ipcRenderer.invoke('app:get-config'),
  saveConfig: (cfg) => ipcRenderer.invoke('app:save-config', cfg),
  reconnect: () => ipcRenderer.invoke('app:reconnect'),
  discoverHost: () => ipcRenderer.invoke('app:discover-host')
});
