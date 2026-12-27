// Proceso principal de la app de escritorio del campus Genesis.
import './identidad.js';
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ai from './ai-bridge.js';
import { authStatus, openInstallTerminal, openLoginTerminal } from './claude.js';
import { CAMPUS_ORIGIN, CAMPUS_START_URL, CANAL, CAMPUS_URL, LOGIN_HOSTS, VERCEL_BYPASS, isBlockedPath, isWebOnlyPath } from './config.js';
import * as store from './settings-store.js';
import * as meta from './meta.js';
import * as fabrica from './fabrica.js';
import * as conectores from './conectores.js';
import * as subidaMeta from './subida-meta.js';
import * as shopifyCli from './shopify-cli.js';
import { esModulos, protegerModulos, protegerVentana, saleDelVideo, sinVideoFlotante } from './proteccion.js';
import { cuidarConexion } from './sin-conexion.js';
import { limitarPermisos, politicaDeContenido } from './permisos.js';
import { sistema } from './sistema.js';
import { alCambiar, alVolverALaApp, buscarAhora, estadoActual, iniciarActualizaciones, reiniciarYActualizar } from './updater.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const preload = path.join(here, 'preload.cjs');
let campusWindow = null;
let conexion = null;
let settingsWindow = null;
let actualizacionWindow = null;

const secure = {
  preload,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
  // Versión, canal y sistema para el campus (los lee preload.cjs).
  additionalArguments: [`--genesis-app=${JSON.stringify({ version: app.getVersion(), canal: CANAL, sistema: sistema() })}`],
};

function isCampus(url) {
  try {
    return new URL(url).origin === CAMPUS_ORIGIN;
  } catch {
    return false;
  }
}

/** Versión de prueba: el inicio de sesión de Vercel para ver la vista previa (sin acceso a la app). */
function isLogin(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && LOGIN_HOSTS.includes(hostname);
  } catch {
    return false;
  }
}

/** Direcciones del mismo dominio que no son el campus del alumno (admin, landings, pagos): van al navegador. */
function esDeAfuera(url) {
  if (!isCampus(url)) return false;
  const { pathname } = new URL(url);
  return isBlockedPath(pathname) || isWebOnlyPath(pathname);
}

function isSettings(url) {
  return url.startsWith('file:') && url.includes('/settings/');
}

function isActualizacion(url) {
  return url.startsWith('file:') && url.includes('/actualizacion/');
}

/** Lo que no es del alumno se abre en el navegador y la app vuelve al inicio. */
function guardCampusUrl(win, url) {
  if (!isCampus(url)) return;
  const { pathname } = new URL(url);
  if (isBlockedPath(pathname) || isWebOnlyPath(pathname)) {
    shell.openExternal(url);
    win.loadURL(CAMPUS_URL);
  }
}

const isMac = process.platform === 'darwin';
const icon = path.join(here, 'assets', isMac ? 'icon.png' : 'icon.ico');
const BG = '#090705';
// Barra de título propia: en Windows los botones de minimizar, maximizar y
// cerrar quedan arriba a la derecha sobre el fondo del campus; en Mac, los
// semáforos arriba a la izquierda.
const TITLE_BAR = 36;
const frame = isMac
  ? { titleBarStyle: 'hiddenInset' }
  : { titleBarStyle: 'hidden', titleBarOverlay: { color: 'rgba(0, 0, 0, 0)', symbolColor: '#f3ece6', height: TITLE_BAR } };

/** Lo que se le agrega al campus adentro de la app. */
const CAMPUS_CSS = `
.topbar { -webkit-app-region: drag; }
.topbar a, .topbar button, .topbar input, .topbar select, .topbar .avatar { -webkit-app-region: no-drag; }
${isMac ? '.topbar { padding-left: calc(clamp(16px, 4vw, 48px) + 72px) !important; }' : '.topbar { padding-right: calc(clamp(16px, 4vw, 48px) + 144px) !important; }'}
/* Sin topbar (login, cambio de clave): una franja arriba para mover la ventana. */
html:not(:has(.topbar)) body::before { content: ""; position: fixed; top: 0; left: 0; right: 0; height: ${TITLE_BAR}px; -webkit-app-region: drag; z-index: 2147483000; }
/* El dashboard de admin y los SOPs del equipo no van en la app. */
.topbar__nav a[href="/admin"], .topbar__nav a[href="/sops"] { display: none !important; }
`;

