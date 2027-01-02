// El "git" mínimo que usa SOLO la herramienta de Shopify dentro de la app.
//
// "shopify app init" baja su plantilla con git, y la mayoría de las compus con Windows no lo tienen ("Git is
// necessary in the environment to continue"). Además, la plantilla que baja trae una app de preguntas
// frecuentes que el campus no usa. Acá "clone" deja un proyecto vacío, con los permisos del campus, sin
// bajar nada; lo demás que pide la CLI (--version, init, checkout) no tiene nada que hacer.
// shopify-cli.js lo copia a la carpeta de herramientas de Shopify: ningún otro programa lo encuentra.
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
if (args[0] === '--version') {
  console.log('git version 2.45.0');
} else if (args[0] === 'clone') {
  const destino = args[args.length - 1];
  fs.mkdirSync(destino, { recursive: true });
  fs.writeFileSync(path.join(destino, 'package.json'), JSON.stringify({ name: 'genesis-campus', version: '1.0.0', private: true }, null, 2));
  fs.writeFileSync(
    path.join(destino, 'shopify.app.toml'),
    `client_id = ""
name = ""
application_url = "https://shopify.dev/apps/default-app-home"
embedded = true

[webhooks]
api_version = "2026-04"

[access_scopes]
scopes = "${String(process.env.GENESIS_SHOPIFY_PERMISOS || '').replace(/[^a-z_,]/g, '')}"

[auth]
redirect_urls = [ "https://shopify.dev/apps/default-app-home/api/auth" ]
`,
  );
} else if (!['init', 'checkout'].includes(args[0])) {
  // Nada más debería pedirse: que se note si una versión nueva de la CLI necesita otra cosa.
  console.error(`git: "${args[0]}" no está disponible en la app de Genesis`);
  process.exit(1);
}
