import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Sliders } from '../../components/Icons';
import { useRealtime } from '../../lib/realtime';
import { useAsync } from '../../lib/useAsync';
import { EmptyState } from '../ui';
import { hace } from '../dm/api';
import { Achicar, Agrandar, Avatar, Buscar, Divisor } from '../dm/partes';
import AjustesWa from './Ajustes';
import { ETAPAS, fetchChat, fetchChats, fetchConfig, fetchDesdeInstagram, nombreDe, paraAvatar, telefonoLindo, type Chat as TChat, type Filtro } from './api';
import Chat from './Chat';
import Ficha from './Ficha';
import '../dm/dm.css';
import './whatsapp.css';

const FILTROS: [Filtro, string][] = [['todos', 'Todos'], ['esperan', 'Esperan respuesta'], ['sin_leer', 'Sin leer'], ['agendados', 'Agendaron'], ['archivados', 'Archivados']];
const esFiltro = (f: string | null): f is Filtro => FILTROS.some(([k]) => k === f);
const CUANTOS = 40;
/** Hasta acá los chats van de a uno, como en el celular. El mismo corte que dm.css. */
const consulta = () => window.matchMedia('(max-width: 900px)');
const useAngosto = () => useSyncExternalStore((cb) => { const m = consulta(); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => consulta().matches);

/** Cómo le gusta la pantalla a cada uno. Se guarda en su navegador. */
interface Vista { grande: boolean; ficha: boolean; lista: number; lateral: number }
const LISTA = { base: 340, min: 260, max: 520 }, LATERAL = { base: 310, min: 270, max: 560 };
const CLAVE_VISTA = 'wa-vista';
const leerVista = (): Vista => {
  const v: Vista = { grande: false, ficha: window.matchMedia('(min-width: 1280px)').matches, lista: LISTA.base, lateral: LATERAL.base };
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE_VISTA) ?? '{}') as Partial<Vista>;
    const medida = (n: unknown, r: typeof LISTA) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(r.max, Math.max(r.min, n)) : r.base);
    return { grande: g.grande === true, ficha: typeof g.ficha === 'boolean' ? g.ficha : v.ficha, lista: medida(g.lista, LISTA), lateral: medida(g.lateral, LATERAL) };
  } catch { return v; }
};
const guardarVista = (v: Vista) => { try { localStorage.setItem(CLAVE_VISTA, JSON.stringify(v)); } catch { /* Sin lugar o en modo privado: dura lo que la pestaña. */ } };

/** El chat a pantalla completa en el celular. Sigue el alto que deja libre el teclado (en iPhone, el navegador no lo descuenta). */
function Pantalla({ children }: { children: React.ReactNode }) {
  const [alto, setAlto] = useState<{ h: number; y: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    const medir = () => vv && setAlto({ h: vv.height, y: vv.offsetTop });
    medir();
    vv?.addEventListener('resize', medir);
    vv?.addEventListener('scroll', medir);
    document.body.style.overflow = 'hidden';
    return () => { vv?.removeEventListener('resize', medir); vv?.removeEventListener('scroll', medir); document.body.style.overflow = ''; };
  }, []);
  return createPortal(<div className="dm-pantalla wa-scope" style={alto ? { height: alto.h, transform: alto.y ? `translateY(${alto.y}px)` : undefined } : undefined}>{children}</div>, document.body);
}

