import ReactDOM from 'react-dom/client';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import AdminLayout from '@/admin/AdminLayout';
import ContentPiecesPage from '@/admin/funnel/ContentPiecesPage';
import { AuthProvider } from '@/auth/AuthContext';
import { FunnelProvider } from '@/funnels/FunnelContext';
import { miniatura } from './supabase-falso';
import { tablas } from './datos';
import '@/styles.css';

tablas.social_posts.forEach((p) => { p.thumbnail_url = miniatura(p.thumbnail_url); });
if (location.hash.includes('sinclave')) { tablas.social_accounts = []; tablas.social_posts = []; tablas.social_days = []; tablas.social_sync = []; }
const estilo = document.createElement('style');
estilo.textContent = '.previa{position:relative;z-index:5;margin:0;padding:8px 16px;background:#f0641f;color:#1a0a02;font:600 12px/16px Inter,system-ui,sans-serif;text-align:center}';
document.head.append(estilo);
ReactDOM.createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={['/admin/piezas']}>
    <AuthProvider><FunnelProvider>
      <p className="previa">{__AVISO__}</p>
      <Routes>
        <Route path="admin" element={<AdminLayout />}>
          <Route path="piezas" element={<ContentPiecesPage />} />
          <Route path="*" element={<p className="muted">En la vista previa solo anda Orgánico, Contenido.</p>} />
        </Route>
        <Route path="*" element={<Navigate to="/admin/piezas" replace />} />
      </Routes>
    </FunnelProvider></AuthProvider>
  </MemoryRouter>,
);
declare const __AVISO__: string;

// Para revisar pantallas: #auto=Texto|Texto toca esos botones en orden (y "abajo:300" baja). Sin el #, no hace nada.
const auto = decodeURIComponent(location.hash).match(/auto=(.*)/)?.[1]?.split('|') ?? null;
if (auto) void (async () => {
  const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await espera(700);
  document.querySelector('.rail')?.setAttribute('aria-hidden', 'true');
  for (const t of auto) {
    const y = t.match(/^abajo:(\d+)$/)?.[1];
    if (y) { (document.querySelector('.modal__body') ?? document.scrollingElement)!.scrollTop = Number(y); await espera(300); continue; }
    const zona = document.querySelector('.modal') ?? document.querySelector('.admin__main')!;
    const b = [...zona.querySelectorAll<HTMLElement>('button, summary')].find((e) => e.offsetParent !== null && (e.textContent?.trim().startsWith(t) || e.getAttribute('aria-label') === t || (t.startsWith('~') && e.textContent?.includes(t.slice(1)))));
    if (b) b.click(); else console.warn('No encontré', t);
    await espera(500);
  }
})();
