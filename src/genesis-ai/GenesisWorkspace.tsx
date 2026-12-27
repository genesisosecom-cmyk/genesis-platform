import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import GenesisBrain from '../brand/GenesisBrain';
import VerTutorial from '../ayuda/VerTutorial';
import { TUTORIALES } from '../ayuda/tutoriales';
import GenesisOrb from '../brand/GenesisOrb';
import { newLook, type BrainLook, type BrainState } from '../brand/BrainHologram';
import { useAdjuntos } from '../testbuilder/capturas';
import { useClaudeOk } from '../testbuilder/Conexiones';
import { appLeeCapturas, desktopVersion } from '../testbuilder/desktop';
import type { RunStep } from '../testbuilder/runs';
import { useAgentChat, type ChatLine } from '../testbuilder/useAgentChat';
import Composer, { type ComposerHandle } from './Composer';
import { guardarAbierta, leerAbierta, nuevaConversacion } from './conversaciones';
import Historial from './Historial';
import { Mensaje } from './Mensajes';
import { DEMO_HISTORIAL, useDemoChat } from './demo';
import './genesis-ai.css';

type Categoria = { id: string; label: string; icon: string; sugerencias: string[] };

/** Las categorías que antes flotaban alrededor del cerebro, ahora como sugerencias debajo de la caja. */
const CATEGORIAS: Categoria[] = [
  { id: 'producto', label: 'Producto', icon: 'M21 8 12 3 3 8l9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8', sugerencias: ['Ayudame a encontrar un producto para testear.', 'Analizá la viabilidad de mi producto.'] },
  { id: 'operaciones', label: 'Operaciones', icon: 'M4 6h16M4 12h10M4 18h6', sugerencias: ['¿Qué debería priorizar esta semana?', '¿Dónde están los principales cuellos de botella de mi negocio?'] },
  { id: 'marca', label: 'Marca', icon: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z', sugerencias: ['Ayudame a definir el posicionamiento de mi marca.', '¿Qué tono y qué nombre le conviene a mi marca?'] },
  { id: 'copy', label: 'Copy', icon: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', sugerencias: ['Analizá el copy de mi landing page.', 'Escribime tres hooks para mi producto.'] },
  { id: 'email', label: 'Email', icon: 'M3 6h18v12H3zM3 7l9 6 9-6', sugerencias: ['Ayudame a crear una secuencia de emails.', '¿Qué emails automáticos tiene que tener sí o sí mi tienda?'] },
  { id: 'creativos', label: 'Creativos', icon: 'M4 5h16v14H4zM10 9l5 3-5 3z', sugerencias: ['Dame ideas de creativos para mi producto.', '¿Qué formato de anuncio conviene para testear?'] },
  { id: 'suscripciones', label: 'Suscripciones', icon: 'M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4', sugerencias: ['Analizá mi estrategia de suscripción.', '¿Cómo armo una oferta de suscripción que retenga?'] },
];

const DETENIDO = 'Detuviste';
// En la app de escritorio, los botones de la ventana van encima del contenido: arriba a la derecha en Windows, a la izquierda en Mac.
const ES_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform || navigator.userAgent);
const MOVE_MS = 800;

/** El estado real de Genesis AI, para que el cerebro lo muestre (nada simulado: sale de los eventos de la app). */
function estadoDe(busy: boolean, steps: RunStep[], activity: string | null, escribiendo: boolean, error: string | null, off: boolean): BrainState {
  if (off) return 'off';
  if (busy) {
    if (escribiendo && !activity) return 'streaming';
    const last = steps.at(-1);
    if (!last || last.kind === 'think' || last.done) return 'thinking';
    return 'tool';
  }
  if (error && !error.startsWith(DETENIDO)) return 'error';
  return 'idle';
}

/**
 * Genesis AI: la conversación ocupa todo el espacio y el cerebro es el fondo vivo de la experiencia.
 * Al entrar, el cerebro es protagonista; con el primer mensaje se agranda, se apaga y queda detrás de la
 * conversación (es la misma instancia: no se desmonta ni se reinicia).
 */
export default function GenesisWorkspace() {
  const { profile } = useAuth();
  const demo = typeof window !== 'undefined' && window.location.pathname.startsWith('/demo');
  const params = useMemo(() => new URLSearchParams(typeof window !== 'undefined' ? window.location.search : ''), []);
  const [hilo, setHilo] = useState(() => (demo ? 'genesis-demo' : leerAbierta() ?? nuevaConversacion()));
  const [fase, setFase] = useState<'inicio' | 'chat'>(() => (demo ? (params.has('chat') || ['pensando', 'herramienta', 'escribiendo', 'error'].includes(params.get('estado') ?? '') ? 'chat' : 'inicio') : leerAbierta() ? 'chat' : 'inicio'));
  const [moviendo, setMoviendo] = useState(false);
  const real = useAgentChat('genesis', null, { context: { nombre: profile?.full_name || undefined }, hilo });
  const ejemplo = useDemoChat(params, real, params.has('chat'));
  const chat = demo ? ejemplo : real;
  const claudeOk = useClaudeOk();
  const disponible = demo ? params.get('estado') !== 'sinapp' : chat.available;
  const sinSesion = demo ? params.get('estado') === 'off' : claudeOk === false;
  const off = !disponible || sinSesion;

  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [historial, setHistorial] = useState(false);
  const [recargar, setRecargar] = useState(0);
  const [arrastrando, setArrastrando] = useState(false);
  const [lejos, setLejos] = useState(false);
  const adjuntos = useAdjuntos();
  const composer = useRef<ComposerHandle>(null);

  const root = useRef<HTMLDivElement>(null);
  const spot = useRef<HTMLDivElement>(null);
  const hueco = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pegado = useRef(true);
  const look = useRef<BrainLook>(newLook());
  const [dockH, setDockH] = useState(0);
  const [dockY, setDockY] = useState<number | null>(null);

  const live = chat.lines.find((l) => l.streaming);
  const estado = estadoDe(chat.busy, chat.steps, chat.activity, Boolean(live?.content), chat.error, off);

  // ---------- El cerebro sigue lo que pasa (sin volver a dibujar React) ----------
  look.current.ambient = fase === 'chat' ? 1 : 0;
  look.current.state = estado;
  const nHerr = chat.steps.filter((s) => s.kind && s.kind !== 'think').length;
  useEffect(() => { if (nHerr > 0) look.current.burst++; }, [nHerr]);

  // ---------- Medidas: dónde va el cerebro y dónde la caja de texto en cada estado ----------
  const medir = useCallback(() => {
    const r = root.current;
    if (!r) return;
    const R = r.getBoundingClientRect();
    const W = R.width, H = R.height;
    const s = spot.current?.getBoundingClientRect();
    const d = dock.current;
    const h = d?.offsetHeight ?? 0;
    setDockH(h);
    if (s && s.height > 0) {
      const bw = Math.max(60, Math.min(s.height / 1.5, W * (W < 700 ? 0.34 : 0.2)));
      look.current.hero = { cy: s.top - R.top + s.height * 0.44, bw };
      look.current.back = { cy: H * 0.5, bw: Math.min(bw * 2.05, W * 0.46, H * 0.78) };
    }
    if (fase === 'inicio') {
      const g = hueco.current?.getBoundingClientRect();
      if (g) setDockY(g.top - R.top);
    } else {
      setDockY(H - h - (W < 700 ? 12 : 22));
    }
  }, [fase]);

  useLayoutEffect(() => {
    medir();
    const ro = new ResizeObserver(() => medir());
    if (root.current) ro.observe(root.current);
    if (dock.current) ro.observe(dock.current);
    if (spot.current) ro.observe(spot.current);
    window.addEventListener('resize', medir);
    return () => { ro.disconnect(); window.removeEventListener('resize', medir); };
  }, [medir]);

  // El hueco de la caja en el inicio mide lo mismo que la caja (crece si escribís varias líneas).
  useLayoutEffect(() => { medir(); }, [dockH, cat, medir]);

  // ---------- Pasar de un estado al otro ----------
  const mover = useCallback((a: 'inicio' | 'chat') => {
    setFase((f) => {
      if (f === a) return f;
      setMoviendo(true);
      window.setTimeout(() => setMoviendo(false), MOVE_MS + 50);
      return a;
    });
  }, []);

  useEffect(() => { if (!demo) guardarAbierta(fase === 'chat' ? hilo : null); }, [fase, hilo, demo]);

  const nuevo = useCallback(() => {
    if (!demo) setHilo(nuevaConversacion());
    setQ('');
    setCat(null);
    adjuntos.clear();
    mover('inicio');
    window.setTimeout(() => composer.current?.focus(), MOVE_MS);
  }, [adjuntos, demo, mover]);

  const abrir = useCallback((id: string) => {
    if (id === hilo && fase === 'chat') return;
    pegado.current = true;
    if (!demo) setHilo(id);
    mover('chat');
  }, [demo, fase, hilo, mover]);

  // Al terminar una respuesta, el historial se vuelve a leer la próxima vez que se abre.
  useEffect(() => { if (!chat.busy) setRecargar((n) => n + 1); }, [chat.busy]);

  // ---------- Mandar ----------
  const bloqueado = !disponible ? 'Genesis AI responde desde la app de escritorio' : sinSesion ? 'Iniciá sesión con Claude para preguntar' : undefined;
  const ask = (text: string) => {
    const t = text.trim();
    const imgs = adjuntos.items;
    if ((!t && !imgs.length) || chat.busy || bloqueado) return;
    setQ('');
    setCat(null);
    adjuntos.clear();
    pegado.current = true;
    setLejos(false);
    // La conversación arranca ya: la animación no demora el pedido.
    mover('chat');
    void chat.send(t, imgs);
  };

  // ---------- Scroll de la conversación ----------
  useEffect(() => {
    const el = list.current;
    if (el && pegado.current && fase === 'chat') el.scrollTop = el.scrollHeight;
  }, [chat.lines, chat.activity, chat.steps.length, fase, dockH]);
  const alBajar = () => {
    const el = list.current;
    if (!el) return;
    const cerca = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    pegado.current = cerca;
    if (lejos === cerca) setLejos(!cerca);
  };
  const alFinal = () => {
    const el = list.current;
    if (!el) return;
    pegado.current = true;
    setLejos(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  // ---------- Atajos: "/" lleva a la caja; Ctrl/Cmd + Shift + O, chat nuevo ----------
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const escribiendo = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (e.key === '/' && !escribiendo && !e.ctrlKey && !e.metaKey) { e.preventDefault(); composer.current?.focus(); }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); nuevo(); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [nuevo]);

  const abrirSesion = () => (window as unknown as { genesisDesktop?: { ia?: { openSettings(): Promise<void> } } }).genesisDesktop?.ia?.openSettings();
  const clickGlobal = (sel: string) => (document.querySelector(sel) as HTMLElement | null)?.click();

  const conexion = !disponible
    ? { cls: 'is-off', txt: 'Solo en la app de escritorio' }
    : sinSesion ? { cls: 'is-warn', txt: 'Claude sin sesión' }
      : claudeOk === null && !demo ? { cls: 'is-wait', txt: 'Revisando conexión' } : { cls: 'is-ok', txt: 'Claude conectado' };

  const categoria = CATEGORIAS.find((c) => c.id === cat) ?? null;
  const puedeArrastrar = disponible && !sinSesion && (appLeeCapturas() || demo) && !chat.busy;
  const avisos = [chat.error, adjuntos.aviso].filter(Boolean) as string[];
  const nombre = profile?.full_name?.split(' ')[0];

  // Quién habla: la marca "Genesis AI" va en la primera respuesta después de cada pregunta.
  const lineas: { l: ChatLine; primera: boolean }[] = chat.lines.map((l, i) => ({ l, primera: l.role === 'assistant' && (i === 0 || chat.lines[i - 1].role === 'user') }));

  return (
    <div
      ref={root}
      className={`gai gai--${fase}${moviendo ? ' is-moving' : ''} gai--${estado}${desktopVersion() || params.has('app') ? (ES_MAC || params.get('app') === 'mac' ? ' is-app-mac' : ' is-app-win') : ''}`}
      onDragOver={(e) => {
        if (!puedeArrastrar || !Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        if (!arrastrando) setArrastrando(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false); }}
      onDrop={(e) => {
        setArrastrando(false);
        if (!puedeArrastrar || !e.dataTransfer.files.length) return;
        e.preventDefault();
        void adjuntos.add(e.dataTransfer.files);
      }}
    >
      {/* Capas 1 a 4: fondo, atmósfera, cerebro y la capa que cuida la lectura */}
      <div className="gai__ambient" aria-hidden="true" />
      <GenesisBrain className="gai__brain" look={look} />
      <div className="gai__veil" aria-hidden="true" />

      {/* Capa 6: encabezado */}
      <header className="gai__head">
        <div className="gai__id">
          <button type="button" className="gai-icon gai__menu" onClick={() => clickGlobal('.topbar__menu')} aria-label="Abrir el menú del campus" title="Menú">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <GenesisOrb size={20} />
          <h1 className="gai__name">Genesis AI</h1>
          <span className={`gai-conn ${conexion.cls}`} role="status">
            <i aria-hidden="true" />{conexion.txt}
          </span>
          {sinSesion && disponible && !demo && (
            <button type="button" className="gai-link" onClick={() => void abrirSesion()}>Iniciar sesión</button>
          )}
        </div>
        <div className="gai__tools">
          <button type="button" className="gai-icon" onClick={() => clickGlobal('.topbar__search')} aria-label="Buscar en el campus" title="Buscar en el campus (Ctrl K)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          </button>
          <button type="button" className="gai-btn" onClick={() => setHistorial(true)} aria-haspopup="dialog" aria-expanded={historial}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2" /></svg>
            <span>Historial</span>
          </button>
          <button type="button" className="gai-btn" onClick={nuevo} disabled={fase === 'inicio'} title="Nuevo chat (Ctrl Shift O)">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            <span>Nuevo chat</span>
          </button>
        </div>
      </header>

      {/* Inicio: el cerebro protagonista, el saludo, la caja (en su hueco) y las categorías */}
      <section className="gai-hero" aria-hidden={fase !== 'inicio'} {...(fase !== 'inicio' ? { inert: '' } : {})}>
        <div className="gai-hero__spot" ref={spot} aria-hidden="true" />
        <h2 className="gai-hero__title">{nombre ? `¿En qué trabajamos hoy, ${nombre}?` : '¿En qué trabajamos hoy?'}</h2>
        <p className="gai-hero__sub">Todo el conocimiento del método, conectado a tu negocio.</p>
        <div className="gai-hero__hueco" ref={hueco} style={{ height: dockH }} />
        <div className="gai-cats" role="group" aria-label="Temas para preguntar">
          {CATEGORIAS.map((c) => (
            <button key={c.id} type="button" className={`gai-chip${cat === c.id ? ' is-on' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)} aria-pressed={cat === c.id}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={c.icon} /></svg>
              {c.label}
            </button>
          ))}
        </div>
        {!categoria && fase === 'inicio' && <VerTutorial t={TUTORIALES['genesis-ai']} texto="Cómo usarlo" />}
        <div className={`gai-sugs${categoria ? ' is-open' : ''}`}>
          {categoria && (
            <ul key={categoria.id} aria-label={`Ideas sobre ${categoria.label}`}>
              {categoria.sugerencias.map((s) => (
                <li key={s}>
                  <button type="button" className="gai-sug" onClick={() => ask(s)} disabled={Boolean(bloqueado) || chat.busy}>
                    <span>{s}</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" /></svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Capa 5: la conversación, directo sobre la superficie */}
      <div className="gai-scroll" ref={list} onScroll={alBajar} aria-hidden={fase !== 'chat'} style={{ paddingBottom: dockH + 56 }}>
        <div className="gai-col" aria-live="polite">
          {chat.loading && fase === 'chat' && !chat.lines.length && <p className="gai-cargando">Cargando la conversación…</p>}
          {lineas.map(({ l, primera }) => (
            <Mensaje key={l.id} l={l} primeraDelTurno={primera} steps={chat.steps} activity={chat.activity} startedAt={chat.startedAt} fuentesVivo={chat.fuentes} />
          ))}
        </div>
      </div>

      {fase === 'chat' && lejos && (
        <button type="button" className="gai-tobottom" style={{ bottom: dockH + 34 }} onClick={alFinal} aria-label="Ir al final de la conversación">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
          Ir al final
        </button>
      )}

      {/* La caja de texto: una sola, que baja del centro al pie cuando empieza la conversación */}
      <div className="gai-dock" ref={dock} style={dockY === null ? { visibility: 'hidden' } : { transform: `translate3d(0, ${Math.round(dockY)}px, 0)` }}>
        <div className="gai-dock__in">
          {avisos.map((a) => <p key={a} className="gai-notice" role="status">{a}</p>)}
          {off && fase === 'chat' && (
            <p className="gai-notice gai-notice--off" role="status">
              {!disponible ? 'Genesis AI responde con tu Claude desde la app de escritorio de Genesis.' : 'Tu sesión de Claude no está activa.'}
              {sinSesion && disponible && !demo && <button type="button" className="gai-link" onClick={() => void abrirSesion()}>Iniciar sesión con Claude</button>}
            </p>
          )}
          <Composer
            ref={composer}
            value={q}
            onChange={setQ}
            onSend={() => ask(q)}
            onStop={chat.cancel}
            busy={chat.busy}
            bloqueado={bloqueado}
            adjuntos={adjuntos}
            sinCapturas={!disponible ? 'Las capturas se mandan desde la app de escritorio' : !appLeeCapturas() && !demo ? 'Para adjuntar capturas, bajá la versión nueva de la app' : undefined}
            placeholder={fase === 'inicio' ? 'Preguntale lo que quieras a Genesis AI…' : 'Preguntale algo a Genesis AI…'}
          />
          {fase === 'inicio' && off && (
            <p className="gai-dock__foot">
              {!disponible ? 'Genesis AI responde con tu Claude desde la app de escritorio de Genesis.' : 'Iniciá sesión con tu Claude para empezar.'}
            </p>
          )}
        </div>
      </div>

      {arrastrando && <div className="gai-drop" aria-hidden="true"><span>Soltá la captura para adjuntarla</span></div>}

      <Historial abierto={historial} onCerrar={() => setHistorial(false)} actual={hilo} onAbrir={abrir} onNueva={nuevo} recargar={recargar} demo={demo ? DEMO_HISTORIAL : undefined} />
    </div>
  );
}