/** Atajos que antes daba el menú. */
function shortcuts(win) {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = isMac ? input.meta : input.control;
    if (input.key === 'F5' || (mod && input.key.toLowerCase() === 'r')) {
      event.preventDefault();
      win.webContents.reload();
    } else if (mod && input.shift && input.key.toLowerCase() === 'i') {
      event.preventDefault();
      // Solo en desarrollo y en la de prueba: en la de los alumnos no se abre.
      if (!app.isPackaged || CANAL === 'prueba') win.webContents.toggleDevTools();
    }
  });
}

function createCampusWindow() {
  // En una notebook chica (1366x768) o con el zoom de Windows en 125 %, la medida cómoda no entra: se abre maximizada.
  const { width: ancho, height: alto } = screen.getPrimaryDisplay().workAreaSize;
  const chica = ancho < 1400 || alto < 880;
  const win = new BrowserWindow({
    width: Math.min(1360, ancho),
    height: Math.min(880, alto),
    minWidth: Math.min(900, ancho),
    minHeight: Math.min(560, alto),
    title: 'Genesis',
    icon,
    backgroundColor: BG,
    ...frame,
    webPreferences: secure,
  });
  if (chica) win.maximize();
  protegerModulos(win, CAMPUS_ORIGIN);
  conexion = cuidarConexion(win, { inicio: CAMPUS_START_URL, esCampus: isCampus });
  const enModulos = () => esModulos(win.webContents.getURL(), CAMPUS_ORIGIN);
  win.webContents.on('dom-ready', () => {
    if (isCampus(win.webContents.getURL())) win.webContents.insertCSS(CAMPUS_CSS);
  });
  win.webContents.setWindowOpenHandler(({ url, referrer }) => {
    if (enModulos() && saleDelVideo(url, referrer?.url, CAMPUS_ORIGIN)) return { action: 'deny' };
    // Un link al mismo campus abierto "en otra pestaña" se queda en la app: en el navegador sería la
    // vista previa de Vercel, que pide iniciar sesión. Lo del equipo (admin) sigue yendo al navegador.
    if (isCampus(url) && !esDeAfuera(url)) {
      win.loadURL(url);
      return { action: 'deny' };
    }
    if (url.startsWith('https://') || url.startsWith('mailto:')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if ((!isCampus(url) && !isLogin(url)) || esDeAfuera(url)) {
      event.preventDefault();
      if (enModulos() && saleDelVideo(url, event.initiator?.url, CAMPUS_ORIGIN)) return;
      if (url.startsWith('https://') || url.startsWith('mailto:')) shell.openExternal(url);
    }
  });
  // Una redirección del servidor tampoco puede sacar la ventana del campus (will-navigate no la ve).
  win.webContents.on('will-redirect', (event, url, _enPagina, esPrincipal) => {
    if (!esPrincipal || ((isCampus(url) || isLogin(url)) && !esDeAfuera(url))) return;
    event.preventDefault();
    if (url.startsWith('https://')) shell.openExternal(url);
  });
  // El campus es una SPA: los cambios de ruta no disparan will-navigate.
  win.webContents.on('did-navigate', (_e, url) => guardCampusUrl(win, url));
  win.webContents.on('did-navigate-in-page', (_e, url) => guardCampusUrl(win, url));
  shortcuts(win);
  // Al volver a la app se fija si salió una versión nueva (sin esperar al próximo turno de 15 minutos).
  win.on('focus', () => alVolverALaApp());
  win.loadURL(CAMPUS_START_URL);
  return win;
}

/** Le avisa al campus que cambió la conexión de la IA. */
function notifyIaChanged() {
  if (campusWindow && !campusWindow.isDestroyed()) campusWindow.webContents.send('genesis:ia:changed');
}

/** Las ventanas que se abren encima llevan una foto del campus de fondo: en Módulos se protegen igual. */
function protegerSiModulos(win, parent) {
  if (parent && esModulos(parent.webContents.getURL(), CAMPUS_ORIGIN)) protegerVentana(win, true);
}

/** Foto de la ventana del campus para el fondo desenfocado del modal de la IA. */
let settingsBackdrop = '';

/**
 * Ajustes de la IA como un modal: una ventana sin marco del tamaño exacto del campus, encima de él,
 * con una foto del campus desenfocada de fondo y la tarjeta en el medio. Sigue siendo una página local
 * de la app (la key se escribe acá y nunca pasa por la web del campus).
 */
async function openSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) return settingsWindow.focus();
  const parent = campusWindow && !campusWindow.isDestroyed() ? campusWindow : null;
  const bounds = parent?.getContentBounds() ?? { width: 1360, height: 880 };
  try {
    settingsBackdrop = parent ? (await parent.webContents.capturePage()).toDataURL() : '';
  } catch {
    settingsBackdrop = '';
  }
  settingsWindow = new BrowserWindow({
    ...bounds,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    title: 'Conectar la IA',
    icon,
    parent: parent ?? undefined,
    modal: Boolean(parent) && !isMac,
    backgroundColor: BG,
    webPreferences: secure,
  });
  const follow = () => {
    if (settingsWindow && !settingsWindow.isDestroyed() && parent && !parent.isDestroyed()) settingsWindow.setBounds(parent.getContentBounds());
  };
  parent?.on('move', follow);
  parent?.on('resize', follow);
  protegerSiModulos(settingsWindow, parent);
  settingsWindow.once('ready-to-show', () => settingsWindow?.show());
  settingsWindow.on('closed', () => {
    parent?.removeListener('move', follow);
    parent?.removeListener('resize', follow);
    settingsBackdrop = '';
    settingsWindow = null;
    notifyIaChanged();
    parent?.focus();
  });
  settingsWindow.loadFile(path.join(here, 'settings', 'index.html'));
}

