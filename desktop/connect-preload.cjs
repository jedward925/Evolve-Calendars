const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('calendar', { connect: (address) => ipcRenderer.invoke('connect', address) });
