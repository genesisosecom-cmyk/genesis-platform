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

// Meta del alumno: el token se guarda cifrado en la compu y nunca vuelve a la web.
const meta = {
  status: () => ipcRenderer.invoke('genesis:meta:status'),
  saveToken: (token) => ipcRenderer.invoke('genesis:meta:save-token', token),
  clear: () => ipcRenderer.invoke('genesis:meta:clear'),
  setAdAccount: (id) => ipcRenderer.invoke('genesis:meta:set-account', id),
  /** Lectura a la Graph API (lista cerrada de rutas). */
  get: (path, params) => ipcRenderer.invoke('genesis:meta:get', path, params),
};

// La Fábrica Genesis de la compu del alumno. Aprobar, gastar y subir a Meta en pausa son botones del
// alumno (la app además pide confirmación en una ventana propia para lo que gasta o sube).
const fabrica = {
  status: () => ipcRenderer.invoke('genesis:fabrica:status'),
  elegirCarpeta: () => ipcRenderer.invoke('genesis:fabrica:elegir-carpeta'),
  prender: () => ipcRenderer.invoke('genesis:fabrica:prender'),
  apagar: () => ipcRenderer.invoke('genesis:fabrica:apagar'),
  ver: (nombre, args) => ipcRenderer.invoke('genesis:fabrica:ver', nombre, args),
  plantillas: () => ipcRenderer.invoke('genesis:fabrica:plantillas'),
  abrir: (archivo) => ipcRenderer.invoke('genesis:fabrica:abrir', archivo),
  guardarMarca: (input) => ipcRenderer.invoke('genesis:fabrica:guardar-marca', input),
  aprobar: (nombre, args) => ipcRenderer.invoke('genesis:fabrica:aprobar', nombre, args),
};

// Conexiones del alumno: el estado, las páginas para conectar y el avance de lo que hace la app.
const conexionesListeners = new Set();
ipcRenderer.on('genesis:conexiones:event', (_event, payload) => {
  for (const fn of conexionesListeners) {
    try {
      fn(payload);
    } catch (err) {
      console.error(err);
    }
  }
});
const conexiones = {
  estado: (forzar) => ipcRenderer.invoke('genesis:conexiones:estado', forzar === true),
  abrir: (cual) => ipcRenderer.invoke('genesis:conexiones:abrir', cual),
  loginClaude: () => ipcRenderer.invoke('genesis:conexiones:login-claude'),
  onEvent: (fn) => {
    conexionesListeners.add(fn);
    return () => conexionesListeners.delete(fn);
  },
};
meta.revisar = (marca, cuenta) => ipcRenderer.invoke('genesis:meta:revisar', marca, cuenta);
meta.subir = (conjunto, parcial) => ipcRenderer.invoke('genesis:meta:subir', conjunto, parcial === true);
meta.frenar = (id) => ipcRenderer.send('genesis:meta:frenar', id);
fabrica.preparar = () => ipcRenderer.invoke('genesis:fabrica:preparar');
fabrica.usarIncluida = () => ipcRenderer.invoke('genesis:fabrica:usar-incluida');
/** Guarda la clave de ApiMart o ElevenLabs en la Fábrica. Nunca vuelve. */
fabrica.guardarClave = (nombre, valor) => ipcRenderer.invoke('genesis:fabrica:guardar-clave', nombre, valor);
const shopify = {
  login: () => ipcRenderer.invoke('genesis:shopify:login'),
  organizaciones: () => ipcRenderer.invoke('genesis:shopify:organizaciones'),
  tiendas: (org) => ipcRenderer.invoke('genesis:shopify:tiendas', org),
  crearApp: (org, tienda) => ipcRenderer.invoke('genesis:shopify:crear-app', org, tienda),
  abrirInstalar: () => ipcRenderer.invoke('genesis:shopify:abrir-instalar'),
};

const settings = {
  status: () => ipcRenderer.invoke('genesis:ia:status'),
  setMode: (mode) => ipcRenderer.invoke('genesis:settings:set-mode', mode),
  saveKey: (key) => ipcRenderer.invoke('genesis:settings:save-key', key),
  clearKey: () => ipcRenderer.invoke('genesis:settings:clear-key'),
  login: () => ipcRenderer.invoke('genesis:settings:login'),
  installClaude: () => ipcRenderer.invoke('genesis:settings:install-claude'),
  /** Foto del campus para el fondo desenfocado del modal. */
  backdrop: () => ipcRenderer.invoke('genesis:settings:backdrop'),
  close: () => ipcRenderer.invoke('genesis:settings:close'),
  version: () => ipcRenderer.invoke('genesis:settings:version'),
  checkUpdates: () => ipcRenderer.invoke('genesis:settings:check-updates'),
};

const estadoListeners = new Set();
ipcRenderer.on('genesis:actualizacion:estado', (_event, estado) => {
  for (const fn of estadoListeners) {
    try {
      fn(estado);
    } catch (err) {
      console.error(err);
    }
  }
});

/** Ventana local de actualización: estado de la descarga, reiniciar o cerrar. */
const actualizacion = {
  estado: () => ipcRenderer.invoke('genesis:actualizacion:estado'),
  onEstado: (fn) => {
    estadoListeners.add(fn);
    return () => estadoListeners.delete(fn);
  },
  backdrop: () => ipcRenderer.invoke('genesis:actualizacion:backdrop'),
  cerrar: () => ipcRenderer.invoke('genesis:actualizacion:cerrar'),
  reiniciar: () => ipcRenderer.invoke('genesis:actualizacion:reiniciar'),
};

contextBridge.exposeInMainWorld(
  'genesisDesktop',
  isSettingsPage ? { version: '0.1.0', settings, actualizacion } : { version: '0.2.0', ia, meta, fabrica, conexiones, shopify, puede: { capturas: true } },
);

// Botón de IA en la barra del campus, al lado del avatar. El campus es una
// SPA en React: si vuelve a dibujar la barra, el botón se vuelve a poner.
if (!isSettingsPage) {
  const SPARK =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
  let button = null;

  async function refresh() {
    if (!button || !button.isConnected) return;
    try {
      const s = await ia.status();
      button.classList.toggle('is-on', Boolean(s.connected));
      button.title = s.connected ? 'IA conectada' : 'Conectar la IA';
      button.setAttribute('aria-label', button.title);
    } catch {
      // Si la app no contesta, el botón queda como "Conectar la IA".
    }
  }

  function mount() {
    const bar = document.querySelector('.topbar__user');
    if (!bar || bar.querySelector('.gd-ia-btn')) return;
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn gd-ia-btn';
    button.title = 'Conectar la IA';
    button.setAttribute('aria-label', button.title);
    button.innerHTML = `${SPARK}<span class="gd-dot"></span>`;
    button.addEventListener('click', () => ia.openSettings());
    bar.prepend(button);
    refresh();
  }

  window.addEventListener('DOMContentLoaded', () => {
    mount();
    new MutationObserver(mount).observe(document.body, { childList: true, subtree: true });
  });
  window.addEventListener('focus', refresh);
  ipcRenderer.on('genesis:ia:changed', refresh);
}