/** Foto del campus para el fondo desenfocado de la ventana de actualización. */
let actualizacionBackdrop = '';
/** Versión que el alumno ya vio bajar y dejó seguir (no se vuelve a abrir hasta que esté lista). */
let vistaBajando = '';

/**
 * Aviso de versión nueva con el diseño del campus, en lugar del cuadro de Windows. Es una ventana
 * local sin marco encima del campus, igual que el modal de la IA: muestra el avance de la descarga
 * y, al terminar, "Reiniciar ahora" o "Después".
 */
async function openActualizacion() {
  if (actualizacionWindow && !actualizacionWindow.isDestroyed()) {
    actualizacionWindow.webContents.send('genesis:actualizacion:estado', estadoActual());
    return actualizacionWindow.focus();
  }
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
  const parent = campusWindow && !campusWindow.isDestroyed() ? campusWindow : null;
  const bounds = parent?.getContentBounds() ?? { width: 1360, height: 880 };
  try {
    actualizacionBackdrop = parent ? (await parent.webContents.capturePage()).toDataURL() : '';
  } catch {
    actualizacionBackdrop = '';
  }
  actualizacionWindow = new BrowserWindow({
    ...bounds,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    title: 'Actualización del campus',
    icon,
    parent: parent ?? undefined,
    modal: Boolean(parent) && !isMac,
    backgroundColor: BG,
    webPreferences: secure,
  });
  const follow = () => {
    if (actualizacionWindow && !actualizacionWindow.isDestroyed() && parent && !parent.isDestroyed()) actualizacionWindow.setBounds(parent.getContentBounds());
  };
  parent?.on('move', follow);
  parent?.on('resize', follow);
  protegerSiModulos(actualizacionWindow, parent);
  actualizacionWindow.once('ready-to-show', () => actualizacionWindow?.show());
  actualizacionWindow.on('closed', () => {
    parent?.removeListener('move', follow);
    parent?.removeListener('resize', follow);
    const e = estadoActual();
    if (e.fase === 'bajando') vistaBajando = e.version || '';
    actualizacionBackdrop = '';
    actualizacionWindow = null;
    parent?.focus();
  });
  actualizacionWindow.loadFile(path.join(here, 'actualizacion', 'index.html'));
}

