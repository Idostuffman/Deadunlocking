const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deadlockAchievements', {
  getState: () => ipcRenderer.invoke('app:getState'),
  saveSettings: (settings) => ipcRenderer.invoke('app:saveSettings', settings),
  searchPlayers: (query) => ipcRenderer.invoke('app:searchPlayers', query),
  notifyOverlayIdle: () => ipcRenderer.send('overlay:idle'),
  onStateUpdated: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('app:stateUpdated', handler);
    return () => ipcRenderer.removeListener('app:stateUpdated', handler);
  },
  onShowToast: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('overlay:showToast', handler);
    return () => ipcRenderer.removeListener('overlay:showToast', handler);
  }
});
