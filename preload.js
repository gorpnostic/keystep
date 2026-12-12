const { contextBridge, ipcRenderer } = require('electron')

const on = ch => fn => { const h = (e, d) => fn(d); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h) }

// kc.* is what the Kainz Code kit (winctl.js, themes.js) expects
contextBridge.exposeInMainWorld('kc', {
  winCtl: op => ipcRenderer.invoke('win:ctl', op),
  onWinMax: on('win:max')
})

contextBridge.exposeInMainWorld('ks', {
  status: () => ipcRenderer.invoke('status'),
  prefs: () => ipcRenderer.invoke('prefs:get'),
  setPrefs: p => ipcRenderer.invoke('prefs:set', p),
  layout: () => ipcRenderer.invoke('layout:get'),
  layouts: () => ipcRenderer.invoke('layout:list'),
  reloadLayout: () => ipcRenderer.invoke('layout:reload'),
  pickNohBoard: () => ipcRenderer.invoke('nohboard:pick'),
  detectNohBoard: () => ipcRenderer.invoke('nohboard:detect'),
  info: () => ipcRenderer.invoke('app:info'),
  toggleRec: () => ipcRenderer.invoke('rec:toggle'),
  list: () => ipcRenderer.invoke('rec:list'),
  get: id => ipcRenderer.invoke('rec:get', id),
  rename: (id, name) => ipcRenderer.invoke('rec:rename', id, name),
  remove: id => ipcRenderer.invoke('rec:delete', id),
  restore: id => ipcRenderer.invoke('rec:restore', id),
  openFolder: () => ipcRenderer.invoke('rec:folder'),
  toggleOverlay: () => ipcRenderer.invoke('overlay:toggle'),
  fitOverlay: () => ipcRenderer.invoke('overlay:fit'),
  overlayFrame: f => ipcRenderer.send('overlay:frame', f),
  exportVideo: o => ipcRenderer.invoke('export:video', o),
  onExportProgress: on('export:progress'),
  onInput: on('input'),
  onRec: on('rec'),
  onStatus: on('status'),
  onLayout: on('layout:changed'),
  onOverlayOpen: on('overlay:open'),
  onOverlayFrame: on('overlay:frame')
})