/** Cada cambio de la actualización: se muestra si hay algo nuevo para el alumno. */
alCambiar((e) => {
  if (actualizacionWindow && !actualizacionWindow.isDestroyed()) {
    actualizacionWindow.webContents.send('genesis:actualizacion:estado', e);
    return;
  }
  if (e.fase === 'lista') openActualizacion();
  else if (e.fase === 'bajando' && e.version !== vistaBajando && (e.porcentaje || 0) < 1) openActualizacion();
});

/** "Buscar actualizaciones" del menú o del cuadro de la IA: siempre muestra la ventana. */
async function buscarActualizaciones() {
  await openActualizacion();
  await buscarAhora();
}

function buildMenu() {
  // En Windows sin barra de menú (IA, Edit, View, Window). En Mac el menú va
  // en la barra del sistema y hace falta para copiar y pegar.
  if (!isMac) return Menu.setApplicationMenu(null);
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { label: 'IA', submenu: [{ label: 'Conectar la IA…', click: openSettings }, { label: 'Buscar actualizaciones…', click: () => buscarActualizaciones() }] },
      { role: 'windowMenu' },
    ]),
  );
}

/** La última respuesta buena de Claude Code: si una revisión no contesta, no se muestra "desconectado" por eso. */
let ultimoLoggedIn = null;

async function iaStatus() {
  const mode = store.getMode();
  const status = await authStatus(store.claudeEnv());
  if (status.error) status.loggedIn = ultimoLoggedIn === true;
  else if (status.installed) ultimoLoggedIn = status.loggedIn;
  return {
    mode,
    hasApiKey: store.hasApiKey(),
    installed: status.installed,
    claudeSource: status.source,
    // Con API key la sesión de Claude Code no hace falta.
    connected: mode === 'apiKey' ? store.hasApiKey() && status.installed : status.loggedIn,
    // Está instalado pero no contesta: casi siempre es una versión vieja o una instalación a medias.
    noContesta: Boolean(status.installed && status.error),
    authMethod: status.authMethod,
  };
}

/** Solo el campus y la ventana de ajustes pueden hablar con la app. */
function fromCampus(event) {
  // Las otras páginas del dominio (landings, formularios, admin) no: aunque se abrieran acá, no hablan con la app.
  const url = event.senderFrame?.url ?? '';
  return isCampus(url) && !esDeAfuera(url);
}
function fromSettings(event) {
  return isSettings(event.senderFrame?.url ?? '');
}

function fromActualizacion(event) {
  return isActualizacion(event.senderFrame?.url ?? '');
}

/** Ventana de la app para que el alumno confirme (no la puede contestar la web ni la IA). */
async function confirmar(titulo, detalle, { casilla, titulo: ventana = 'Fábrica Genesis' } = {}) {
  const r = await dialog.showMessageBox(campusWindow ?? undefined, {
    type: 'question',
    buttons: ['Sí, dale', 'Cancelar'],
    defaultId: 1,
    cancelId: 1,
    title: ventana,
    message: titulo,
    detail: String(detalle || '').slice(0, 1500),
    ...(casilla ? { checkboxLabel: casilla, checkboxChecked: false } : {}),
  });
  return casilla ? { ok: r.response === 0, casilla: r.checkboxChecked } : r.response === 0;
}

