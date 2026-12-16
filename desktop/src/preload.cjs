// Puente entre la web y la app. Corre aislado (contextIsolation + sandbox).
// Al campus le da `window.genesisDesktop.ia`; a la ventana local de ajustes,
// `window.genesisDesktop.settings`. La API key nunca pasa por acá de vuelta.
const { contextBridge, ipcRenderer } = require('electron');

const isSettingsPage = location.protocol === 'file:';
const listeners = new Set();

ipcRenderer.on('genesis:ia:event', (_event, payload) => {
  for (const fn of listeners) {
    try {
      fn(payload);
    } catch (err) {
      console.error(err);
    }
  }
});

const ia = {
  /** Si la IA está conectada y cómo. */
  status: () => ipcRenderer.invoke('genesis:ia:status'),
  /** Arranca un pedido. Devuelve { requestId }; los eventos llegan por onEvent. */
  run: (request) => ipcRenderer.invoke('genesis:ia:run', request),
  cancel: (requestId) => ipcRenderer.send('genesis:ia:cancel', requestId),
  /** Contesta una acción del campus que pidió Claude (evento type "action"). */
  respondAction: (callId, result) => ipcRenderer.send('genesis:ia:action-result', callId, result),
  onEvent: (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  openSettings: () => ipcRenderer.invoke('genesis:ia:open-settings'),
};

const settings = {
  status: () => ipcRenderer.invoke('genesis:ia:status'),
  setMode: (mode) => ipcRenderer.invoke('genesis:settings:set-mode', mode),
  saveKey: (key) => ipcRenderer.invoke('genesis:settings:save-key', key),
  clearKey: () => ipcRenderer.invoke('genesis:settings:clear-key'),
  login: () => ipcRenderer.invoke('genesis:settings:login'),
};

contextBridge.exposeInMainWorld(
  'genesisDesktop',
  isSettingsPage ? { version: '0.1.0', settings } : { version: '0.1.0', ia },
);
