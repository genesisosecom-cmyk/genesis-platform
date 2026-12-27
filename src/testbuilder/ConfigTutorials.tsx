import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { setConnection, type TbConnection } from './api';
import { Asistente, FabricaPreparar, LoHaceClaude, MetaConector, ShopifyAuto } from './Conexiones';
import { desktop, desktopConexiones, desktopFabrica, desktopShopify } from './desktop';
import MetaConnect from './MetaConnect';
import { partDone, TUTORIALS, type Tutorial } from './tutorials';
import { SHOPIFY_FN } from '../lib/functions';
import VerTutorial from '../ayuda/VerTutorial';
import { tutorialDe } from '../ayuda/tutoriales';

/**
 * Los tutoriales de conexión, con el estado de cada uno y su botón para verificar. Con `ids`, solo esos
 * (los del paso en que está el alumno, arriba del chat de ese agente).
 */
export default function ConfigTutorials({ connections, onChange, ids, titulo }: { connections: TbConnection[]; onChange: () => void; ids?: string[]; titulo?: string }) {
  const lista = ids ? TUTORIALS.filter((t) => ids.includes(t.id)) : TUTORIALS;
  const [open, setOpen] = useState<string | null>(() => (ids ? (lista.find((t) => !partDone(connections.find((c) => c.provider === t.provider)?.detail, t.part))?.id ?? null) : null));
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});
  const conn = (t: Tutorial) => connections.find((c) => c.provider === t.provider);
  const done = (t: Tutorial) => partDone(conn(t)?.detail, t.part);

  const mark = async (t: Tutorial, ok: boolean, extra: Record<string, unknown> = {}) => {
    const prev = conn(t);
    const parts = { ...((prev?.detail?.parts ?? {}) as Record<string, boolean>), [t.part]: ok };
    const needed = TUTORIALS.filter((x) => x.provider === t.provider).map((x) => x.part);
    const all = needed.every((p) => parts[p]);
    await setConnection(t.provider, all ? 'conectado' : 'pendiente', { ...(prev?.detail ?? {}), ...extra, parts });
    onChange();
  };

  const verify = async (t: Tutorial) => {
    setBusy(t.id);
    setMsg((m) => ({ ...m, [t.id]: '' }));
    try {
      if (t.verify === 'claude') {
        const ia = desktop();
        if (!ia) throw new Error('Abrí el campus desde la app de escritorio de Genesis y probá de nuevo.');
        const st = await ia.status();
        if (!st.installed) throw new Error('La app no encuentra Claude. Revisá la instalación desde la configuración de la app.');
        if (!st.connected) {
          setMsg((m) => ({ ...m, [t.id]: 'Falta iniciar sesión con tu cuenta de Claude. Te abro la configuración de la app.' }));
          await ia.openSettings().catch(() => {});
          return;
        }
        await mark(t, true, { metodo: st.authMethod ?? st.mode });
        setMsg((m) => ({ ...m, [t.id]: 'Listo, tu Claude está conectado.' }));
      } else if (t.verify === 'shopify') {
        const { data, error } = await supabase.functions.invoke(SHOPIFY_FN, { body: { action: 'status' } });
        if (error) throw new Error('No se pudo consultar la conexión con Shopify.');
        const d = data as { conectada?: boolean; tienda?: { dominio?: string }; faltan_permisos_armado?: string[] } | null;
        const ok = Boolean(d?.conectada);
        const faltan = d?.faltan_permisos_armado ?? [];
        await mark(t, ok, ok ? { tienda: d?.tienda?.dominio ?? null, faltan_permisos_armado: faltan } : {});
        setMsg((m) => ({
          ...m,
          [t.id]: !ok ? 'Todavía no está conectada. Seguí los pasos en Mi tienda.'
            : faltan.length ? `Tu tienda está conectada, pero para que el agente la arme le faltan estos permisos a la app: ${faltan.join(', ')}.`
            : 'Listo, tu tienda está conectada y lista para que el agente la arme.',
        }));
      } else if (t.verify === 'meta') {
        const cx = desktopConexiones();
        if (!cx) throw new Error('Abrí el campus desde la app de escritorio de Genesis (versión 0.4 o más nueva) y probá de nuevo.');
        const e = await cx.estado(true);
        const ok = e.meta.estado === 'conectado';
        await mark(t, ok, ok ? { meta: { via: 'conector', nombre: e.meta.nombre, puedeSubir: e.meta.puedeSubir } } : {});
        setMsg((m) => ({ ...m, [t.id]: ok ? 'Listo: tu Claude tiene el conector de Meta.' : 'Todavía no encuentro el conector de Meta en tu cuenta de Claude.' }));
      } else if (t.verify === 'fabrica') {
        const fab = desktopFabrica();
        if (!fab) throw new Error('Abrí el campus desde la app de escritorio de Genesis (la versión con la Fábrica) y probá de nuevo.');
        let st = await fab.status();
        if (!st.instalada && st.appLaTrae && fab.preparar) {
          throw new Error('Tocá "Preparar la Fábrica" y después volvé a verificar.');
        }
        if (!st.instalada) {
          st = await fab.elegirCarpeta();
          if (!st.instalada) throw new Error('No encontré la Fábrica en esta compu. Seguí los pasos de instalación y probá de nuevo.');
        }
        // Instalada con Node y las claves alcanza: la marca la carga Creativos después.
        const faltan = st.faltan.filter((f) => !f.startsWith('cargar la marca'));
        await mark(t, faltan.length === 0, { fabrica: { version: st.version ?? null, marcas: st.marcas } });
        setMsg((m) => ({ ...m, [t.id]: faltan.length ? `La Fábrica está instalada, pero falta: ${faltan.join('; ')}.` : 'Listo, la Fábrica está instalada y con sus claves. La marca la carga el agente de Creativos.' }));
      } else {
        await mark(t, !done(t));
      }
    } catch (e) {
      setMsg((m) => ({ ...m, [t.id]: e instanceof Error ? e.message : 'No se pudo verificar.' }));
    } finally {
      setBusy(null);
    }
  };

  const count = lista.filter(done).length;

  return (
    <div className={`tbt${ids ? ' tbt--paso' : ''}`}>
      {!ids && <Asistente onAbrir={(id) => setOpen(id)} />}
      {titulo ? <p className="tbt__count"><strong>{titulo}</strong></p> : !ids && <p className="tbt__count"><strong>{count} de {lista.length}</strong> listos. Los agentes te avisan si les falta algo de esto para trabajar.</p>}
      <ol className="tbt__list">
        {lista.map((t) => {
          const ok = done(t);
          const isOpen = open === t.id;
          return (
            <li key={t.id} className={`tbt__item${ok ? ' is-done' : ''}${isOpen ? ' is-open' : ''}`}>
              <button type="button" className="tbt__head" onClick={() => setOpen(isOpen ? null : t.id)} aria-expanded={isOpen}>
                <span className="tbt__mark" aria-hidden="true">{ok ? '✓' : ''}</span>
                <span className="tbt__title">{t.title}<small>Lo usan: {t.usedBy}</small></span>
                <span className="tbt__chev" aria-hidden="true">{isOpen ? '−' : '+'}</span>
              </button>
              {isOpen && (
                <div className="tbt__body">
                  <p className="muted">{t.why}</p>
                  <ol className="tbt__steps">{t.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                  {t.claude && <LoHaceClaude>{t.claude}</LoHaceClaude>}
                  <VerTutorial t={tutorialDe(t.id)} />
                  {t.pending && <p className="tbt__pending">{t.pending}</p>}
                  {t.id === 'meta-conector' && (
                    <>
                      <MetaConector onVerificado={(ok, detalle) => mark(t, ok, detalle ? { meta: detalle } : {})} />
                      <details className="tbx__mas">
                        <summary>Opcional: token del usuario del sistema (si ya lo tenías o querés que el tracker se actualice solo desde la web)</summary>
                        <MetaConnect onVerified={(detail) => (detail ? mark(t, true, { meta: { via: 'token', ...detail } }) : Promise.resolve())} />
                      </details>
                    </>
                  )}
                  {t.id === 'fabrica' && <FabricaPreparar onListo={() => onChange()} />}
                  {t.id === 'shopify' && desktopShopify() && <ShopifyAuto onConectada={() => verify(t)} />}
                  <div className="tbt__actions">
                    {t.link && <Link to={t.link.to} className="btn btn--ghost btn--sm">{t.link.label}</Link>}
                    {!t.pending && t.id !== 'meta-conector' && (
                      <button type="button" className={`btn btn--sm ${ok && t.verify === 'manual' ? 'btn--ghost' : 'btn--primary'}`} onClick={() => verify(t)} disabled={busy === t.id}>
                        {busy === t.id ? 'Verificando…' : t.verify === 'manual' ? (ok ? 'Marcar como pendiente' : 'Ya lo hice') : 'Verificar'}
                      </button>
                    )}
                  </div>
                  {msg[t.id] && <p className="tbt__msg" role="status">{msg[t.id]}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
