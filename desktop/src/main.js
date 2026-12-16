// Proceso principal de la app de escritorio del campus Genesis.
import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ai from './ai-bridge.js';
import { authStatus, openLoginTerminal } from './claude.js';
import { CAMPUS_ORIGIN, CAMPUS_URL, isBlockedPath, isWebOnlyPath } from './config.js';
import * as store from './settings-store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const preload = path.join(here, 'preload.cjs');
let campusWindow = null;
let settingsWindow = null;

const secure = {
  preload,
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  webSecurity: true,
};

function isCampus(url) {
  try {
    return new URL(url).origin === CAMPUS_ORIGIN;
  } catch {
    return false;
  }
}

function isSettings(url) {
  return url.startsWith('file:') && url.includes('/settings/');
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

function createCampusWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: 'Genesis Campus',
    backgroundColor: '#0b0b0f',
    webPreferences: secure,
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('mailto:')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isCampus(url)) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('mailto:')) shell.openExternal(url);
    }
  });
  // El campus es una SPA: los cambios de ruta no disparan will-navigate.
  win.webContents.on('did-navigate', (_e, url) => guardCampusUrl(win, url));
  win.webContents.on('did-navigate-in-page', (_e, url) => guardCampusUrl(win, url));
  win.loadURL(CAMPUS_URL);
  return win;
}

function openSettings() {
  if (settingsWindow && !settingsWindow.isDestroyed()) return settingsWindow.focus();
  settingsWindow = new BrowserWindow({
    width: 560,
    height: 640,
    resizable: false,
    title: 'Conectar la IA',
    parent: campusWindow ?? undefined,
    backgroundColor: '#0b0b0f',
    webPreferences: secure,
  });
  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.loadFile(path.join(here, 'settings', 'index.html'));
}

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: 'IA',
      submenu: [
        { label: 'Conectar la IA…', click: openSettings },
        { type: 'separator' },
        { label: 'Volver al inicio del campus', click: () => campusWindow?.loadURL(CAMPUS_URL) },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function iaStatus() {
  const mode = store.getMode();
  const status = await authStatus(store.claudeEnv());
  return {
    mode,
    hasApiKey: store.hasApiKey(),
    installed: status.installed,
    claudeSource: status.source,
    // Con API key la sesión de Claude Code no hace falta.
    connected: mode === 'apiKey' ? store.hasApiKey() && status.installed : status.loggedIn,
    authMethod: status.authMethod,
  };
}

/** Solo el campus y la ventana de ajustes pueden hablar con la app. */
function fromCampus(event) {
  return isCampus(event.senderFrame?.url ?? '');
}
function fromSettings(event) {
  return isSettings(event.senderFrame?.url ?? '');
}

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
    ai.run({
      requestId,
      request,
      env: store.claudeEnv(),
      workspace: path.join(app.getPath('userData'), 'ia'),
      send,
    });
    return { requestId };
  });

  ipcMain.on('genesis:ia:cancel', (event, requestId) => {
    if (fromCampus(event)) ai.cancel(requestId);
  });

  ipcMain.on('genesis:ia:action-result', (event, callId, result) => {
    if (fromCampus(event)) ai.resolveAction(callId, result);
  });

  ipcMain.handle('genesis:ia:open-settings', (event) => {
    if (fromCampus(event)) openSettings();
  });

  // Ajustes de la IA (solo desde la ventana local de ajustes).
  ipcMain.handle('genesis:settings:set-mode', (event, mode) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    store.setMode(mode);
    return iaStatus();
  });
  ipcMain.handle('genesis:settings:save-key', (event, key) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    store.saveApiKey(key);
    return iaStatus();
  });
  ipcMain.handle('genesis:settings:clear-key', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    store.clearApiKey();
    return iaStatus();
  });
  ipcMain.handle('genesis:settings:login', (event) => {
    if (!fromSettings(event)) throw new Error('No permitido');
    return openLoginTerminal();
  });
}

app.whenReady().then(() => {
  registerIpc();
  buildMenu();
  campusWindow = createCampusWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) campusWindow = createCampusWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