/** Eventos de las conexiones (avance de la Fábrica, de Shopify y de la subida a Meta) para el campus. */
function avisarConexiones(payload) {
  if (campusWindow && !campusWindow.isDestroyed()) campusWindow.webContents.send('genesis:conexiones:event', payload);
}

const workspaceIa = () => path.join(app.getPath('userData'), 'ia');

/** Una sola vez por cosa: un doble clic no arranca dos subidas ni dos instalaciones. */
const enCurso = new Set();
async function unaVez(clave, fn) {
  if (enCurso.has(clave)) throw new Error('Eso ya se está haciendo. Esperá a que termine.');
  enCurso.add(clave);
  try {
    return await fn();
  } finally {
    enCurso.delete(clave);
  }
}
/** La última app de Shopify que creó la app (para abrir su instalación sin que la web elija el link). */
let instalarShopify = null;

/** Los planes de Claude, para quien todavía no tiene uno pago. */
const PLANES_CLAUDE = 'https://claude.com/pricing';

/** Páginas que el campus puede abrir en el navegador para una conexión (lista cerrada, nada que venga de la web). */
const PAGINAS = {
  'claude-conectores': 'https://claude.ai/customize/connectors',
  'meta-business': 'https://business.facebook.com/',
  'meta-eventos': 'https://business.facebook.com/events_manager2',
  'meta-anuncios': 'https://adsmanager.facebook.com/adsmanager/manage/campaigns',
  apimart: 'https://apimart.ai/',
  elevenlabs: 'https://elevenlabs.io/app/settings/api-keys',
  'shopify-admin': 'https://admin.shopify.com/',
};

