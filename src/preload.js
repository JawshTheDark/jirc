'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('jirc', {
  connect: (opts) => ipcRenderer.invoke('connect', opts),
  disconnect: (netId, reason) => ipcRenderer.invoke('disconnect', { netId, reason }),
  input: (netId, target, text) => ipcRenderer.invoke('input', { netId, target, text }),
  setActive: (netId, target) => ipcRenderer.send('active-changed', { netId, target }),
  closeBuffer: (netId, target) => ipcRenderer.invoke('close-buffer', { netId, target }),

  networksList: () => ipcRenderer.invoke('networks-list'),
  networkSave: (net) => ipcRenderer.invoke('network-save', net),
  networkDelete: (name) => ipcRenderer.invoke('network-delete', name),
  bouncerProbe: (opts) => ipcRenderer.invoke('bouncer-probe', opts),
  listCacheGet: (netName) => ipcRenderer.invoke('list-cache-get', netName),
  listCacheSet: (netName, channels, ts) => ipcRenderer.invoke('list-cache-set', { netName, channels, ts }),
  chanCentral: (netId, channel) => ipcRenderer.invoke('chan-central-open', { netId, channel }),
  whoisDialog: (netId, nick) => ipcRenderer.invoke('whois-dialog', { netId, nick }),
  varsList: () => ipcRenderer.invoke('vars-list'),
  varsSave: (text) => ipcRenderer.invoke('vars-save', text),

  scriptsList: () => ipcRenderer.invoke('scripts-list'),
  scriptRead: (name) => ipcRenderer.invoke('script-read', name),
  scriptWrite: (name, content) => ipcRenderer.invoke('script-write', { name, content }),
  scriptNew: (name) => ipcRenderer.invoke('script-new', name),
  scriptDelete: (name) => ipcRenderer.invoke('script-delete', name),
  scriptImport: () => ipcRenderer.invoke('script-import'),
  menubarList: () => ipcRenderer.invoke('menubar-list'),

  dialogEvent: (payload) => ipcRenderer.invoke('dialog-event', payload),
  cwinEvent: (payload) => ipcRenderer.invoke('cwin-event', payload),
  cwinMenu: (netId, name, line) => ipcRenderer.invoke('cwin-menu', { netId, name, line }),
  cwinRunMenu: (netId, command, name, line) => ipcRenderer.invoke('cwin-run-menu', { netId, command, name, line }),

  settingsGet: () => ipcRenderer.invoke('settings-get'),
  contextMenu: (netId, type, target, chan) => ipcRenderer.invoke('jirc-context-menu', { netId, type, target, chan }),
  runMenuCommand: (netId, command, target, chan) => ipcRenderer.invoke('run-menu-command', { netId, command, target, chan }),
  settingsSet: (s) => ipcRenderer.invoke('settings-set', s),
  ignoresGet: () => ipcRenderer.invoke('ignores-get'),
  ignoresSet: (l) => ipcRenderer.invoke('ignores-set', l),
  setAway: (msg) => ipcRenderer.invoke('set-away', msg),
  uploadFile: (fileObj) => ipcRenderer.invoke('upload-file', fileObj),
  linkPreview: (url) => ipcRenderer.invoke('link-preview', url),

  dccList: () => ipcRenderer.invoke('dcc-list'),
  dccAccept: (id) => ipcRenderer.invoke('dcc-accept', id),
  dccCancel: (id) => ipcRenderer.invoke('dcc-cancel', id),
  dccClear: () => ipcRenderer.invoke('dcc-clear'),
  dccSend: (netId, nick) => ipcRenderer.invoke('dcc-send', { netId, nick }),

  on: (channel, cb) => {
    const ok = ['buffer-line', 'users', 'topic', 'net-add', 'net-update',
      'dialog-open', 'dialog-close', 'dialog-update', 'whois', 'chan-info', 'chan-list-start', 'chan-list-chunk', 'chan-list-end', 'typing', 'dcc-update',
      'cwin-open', 'cwin-update', 'cwin-close', 'cwin-activate'];
    if (ok.includes(channel)) ipcRenderer.on(channel, (ev, data) => cb(data));
  },
});