export default function WhatsAppPage() {
  const { isAdmin } = useAuth();
  const [params, setParams] = useSearchParams();
  const id = params.get('chat');
  const filtro: Filtro = esFiltro(params.get('ver')) ? (params.get('ver') as Filtro) : 'todos';
  const [busca, setBusca] = useState('');
  const [buscando, setBuscando] = useState('');
  const [limite, setLimite] = useState(CUANTOS);
  const [ajustes, setAjustes] = useState(false);
  const angosto = useAngosto();
  const [vista, setVista] = useState(leerVista);
  const cambiarVista = useCallback((p: Partial<Vista>) => setVista((v) => { const n = { ...v, ...p }; guardarVista(n); return n; }), []);
  // En el celular la ficha tapa el chat: se abre a pedido y no se recuerda.
  const [infoCel, setInfoCel] = useState(false);
  const info = angosto ? infoCel : vista.ficha;
  // Tocar "Agendar" abre la ficha con el nombre listo para escribir.
  const [agendar, setAgendar] = useState(0);
  const setInfo = (x: boolean) => (angosto ? setInfoCel(x) : cambiarVista({ ficha: x }));
  const grande = vista.grande && !angosto;

  useEffect(() => { const t = window.setTimeout(() => setBuscando(busca), 250); return () => window.clearTimeout(t); }, [busca]);
  const { data: config, error: errorConfig, reload: recargarConfig } = useAsync(fetchConfig, []);
  const { data: chats, error, reload } = useAsync(() => fetchChats(filtro, buscando, limite), [filtro, buscando]);
  // Los que antes hablaron por Instagram: el mismo lead en Leads.
  const conLead = (chats ?? []).filter((c) => c.lead_id).map((c) => c.id);
  const { data: deIg } = useAsync(async () => new Set((await fetchDesdeInstagram(conLead).catch(() => [])).map((x) => x.conversacion_id)), [conLead.join()]);
  useEffect(() => { if (limite !== CUANTOS) reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [limite]);
  // El chat abierto puede no estar en la lista (otro filtro, un link desde el análisis): se trae aparte.
  const { data: suelto, reload: recargarSuelto } = useAsync(() => (id ? fetchChat(id) : Promise.resolve(null)), [id]);
  const abierto = id ? chats?.find((c) => c.id === id) ?? suelto ?? null : null;
  const recargar = useCallback(() => { reload(); recargarSuelto(); }, [reload, recargarSuelto]);
  useRealtime([{ table: 'wa_conversaciones' }], recargar, { delayMs: 500 });
  useRealtime([{ table: 'wa_config' }], recargarConfig, { delayMs: 1000 });
  const [, tic] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tic((n) => n + 1), 60_000); return () => window.clearInterval(t); }, []);

  useEffect(() => {
    if (!grande) return;
    // En la captura: así ve si había un menú o una ventana abiertos antes de que ellos se cierren con el mismo Escape.
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !document.querySelector('.modal, .dm-menu, [role="listbox"]')) cambiarVista({ grande: false }); };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [grande, cambiarVista]);

  const abrir = (c: string) => { setParams((p) => { p.set('chat', c); return p; }, { replace: Boolean(id) }); if (angosto) setInfoCel(false); };
  const cerrar = () => setParams((p) => { p.delete('chat'); return p; }, { replace: true });
  const filtrar = (f: Filtro) => { setLimite(CUANTOS); setParams((p) => { if (f === 'todos') p.delete('ver'); else p.set('ver', f); return p; }, { replace: true }); };
  const meta = (config?.meta_minutos ?? 60) * 60_000;
  const espera = (c: TChat) => !c.grupo && c.ultimo_de === 'lead' && c.etapa !== 'descartado' && Date.now() - Date.parse(c.ultimo_lead_en ?? '') > meta && Date.now() - Date.parse(c.ultimo_lead_en ?? '') < 7 * 86_400_000;

  const lista = (
    <section className="dm-lista" aria-label="Chats">
      <div className="dm-lista__top">
        <label className="dm-busca"><Buscar width={18} height={18} /><input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por nombre o teléfono" aria-label="Buscar por nombre o teléfono" /></label>
        {isAdmin && <button type="button" className="dm-ico" onClick={() => setAjustes(true)} aria-label="Ajustes de WhatsApp" title="Ajustes"><Sliders width={20} height={20} /></button>}
        {!angosto && <button type="button" className={`dm-ico dm-agrandar${grande ? ' es-salir' : ''}`} onClick={() => cambiarVista({ grande: !grande })} aria-pressed={grande} aria-label={grande ? 'Salir de pantalla completa' : 'Agrandar los chats'} title={grande ? 'Salir de pantalla completa (Esc)' : 'Agrandar los chats'}>{grande ? <><Achicar width={18} height={18} /><span>Salir</span></> : <Agrandar width={20} height={20} />}</button>}
      </div>
      <div className="dm-filtros" role="group" aria-label="Qué chats ver">
        {FILTROS.map(([f, l]) => <button key={f} type="button" className={`chip chip--sm${filtro === f ? ' is-active' : ''}`} aria-pressed={filtro === f} onClick={() => filtrar(f)}>{l}</button>)}
      </div>
      {config?.estado === 'importando' && <p className="dm-lista__nota">Trayendo los chats de WhatsApp: van {config.importado}.</p>}
      {config?.aviso && isAdmin && <p className="dm-lista__nota es-mal">{config.aviso}</p>}
      {error && <p className="dm-lista__nota es-mal">No se pudieron traer los chats. <button type="button" className="link" onClick={reload}>Probar de nuevo</button></p>}
      {!chats && !error && <div className="dm-lista__skel" role="status" aria-label="Cargando">{Array.from({ length: 7 }, (_, i) => <i key={i} />)}</div>}
      {chats && !chats.length && <p className="dm-lista__nota">{buscando ? `Nadie con "${buscando}".` : { todos: 'Todavía no hay chats.', esperan: 'Nadie espera respuesta.', sin_leer: 'Está todo leído.', agendados: 'Todavía nadie agendó.', archivados: 'No hay chats archivados.' }[filtro]}</p>}
      <ul className="dm-lista__ul">
        {chats?.map((c) => (
          <li key={c.id}>
            <button type="button" className={`dm-fila${c.id === id ? ' is-on' : ''}${c.sin_leer ? ' sin-leer' : ''}`} onClick={() => abrir(c.id)} aria-current={c.id === id ? 'true' : undefined}>
              <Avatar chat={paraAvatar(c)} size={52} />
              <span className="dm-fila__medio">
                <strong>{nombreDe(c)}{c.grupo && <small className="wa-grupo"> · grupo</small>}{deIg?.has(c.id) && <small className="wa-grupo"> · de Instagram</small>}</strong>
                <span className="dm-fila__texto"><span>{c.ultimo_de && c.ultimo_de !== 'lead' ? (c.ultimo_de === 'automatico' ? 'Automático: ' : 'Vos: ') : ''}{c.ultimo_texto}</span><i>{hace(c.ultimo_en)}</i></span>
                {(c.etapa !== 'nuevo' || espera(c)) && <span className={`dm-fila__etapa es-${c.etapa}${espera(c) ? ' es-tarde' : ''}`}>{espera(c) ? `Espera hace ${hace(c.ultimo_lead_en)}` : ETAPAS[c.etapa]}</span>}
              </span>
              {c.sin_leer > 0 && <span className="dm-fila__punto" aria-label={`${c.sin_leer} sin leer`} />}
            </button>
          </li>
        ))}
      </ul>
      {chats && chats.length >= limite && <button type="button" className="btn btn--sm dm-lista__mas" onClick={() => setLimite((n) => n + CUANTOS)}>Ver más chats</button>}
    </section>
  );

  if (errorConfig) return <div className="state state--error">Error: {errorConfig}</div>;
  if (config?.estado === 'sin_conectar') {
    return (
      <>
        <EmptyState title="WhatsApp todavía no está conectado" text={isAdmin ? 'Primero se conecta el número en Zernio. Después, desde acá, los chats entran solos y el setter los contesta desde esta pantalla.' : 'Lo tiene que conectar alguien con acceso de administrador.'} action={isAdmin ? { label: 'Conectar', onClick: () => setAjustes(true) } : undefined} />
        {ajustes && <AjustesWa config={config} onClose={() => setAjustes(false)} onCambio={recargarConfig} />}
      </>
    );
  }
  const chat = abierto && <Chat key={abierto.id} chat={abierto} config={config} onVolver={cerrar} onInfo={() => setInfo(!info)} onAgendar={() => { setInfo(true); setAgendar((n) => n + 1); }} info={info} onCambio={recargar} />;
  const ficha = abierto && info && <Ficha key={`f-${abierto.id}`} chat={abierto} agendar={agendar} admin={isAdmin} onClose={() => setInfo(false)} onCambio={recargar} />;
  return (
    <div className={`dm wa-scope${ficha ? ' dm--ficha' : ''}${grande ? ' dm--grande' : ''}`} style={angosto ? undefined : { ['--dm-l' as string]: `${vista.lista}px`, ['--dm-f' as string]: `${vista.lateral}px` }}>
      {lista}
      {angosto ? abierto && <Pantalla>{ficha || chat}</Pantalla> : (
        <>
          <Divisor rotulo="Ancho de la lista" lado="izq" ancho={vista.lista} {...LISTA} onAncho={(n) => setVista((v) => ({ ...v, lista: n }))} onListo={(n) => cambiarVista({ lista: n })} />
          {chat || <div className="dm-vacio"><strong>{id && suelto === null ? 'Ese chat ya no está' : 'Elegí un chat'}</strong><p>Los mensajes que mandes salen por el WhatsApp {config?.numero ? `del ${/^\+?\d[\d\s-]+$/.test(config.numero) ? telefonoLindo(config.numero.replace(/\D/g, '')) : config.numero}` : 'de la empresa'}.</p></div>}
          {ficha && <Divisor rotulo="Ancho de la ficha" lado="der" ancho={vista.lateral} {...LATERAL} onAncho={(n) => setVista((v) => ({ ...v, lateral: n }))} onListo={(n) => cambiarVista({ lateral: n })} />}
          {ficha}
        </>
      )}
      {ajustes && config && <AjustesWa config={config} onClose={() => setAjustes(false)} onCambio={recargarConfig} />}
    </div>
  );
}