function registerIpc() {
  ipcMain.handle('genesis:ia:status', (event) => {
    if (!fromCampus(event) && !fromSettings(event)) throw new Error('No permitido');
    return iaStatus();
  });

  ipcMain.handle('genesis:ia:run', (event, request) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    const requestId = randomUUID();
    const sender = event.sender;
    const send = (payload) => {
      if (!sender.isDestroyed()) sender.send('genesis:ia:event', payload);
    };
    // Arranca después de devolver el id, así la ventana ya sabe qué eventos son de este pedido.
    setImmediate(() => {
      ai.run({
        requestId,
        request,
        env: store.claudeEnv(),
        workspace: path.join(app.getPath('userData'), 'ia'),
        send,
        // Claude in Chrome: cada sitio nuevo lo aprueba el alumno en una ventana de la app.
        aprobarSitio: (host) =>
          confirmar(`Dejar que Claude abra ${host} en tu Chrome?`, 'Vas a ver lo que hace en una pestaña de tu Chrome y podés frenarlo cuando quieras. Las contraseñas, los códigos, aceptar términos y pagar los hacés vos.', { titulo: 'Claude in Chrome' }),
      });
    });
    return { requestId };
  });

  ipcMain.on('genesis:ia:cancel', (event, requestId) => {
    if (fromCampus(event)) ai.cancel(requestId);
  });

  ipcMain.on('genesis:ia:action-result', (event, callId, result) => {
    if (fromCampus(event)) ai.resolveAction(callId, result);
  });

  // Meta del alumno: el token entra desde el campus y no vuelve a salir.
  ipcMain.handle('genesis:meta:status', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return meta.status();
  });
  ipcMain.handle('genesis:meta:save-token', (event, token) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return meta.saveToken(token);
  });
  ipcMain.handle('genesis:meta:clear', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return meta.clearToken();
  });
  ipcMain.handle('genesis:meta:set-account', (event, id) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return meta.setAdAccount(id);
  });
  ipcMain.handle('genesis:meta:get', (event, p, params) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return meta.get(p, params);
  });

  // La Fábrica Genesis de la compu del alumno (ver fabrica.js).
  ipcMain.handle('genesis:fabrica:status', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return fabrica.estado();
  });
  ipcMain.handle('genesis:fabrica:elegir-carpeta', async (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    const r = await dialog.showOpenDialog(campusWindow ?? undefined, { title: 'Elegí la carpeta de la Fábrica Genesis', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return fabrica.estado();
    fabrica.elegirRuta(r.filePaths[0]);
    return fabrica.estado();
  });
  ipcMain.handle('genesis:fabrica:prender', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return fabrica.prender();
  });
  ipcMain.handle('genesis:fabrica:apagar', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return fabrica.apagar();
  });
  ipcMain.handle('genesis:fabrica:ver', (event, nombre, args) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return fabrica.ver(nombre, args);
  });
  ipcMain.handle('genesis:fabrica:abrir', (event, archivo) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return fabrica.abrir(archivo);
  });
  ipcMain.handle('genesis:fabrica:plantillas', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return fabrica.plantillas();
  });
  // Cargar la marca: lo que define adónde van los anuncios y cuánto se gasta lo confirma el alumno en la app.
  ipcMain.handle('genesis:fabrica:guardar-marca', async (event, input) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    const plan = fabrica.planMarca(input);
    if (plan.sensibles.length) {
      const r = await confirmar(
        plan.existe ? `Cambiar datos de la marca "${plan.id}" en la Fábrica?` : `Cargar la marca "${plan.id}" en la Fábrica?`,
        plan.sensibles.map((x) => (x.antes == null ? `${x.campo}: ${x.despues}` : `${x.campo}: ${x.antes} → ${x.despues}`)).join('\n'),
      );
      if (!r) return { ok: false, cancelado: true, aviso: 'El alumno no confirmó los datos de la marca.' };
    }
    return fabrica.aplicarMarca(plan);
  });
  // Lo que aprueba, gasta o sube a Meta en pausa: un botón del alumno en el campus y, además, una ventana de
  // la app con lo que dice la Fábrica (no lo que manda la web).
  ipcMain.handle('genesis:fabrica:aprobar', async (event, nombre, args) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    const pregunta = await fabrica.detalleParaConfirmar(nombre, args);
    if (pregunta && !(await confirmar(pregunta.titulo, pregunta.detalle))) return { ok: false, cancelado: true };
    // Lo que se confirmó es lo que se manda (por ejemplo, el monto que pide la Fábrica para ampliar).
    return fabrica.aprobar(nombre, pregunta?.args ?? args);
  });

  // ---------- conexiones del alumno (asistente de primera vez y Configuración) ----------
  ipcMain.handle('genesis:conexiones:estado', async (event, forzar) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    const [claude, metaC, fab] = await Promise.all([
      iaStatus(),
      conectores.detectarMeta({ env: store.claudeEnv(), workspace: workspaceIa(), forzar: forzar === true }).catch((e) => ({ estado: 'error', mensaje: e.message })),
      fabrica.estado().catch((e) => ({ instalada: false, error: e.message })),
    ]);
    // Del conector de Meta solo vuelve el estado y su nombre: la dirección queda en la app.
    const meta = { estado: metaC.estado, nombre: metaC.nombre ?? null, mensaje: metaC.mensaje ?? null, puedeSubir: (metaC.subida?.length ?? 0) >= conectores.META_SUBIDA.length };
    return { claude, meta, fabrica: fab, shopify: shopifyCli.estado() };
  });
  ipcMain.handle('genesis:conexiones:abrir', (event, cual) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    const url = PAGINAS[cual];
    if (!url) throw new Error('Página no permitida.');
    shell.openExternal(url);
    return { ok: true };
  });
  ipcMain.handle('genesis:conexiones:login-claude', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return openLoginTerminal();
  });

  // Meta por el conector: revisar solo lee; subir pide la ventana de la app con el plan de la Fábrica.
  ipcMain.handle('genesis:meta:revisar', (event, marca, cuenta) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return unaVez('meta', async () => {
    await fabrica.prender();
    return subidaMeta.revisar({ marca: String(marca || ''), cuenta: cuenta ? String(cuenta) : null, env: store.claudeEnv(), workspace: workspaceIa(), send: (e) => avisarConexiones({ origen: 'meta', ...e }) });
    });
  });
  ipcMain.handle('genesis:meta:subir', (event, conjunto, parcial) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return unaVez('meta', () => subirAMeta(String(conjunto || ''), parcial === true));
  });
  async function subirAMeta(conjunto, parcial) {
    await fabrica.prender();
    // Primero la vista previa (no cambia nada); el plan de verdad se pide recién con el sí del alumno.
    const vista = await subidaMeta.plan(conjunto, parcial, true);
    const r = await confirmar(`Subir ${vista.anuncios.length} anuncios de ${vista.nombreMarca} a Meta en pausa?`, subidaMeta.resumen(vista), {
      titulo: 'Subir a Meta',
      casilla: 'Las piezas tienen imágenes, voces o videos hechos con IA (Meta lo pide declarar en algunos países)',
    });
    if (!r.ok) return { ok: false, cancelado: true };
    const plan = await subidaMeta.plan(conjunto, parcial);
    if (!subidaMeta.mismoPlan(vista, plan)) throw new Error('El conjunto cambió mientras lo mirabas. Tocá de nuevo para ver cómo queda.');
    return subidaMeta.subir({ p: plan, ia: r.casilla, env: store.claudeEnv(), workspace: workspaceIa(), send: (e) => avisarConexiones({ origen: 'meta', ...e }) });
  }
  ipcMain.on('genesis:meta:frenar', (event, id) => {
    if (fromCampus(event)) subidaMeta.frenar(id);
  });

  // La Fábrica que viene con la app y las claves que el alumno pega (nunca vuelven).
  ipcMain.handle('genesis:fabrica:preparar', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return unaVez('fabrica', () => fabrica.prepararIncluida((a) => avisarConexiones({ origen: 'fabrica', ...a })));
  });
  ipcMain.handle('genesis:fabrica:usar-incluida', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    fabrica.usarIncluida();
    return fabrica.estado();
  });
  ipcMain.handle('genesis:fabrica:guardar-clave', async (event, nombre, valor) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    fabrica.guardarClave(String(nombre || ''), valor);
    return fabrica.estado();
  });

  // Shopify por su CLI oficial.
  ipcMain.handle('genesis:shopify:login', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return unaVez('shopify', () => shopifyCli.iniciarSesion((a) => {
      // El link de inicio de sesión de Shopify se abre en el navegador del alumno, solo si es de Shopify.
      if (a.paso === 'login' && !a.abierto && /^https:\/\/accounts\.shopify\.com\//.test(a.url)) shell.openExternal(a.url);
      avisarConexiones({ origen: 'shopify', ...a });
    }));
  });
  ipcMain.handle('genesis:shopify:organizaciones', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return shopifyCli.organizaciones();
  });
  ipcMain.handle('genesis:shopify:tiendas', (event, org) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    return shopifyCli.tiendas(org);
  });
  ipcMain.handle('genesis:shopify:crear-app', async (event, org, tienda) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    const ok = await confirmar(`Crear la app "Genesis Campus" en tu Shopify?`, `Se crea en tu organización de Shopify con los permisos que usa Mi tienda (${shopifyCli.PERMISOS.join(', ')}). Después la instalás vos en ${tienda} con el botón Instalar de Shopify.`, { titulo: 'Shopify' });
    if (!ok) return { ok: false, cancelado: true };
    const r = await unaVez('shopify', () => shopifyCli.crearApp({ org, tienda }, (a) => avisarConexiones({ origen: 'shopify', ...a })));
    instalarShopify = r.instalar;
    // El Client ID y el secreto van al campus para conectar Mi tienda (lo mismo que hoy pega el alumno a mano).
    return { ok: true, clientId: r.clientId, secret: r.secret, tienda: r.tienda };
  });
  ipcMain.handle('genesis:shopify:abrir-instalar', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    if (!instalarShopify) throw new Error('Primero creá la app de Shopify.');
    shell.openExternal(instalarShopify);
    return { ok: true };
  });

  ipcMain.handle('genesis:ia:open-settings', (event) => {
    if (fromCampus(event)) openSettings();
  });

  ipcMain.handle('genesis:app:buscar-actualizaciones', (event) => {
    if (!fromCampus(event)) throw new Error('No permitido');
    buscarActualizaciones();
    return true;
  });
  ipcMain.handle('genesis:sin-conexion:reintentar', (event) => {
    const url = event.senderFrame?.url ?? '';
    if (!url.startsWith('file:') || !url.includes('/sin-conexion/')) throw new Error('No permitido');
    return conexion?.reintentar() ?? false;
  });

  // Ajustes de la IA (solo desde la ventana local de ajustes).
  ipcMain.handle('genesis:settings:ver-planes', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    shell.openExternal(PLANES_CLAUDE);
    return true;
  });
  ipcMain.handle('genesis:settings:backdrop', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    return settingsBackdrop;
  });
  ipcMain.handle('genesis:settings:version', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    return app.getVersion();
  });
  ipcMain.handle('genesis:settings:check-updates', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    buscarActualizaciones();
    return true;
  });

  // Ventana de actualización (solo desde la página local de actualización).
  ipcMain.handle('genesis:actualizacion:estado', (event) => {
    if (!fromActualizacion(event)) throw new Error('No permitido');
    return estadoActual();
  });
  ipcMain.handle('genesis:actualizacion:backdrop', (event) => {
    if (!fromActualizacion(event)) throw new Error('No permitido');
    return actualizacionBackdrop;
  });
  ipcMain.handle('genesis:actualizacion:cerrar', (event) => {
    if (!fromActualizacion(event)) throw new Error('No permitido');
    if (actualizacionWindow && !actualizacionWindow.isDestroyed()) actualizacionWindow.close();
  });
  ipcMain.handle('genesis:actualizacion:reiniciar', (event) => {
    if (!fromActualizacion(event)) throw new Error('No permitido');
    return reiniciarYActualizar();
  });
  ipcMain.handle('genesis:settings:close', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
  });
  ipcMain.handle('genesis:settings:set-mode', (event, mode) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    store.setMode(mode);
    notifyIaChanged();
    return iaStatus();
  });
  ipcMain.handle('genesis:settings:save-key', (event, key) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    store.saveApiKey(key);
    notifyIaChanged();
    return iaStatus();
  });
  ipcMain.handle('genesis:settings:clear-key', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    store.clearApiKey();
    notifyIaChanged();
    return iaStatus();
  });
  ipcMain.handle('genesis:settings:install-claude', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    return openInstallTerminal();
  });
  ipcMain.handle('genesis:settings:login', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    return openLoginTerminal();
  });
}

// Una sola ventana por app: abrirla otra vez trae la que ya está (dos a la vez se pisan la sesión y la actualización).
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => {
  if (!campusWindow || campusWindow.isDestroyed()) return;
  if (campusWindow.isMinimized()) campusWindow.restore();
  campusWindow.focus();
});

app.whenReady().then(() => {
  // Versión de prueba: cada pedido a la vista previa lleva la clave de Vercel, así no pide login.
  if (VERCEL_BYPASS) {
    session.defaultSession.webRequest.onBeforeSendHeaders({ urls: [`${CAMPUS_ORIGIN}/*`] }, (d, cb) => {
      cb({ requestHeaders: { ...d.requestHeaders, 'x-vercel-protection-bypass': VERCEL_BYPASS } });
    });
  }
  sinVideoFlotante(session.defaultSession, CAMPUS_ORIGIN, politicaDeContenido({ local: CAMPUS_ORIGIN.startsWith('http://localhost') }));
  limitarPermisos(session.defaultSession);
  registerIpc();
  buildMenu();
  campusWindow = createCampusWindow();
  iniciarActualizaciones();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) campusWindow = createCampusWindow();
  });
});

app.on('before-quit', () => fabrica.alSalir());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
