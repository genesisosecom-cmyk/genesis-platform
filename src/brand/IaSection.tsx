import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { AgentActivityDone, AgentActivityLive } from '../testbuilder/AgentActivity';
import { Reveal } from '../testbuilder/AgentChat';
import { useAgentChat, type ChatLine } from '../testbuilder/useAgentChat';
import ChatBox from '../testbuilder/ChatBox';
import { useAdjuntos } from '../testbuilder/capturas';
import { appLeeCapturas } from '../testbuilder/desktop';
import '../testbuilder/testbuilder.css';
import GenesisBrain from './GenesisBrain';
import GenesisOrb from './GenesisOrb';

const TOPICS = ['Producto', 'Marca', 'Copy', 'Creativos', 'Métricas', 'Escala', 'Suscripciones', 'Email', 'Operaciones'];

const EXAMPLES = [
  'Gasté USD 230 en un conjunto y el costo por compra me da justo con mi margen. ¿Lo escalo?',
  'Tengo buen CTR pero casi nadie agrega al carrito. ¿Dónde está la fuga?',
  'Armame tres ángulos para una suscripción de colágeno.',
];

const DEMO_IA: ChatLine[] = [
  { id: 'q1', role: 'user', content: 'Gasté USD 230 en un conjunto y el costo por compra me da justo con mi margen. ¿Lo escalo?' },
  { id: 'a1', role: 'assistant' as const, actividad: { ms: 21_000, steps: [
    { label: 'Buscando "escalar conjunto margen" en el método de Genesis', kind: 'search', meta: '6 resultados' },
    { label: 'Leyendo "Cuándo escalar un conjunto"', kind: 'read' },
  ] }, content: 'Todavía no. Con USD 230 pasaste el umbral de USD 200, pero **en equilibrio no hay ganancia para escalar**.\n\n- Si el CPA está justo en tu equilibrio, primero bajalo: probá 2 o 3 hooks nuevos sobre el mismo ángulo.\n- Escalás cuando el CPA queda al menos 20 % abajo del equilibrio durante 3 días.\n\n| Señal | Qué mirar |\n|---|---|\n| Hook | arriba de 30 % |\n| CPC saliente | USD 0,5 o menos |\n| Costo por visita | menos de USD 0,7 |' },
  { id: 'q2', role: 'user', content: '¿Y si el hook ya está arriba de 30 %?' },
  { id: 'a2', role: 'assistant', content: 'Entonces el problema está después del clic: revisá la página (velocidad, primera pantalla y precio por unidad) antes de tocar el anuncio.' },
];

const FEATURES = [
  { title: 'Lee tus métricas', text: 'Pegás el reporte del administrador y te marca el cuello de botella con las referencias del mercado argentino.' },
  { title: 'Escribe con tus clientes', text: 'Ángulos, hooks y textos armados con las frases reales de tu VOCC.' },
  { title: 'Responde con el método', text: 'Cada respuesta sale de las más de 800 fichas del programa, las mismas de las clases.' },
];

/**
 * Genesis AI: el cerebro del método. Responde con la Claude del alumno desde la app de escritorio,
 * con el cerebro de Genesis como base (src/testbuilder, agente "genesis"). En el navegador, avisa
 * que se usa desde la app.
 */
