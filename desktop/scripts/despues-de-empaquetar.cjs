// electron-builder (afterPack): copia npm entero a resources/npm.
// Como extraResources, electron-builder le saca las carpetas node_modules y npm no arranca sin ellas.
const { cpSync, existsSync, rmSync } = require('node:fs');
const path = require('node:path');

exports.default = async function despuesDeEmpaquetar(context) {
  const origen = path.join(__dirname, '..', 'build', 'npm');
  if (!existsSync(path.join(origen, 'node_modules', 'semver', 'package.json'))) {
    throw new Error('Falta build/npm completo: corré scripts/empaquetar-fabrica.mjs antes de armar la app.');
  }
  const resources =
    typeof context.packager.getResourcesDir === 'function'
      ? context.packager.getResourcesDir(context.appOutDir)
      : path.join(context.appOutDir, 'resources');
  const destino = path.join(resources, 'npm');
  rmSync(destino, { recursive: true, force: true });
  cpSync(origen, destino, { recursive: true });
  console.log(`  • npm copiado entero a ${path.relative(context.appOutDir, destino)}`);
};
