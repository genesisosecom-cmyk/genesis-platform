import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Dos apps, un solo código:
 * - `vite` / `vite build`               → campus (index.html → dist/)
 * - `vite --mode admin` / `build:admin` → admin  (admin.html → dist-admin/)
 * Cada build solo incluye lo que importa su entrada, así el admin no viaja en el bundle del campus.
 */
function adminEntry(): Plugin {
  return {
    name: 'genesis-admin-entry',
    enforce: 'post',
    // En desarrollo, toda ruta del SPA sirve admin.html.
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const accept = req.headers.accept ?? '';
        if (req.method === 'GET' && accept.includes('text/html')) req.url = '/admin.html';
        next();
      });
    },
    // En el build, admin.html sale como index.html para que el hosting lo sirva en la raíz.
    generateBundle(_opts, bundle) {
      const html = bundle['admin.html'];
      if (html) html.fileName = 'index.html';
    },
  };
}

export default defineConfig(({ mode }) => {
  const isAdmin = mode === 'admin';
  return {
    plugins: [react(), tailwindcss(), ...(isAdmin ? [adminEntry()] : [])],
    resolve: {
      // Alias de shadcn: los componentes de bklit importan desde "@/…".
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: isAdmin ? { port: 5174 } : undefined,
    build: isAdmin
      ? { outDir: 'dist-admin', rollupOptions: { input: fileURLToPath(new URL('./admin.html', import.meta.url)) } }
      : { outDir: 'dist', rollupOptions: { input: { index: fileURLToPath(new URL('./index.html', import.meta.url)), admin: fileURLToPath(new URL('./admin.html', import.meta.url)) } } },
  };
});