export default function IaSection() {
  const { profile } = useAuth();
  const [q, setQ] = useState('');
  const adjuntos = useAdjuntos();
  const stage = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const real = useAgentChat('genesis', null, { context: { nombre: profile?.full_name || undefined } });
  // Diseño de ejemplo (/demo/ia?chat=1): una conversación de muestra, sin llamar a nadie.
  const demoChat = typeof window !== 'undefined' && window.location.pathname.startsWith('/demo') && new URLSearchParams(window.location.search).has('chat');
  const chat = demoChat ? { ...real, lines: [...DEMO_IA, ...real.lines], error: null } : real;
  const lastQ = [...chat.lines].reverse().find((l) => l.role === 'user')?.content ?? null;
  const thinking = chat.busy;
  // Con conversación, Genesis AI pasa a modo chat: el encabezado se achica y la conversación toma todo el alto.
  const enChat = chat.lines.length > 0;
  const card = useRef<HTMLElement>(null);
  const [alto, setAlto] = useState<number | null>(null);
  const [lejos, setLejos] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);
  const pegado = useRef(true);

  // La caja del chat llega hasta abajo de la ventana (con la caja de texto siempre a la vista).
  useLayoutEffect(() => {
    if (!enChat) { setAlto(null); return; }
    const medir = () => {
      const el = card.current;
      if (!el || window.innerWidth <= 960) { setAlto(null); return; }
      const top = el.getBoundingClientRect().top + window.scrollY;
      setAlto(Math.max(420, window.innerHeight - top - 24));
    };
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [enChat]);

  // Baja sola mientras estás al final; si subiste a leer, no te mueve y aparece el botón para volver al final.
  useEffect(() => {
    const el = list.current;
    if (el && pegado.current) el.scrollTop = el.scrollHeight;
  }, [chat.lines, chat.activity, chat.steps.length]);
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

  const ask = (text: string) => {
    const t = text.trim();
    const imgs = adjuntos.items;
    if ((!t && !imgs.length) || chat.busy) return;
    setQ('');
    adjuntos.clear();
    pegado.current = true;
    setLejos(false);
    void chat.send(t, imgs);
    const el = stage.current;
    if (el && window.innerWidth <= 960) {
      // En celular el cerebro queda arriba: se lo deja a la vista mientras piensa
      const bar = document.querySelector('header')?.getBoundingClientRect().bottom ?? 76;
      const top = el.getBoundingClientRect().top + window.scrollY - bar - 8;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  };

  return (
    <div className={`ia${thinking ? ' is-thinking' : ''}${lastQ ? ' has-live' : ''}${enChat ? ' is-chat' : ''}`}>
      <div className="ia__stage" ref={stage}>
        <GenesisBrain className="ia__brain" active={thinking} />
        {TOPICS.map((t, i) => (
          <span key={t} className={`ia__chip${i === 4 || i === 5 ? ' ia__chip--low' : ''}`} style={{ ['--i' as string]: i }}>{t}</span>
        ))}
        {thinking && lastQ && (
          <div className="ia__live" aria-live="polite">
            <p className="ia__live-q">{lastQ}</p>
            <p className="ia__live-status">{chat.activity ?? 'Escribiendo'}<span className="ia__dots" aria-hidden="true"><i /><i /><i /></span></p>
          </div>
        )}
      </div>
      <header className="ia__hero">
        <span className="ia__badge"><GenesisOrb size={18} /> {chat.available ? 'Con tu Claude' : 'En la app de escritorio'}</span>
        <h2 className="ia__title">Genesis AI</h2>
        <p className="ia__lead">El cerebro del método, con más de 800 fichas. Preguntale como le preguntarías a tu mentor. Incluida para alumnos de Genesis Lite y Genesis OS.</p>
        <ul className="ia__points">
          {FEATURES.map((f) => <li key={f.title} title={f.text}>{f.title}</li>)}
        </ul>
      </header>
      <section
        ref={card}
        className={`card ia__chat${arrastrando ? ' is-drop' : ''}`}
        aria-label="Preguntale a Genesis AI"
        style={alto ? { height: alto } : undefined}
        onDragOver={(e) => {
          if (!chat.available || !appLeeCapturas() || thinking || !Array.from(e.dataTransfer.types).includes('Files')) return;
          e.preventDefault();
          if (!arrastrando) setArrastrando(true);
        }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastrando(false); }}
        onDrop={(e) => {
          setArrastrando(false);
          if (!chat.available || !appLeeCapturas() || thinking || !e.dataTransfer.files.length) return;
          e.preventDefault();
          void adjuntos.add(e.dataTransfer.files);
        }}
      >
        {arrastrando && <div className="tbc__drop" aria-hidden="true">Soltá la captura para adjuntarla</div>}
        {enChat ? (
          <div className="ia__log" ref={list} aria-live="polite" onScroll={alBajar}>
            <div className="ia__col">
            {chat.lines.map((l) => (
              <div key={l.id} className={`ia__msg ia__msg--${l.role}${l.fresh || l.streaming ? ' is-in' : ''}`}>
                {l.role === 'user' ? (<>{l.images?.length ? <div className="ia__msg-imgs">{l.images.map((u, j) => <a key={j} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Captura ${j + 1}`} /></a>)}</div> : l.capturas ? <p className="ia__msg-cap">Adjuntaste {l.capturas === 1 ? 'una captura' : `${l.capturas} capturas`}</p> : null}<p>{l.content}</p></>) : (<>{l.streaming ? <AgentActivityLive steps={chat.steps} activity={chat.activity} startedAt={chat.startedAt} writing={Boolean(l.content) && !chat.activity} /> : l.actividad ? <AgentActivityDone actividad={l.actividad} /> : null}{l.content ? <Reveal text={l.content} animate={Boolean(l.streaming || l.fresh)} /> : null}</>)}
              </div>
            ))}
            </div>
          </div>
        ) : (
          <>
          <p className="ia__examples-head">Probá con una de estas</p>
          <ul className="ia__examples">
            {EXAMPLES.map((e) => (
              <li key={e}><button type="button" className="ia__bubble" onClick={() => ask(e)} disabled={thinking}>{e}</button></li>
            ))}
          </ul>
          </>
        )}
        {enChat && lejos && (
          <button type="button" className="ia__tobottom" onClick={alFinal} aria-label="Ir al final de la conversación">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
            Ir al final
          </button>
        )}
        {chat.error && <p className="ia__notice" role="status">{chat.error}</p>}
        {!chat.available && !chat.error && (
          <p className="ia__notice">Genesis AI responde con tu Claude desde la app de escritorio de Genesis. Abrí el campus desde la app para preguntarle.</p>
        )}
        {adjuntos.aviso && <p className="ia__notice" role="status">{adjuntos.aviso}</p>}
        <ChatBox value={q} onChange={setQ} onSend={() => ask(q)} busy={thinking} onStop={chat.cancel} adjuntos={adjuntos}
          sinCapturas={!chat.available ? 'Las capturas se mandan desde la app de escritorio' : !appLeeCapturas() ? 'Para adjuntar capturas, bajá la versión nueva de la app' : undefined}
          placeholder="Preguntale algo a Genesis AI" ariaLabel="Tu pregunta" maxLength={4000} sendLabel="Preguntar" />
      </section>
      <section className="ia__features">
        {FEATURES.map((f, i) => (
          <div key={f.title} className="card ia__feature">
            <span className="ia__feature-n">{String(i + 1).padStart(2, '0')}</span>
            <h3 className="ia__feature-title">{f.title}</h3>
            <p className="muted">{f.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
