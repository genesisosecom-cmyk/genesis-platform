// Lo que el campus sabe de la app de escritorio donde está abierto: si Claude está conectado, la versión y si hay
// internet. Solo lo usa el campus de la app (src/App.tsx); el navegador no lo carga.
import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { desktop, desktopApp, desktopConexiones } from '../testbuilder/desktop';

export type EstadoClaude = 'revisando' | 'conectado' | 'sin-sesion' | 'sin-instalar' | null;

/** El Claude del alumno en vivo: se actualiza al volver a la ventana y cuando la app avisa que cambió. */
export function useClaude(): EstadoClaude {
  const [estado, setEstado] = useState<EstadoClaude>(() => (desktop() ? 'revisando' : null));
  useEffect(() => {
    const ia = desktop();
    if (!ia) return;
    let vivo = true;
    const revisar = () => ia.status()
      .then((s) => { if (vivo) setEstado(s.connected ? 'conectado' : s.installed ? 'sin-sesion' : 'sin-instalar'); })
      .catch(() => { if (vivo) setEstado((e) => (e === 'revisando' ? 'sin-sesion' : e)); });
    void revisar();
    window.addEventListener('focus', revisar);
    const soltar = ia.onChange?.(revisar);
    return () => { vivo = false; window.removeEventListener('focus', revisar); soltar?.(); };
  }, []);
  return estado;
}

export function useInternet() {
  const [hay, setHay] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setHay(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', on); };
  }, []);
  return hay;
}

const CADA = 30 * 60 * 1000;

/**
 * Le cuenta al admin con qué versión y sistema entró el alumno y qué tiene conectado. Solo estados: nada de chats,
 * cuentas, nombres ni claves. Al entrar y como mucho cada 30 minutos; si falla, no pasa nada.
 */
export function useAvisoDeUso(userId: string | undefined) {
  useEffect(() => {
    const app = desktopApp();
    if (!userId || !app?.version) return;
    let ultimo = 0;
    let vivo = true;
    const mandar = (conexiones: Record<string, string>) =>
      supabase.rpc('app_ping', { p_version: app.version, p_os: app.sistema, p_canal: app.canal, p_conexiones: conexiones }).then(() => undefined, () => undefined);
    const avisar = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - ultimo < CADA) return;
      ultimo = Date.now();
      const s = await desktop()?.status().catch(() => null);
      if (!vivo) return;
      await mandar(s ? { claude: s.connected ? 'conectado' : s.installed ? 'sin-sesion' : 'sin-instalar' } : {});
    };
    void avisar();
    document.addEventListener('visibilitychange', avisar);
    window.addEventListener('focus', avisar);
    // Meta, Shopify y la Fábrica se miran una sola vez y con la app ya tranquila, para no demorar la entrada.
    const despues = window.setTimeout(async () => {
      const s = await desktop()?.status().catch(() => null);
      if (!vivo || !s?.connected) return;
      const e = await desktopConexiones()?.estado().catch(() => null);
      if (!vivo || !e) return;
      await mandar({
        claude: 'conectado',
        meta: e.meta.estado,
        shopify: e.shopify.appCreada ? 'creada' : 'no',
        fabrica: e.fabrica.instalada ? (e.fabrica.faltan.length ? 'preparada' : 'lista') : 'no',
      });
    }, 90_000);
    return () => { vivo = false; window.clearTimeout(despues); document.removeEventListener('visibilitychange', avisar); window.removeEventListener('focus', avisar); };
  }, [userId]);
}
