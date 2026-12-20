import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import Markdown from '../testbuilder/Markdown';
import { AgentActivityDone, AgentActivityLive } from '../testbuilder/AgentActivity';
import { useAgentChat } from '../testbuilder/useAgentChat';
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
  const chat = useAgentChat('genesis', null, { context: { nombre: profile?.full_name || undefined } });
  const lastQ = [...chat.lines].reverse().find((l) => l.role === 'user')?.content ?? null;
  const thinking = chat.busy;

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.lines, chat.activity]);

  const ask = (text: string) => {
    const t = text.trim();
    const imgs = adjuntos.items;
    if ((!t && !imgs.length) || chat.busy) return;
    setQ('');
    adjuntos.clear();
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
    <div className={`ia${thinking ? ' is-thinking' : ''}${lastQ ? ' has-live' : ''}`}>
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
      <section className="card ia__chat" aria-label="Preguntale a Genesis AI">
        {chat.lines.length > 0 ? (
          <div className="ia__log" ref={list} aria-live="polite">
            {chat.lines.map((l) => (
              <div key={l.id} className={`ia__msg ia__msg--${l.role}`}>
                {l.role === 'user' ? (<>{l.images?.length ? <div className="ia__msg-imgs">{l.images.map((u, j) => <a key={j} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Captura ${j + 1}`} /></a>)}</div> : l.capturas ? <p className="ia__msg-cap">Adjuntaste {l.capturas === 1 ? 'una captura' : `${l.capturas} capturas`}</p> : null}<p>{l.content}</p></>) : (<>{l.streaming ? <AgentActivityLive steps={chat.steps} activity={chat.activity} startedAt={chat.startedAt} writing={Boolean(l.content) && !chat.activity} /> : l.actividad ? <AgentActivityDone actividad={l.actividad} /> : null}{l.content ? <Markdown text={l.content} /> : null}</>)}
              </div>
            ))}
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
