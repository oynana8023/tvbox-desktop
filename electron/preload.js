'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  minimize: () => ipcRenderer.send('win:minimize'),
  toggleMaximize: () => ipcRenderer.send('win:toggle-maximize'),
  close: () => ipcRenderer.send('win:close'),
  openDataDir: () => ipcRenderer.send('app:open-data-dir'),
  onMaximizeChange: (cb) => {
    if (typeof cb !== 'function') return;
    ipcRenderer.on('win:maximized', (_e, v) => cb(!!v));
  },
  onHidden: (cb) => {
    if (typeof cb !== 'function') return;
    ipcRenderer.on('win:hidden', () => cb());
  },
  info: () => ipcRenderer.invoke('app:info'),
});
