// Va primero en main.js: fija quién es la app antes de que otro archivo pida su carpeta de datos.
import { app } from 'electron';
import path from 'node:path';
import { APP_ID, CARPETA_DATOS } from './config.js';

if (!process.env.GENESIS_DATOS) app.setPath('userData', path.join(app.getPath('appData'), CARPETA_DATOS));
else app.setPath('userData', process.env.GENESIS_DATOS);
if (process.platform === 'win32') app.setAppUserModelId(APP_ID);
