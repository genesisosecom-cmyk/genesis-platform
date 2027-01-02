import { useState } from 'react';
import { useAsync } from '../../lib/useAsync';
import { Trash } from '../../components/Icons';
import { Fecha } from '../campos/Fecha';
import { EmptyState, Field, Modal, Pill, State } from '../ui';
import { fechaCorta, momento, vigente, type PasoScript, type Script } from '../dm/api';
import { partirScript } from '../dm/partirScript';
import { borrarScript, fetchScripts, guardarScript } from './api';
import '../dm/dm.css';

type Borrador = { id?: string; nombre: string; desde: 'ahora' | string; pasos: PasoScript[]; reglas: string; que_cambio: string };
const paso = (): PasoScript => ({ id: `p-${crypto.randomUUID().slice(0, 8)}`, titulo: '', texto: '', objetivo: '', obligatorio: true });
/** Fecha y hora de Argentina, como la usa el campo. */
const aCampo = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 16);
const deCampo = (v: string) => new Date(`${v}:00-03:00`).toISOString();

/** El script de los chats de WhatsApp. Va aparte del de Instagram: cada canal se mide con el suyo. */
export default function ScriptWa() {
  const { data: scripts, loading, error, reload } = useAsync(fetchScripts, []);
  const [cual, setCual] = useState<string | null>(null);
  const [editando, setEditando] = useState<Borrador | null>(null);
  const actual = scripts ? vigente(scripts) : null;
  const visto = scripts?.find((s) => s.id === cual) ?? actual ?? scripts?.[0] ?? null;
  const nueva = (de: Script | null): Borrador => ({ nombre: `Versión ${(scripts?.length ?? 0) + 1}`, desde: 'ahora', pasos: de ? de.pasos.map((p) => ({ ...p })) : [paso()], reglas: de?.reglas ?? '', que_cambio: '' });
  const editar = (s: Script): Borrador => ({ id: s.id, nombre: s.nombre, desde: aCampo(s.vigente_desde), pasos: s.pasos.map((p) => ({ ...p })), reglas: s.reglas, que_cambio: s.que_cambio });

  if (editando) return <Editor b={editando} onCancelar={() => setEditando(null)} onListo={(id) => { setEditando(null); setCual(id); reload(); }} />;
  return (
    <State loading={loading} error={error}>
      {scripts && !scripts.length ? (
        <EmptyState title="Todavía no hay un script" text="Pegalo entero o cargalo paso por paso. El setter lo tiene a mano en cada chat, y la IA lo usa para medir si lo sigue." action={{ label: 'Cargar el script', onClick: () => setEditando(nueva(null)) }} />
      ) : visto && (
        <div className="dm-script">
          <aside className="dm-script__vers" aria-label="Versiones">
            <button type="button" className="btn btn--primary" onClick={() => setEditando(nueva(actual ?? scripts![0]))}>Nueva versión</button>
            <ul>{scripts!.map((s) => (
              <li key={s.id}><button type="button" aria-pressed={s.id === visto.id} className={s.id === visto.id ? 'is-on' : ''} onClick={() => setCual(s.id)}>
                <strong>{s.nombre}</strong><small>{Date.parse(s.vigente_desde) > Date.now() ? `Empieza el ${momento(s.vigente_desde)}` : `Desde el ${fechaCorta(s.vigente_desde)}`}</small>
                {s.id === actual?.id ? <Pill tone="ok">En uso</Pill> : Date.parse(s.vigente_desde) > Date.now() ? <Pill tone="accent">Programada</Pill> : null}
              </button></li>))}</ul>
          </aside>
          <Vista s={visto} onEditar={() => setEditando(editar(visto))} onCopiar={() => setEditando(nueva(visto))} onBorrada={() => { setCual(null); reload(); }} />
        </div>
      )}
    </State>
  );
}

function Vista({ s, onEditar, onCopiar, onBorrada }: { s: Script; onEditar: () => void; onCopiar: () => void; onBorrada: () => void }) {
  const [borrar, setBorrar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="glass panel dm-script__vista">
      <div className="panel__head"><div><h2 className="panel__title">{s.nombre}</h2><p className="muted">{s.que_cambio || `${s.pasos.length} pasos`}{s.creado_por && `. La cargó ${s.creado_por}`}</p></div>
        <div className="dm-script__acc"><button type="button" className="btn btn--sm" onClick={onEditar}>Editar</button><button type="button" className="btn btn--sm" onClick={onCopiar}>Copiar a una nueva</button><button type="button" className="dm-ico" aria-label="Borrar esta versión" title="Borrar" onClick={() => setBorrar(true)}><Trash width={18} height={18} /></button></div></div>
      {error && <p className="state--error">{error}</p>}
      <ol className="dm-guion">{s.pasos.map((p) => <li key={p.id}><strong>{p.titulo}{!p.obligatorio && <Pill tone="muted">Opcional</Pill>}</strong>{p.objetivo && <small>{p.objetivo}</small>}{p.texto && <p className="dm-guion__globo">{p.texto}</p>}</li>)}</ol>
      {s.reglas && <><h3 className="section-title">Reglas</h3><p className="dm-pre">{s.reglas}</p></>}
      {borrar && <Modal title={`Borrar ${s.nombre}`} onClose={() => setBorrar(false)}><p>Se borra esta versión del script. Las demás quedan igual.</p><div className="aform__actions"><button type="button" className="btn btn--ghost" onClick={() => setBorrar(false)}>Cancelar</button><button type="button" className="btn btn--danger" onClick={async () => { setBorrar(false); try { await borrarScript(s.id); onBorrada(); } catch (e) { setError((e as Error).message); } }}>Borrar</button></div></Modal>}
    </section>
  );
}

function Editor({ b, onCancelar, onListo }: { b: Borrador; onCancelar: () => void; onListo: (id: string) => void }) {
  const [v, setV] = useState(b);
  const [pegar, setPegar] = useState(false);
  const [pegado, setPegado] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cambiar = (i: number, x: Partial<PasoScript>) => setV({ ...v, pasos: v.pasos.map((p, j) => (j === i ? { ...p, ...x } : p)) });
  const mover = (i: number, d: -1 | 1) => { const ps = [...v.pasos]; [ps[i], ps[i + d]] = [ps[i + d], ps[i]]; setV({ ...v, pasos: ps }); };
  const partes = partirScript(pegado);
  const guardar = async (como: 'esta' | 'nueva') => {
    if (!v.nombre.trim()) return setError('Falta el nombre de la versión.');
    const pasos = v.pasos.filter((p) => p.titulo.trim() || p.texto.trim());
    if (!pasos.length) return setError('Cargá al menos un paso.');
    if (pasos.some((p) => !p.titulo.trim())) return setError('Hay un paso sin nombre.');
    setOcupado(true);
    setError(null);
    try {
      onListo(await guardarScript({ ...(como === 'esta' && v.id ? { id: v.id } : {}), nombre: v.nombre, vigente_desde: v.desde === 'ahora' ? new Date().toISOString() : deCampo(v.desde), pasos, reglas: v.reglas, que_cambio: v.que_cambio }));
    } catch (e) { setError((e as Error).message); setOcupado(false); }
  };
  return (
    <div className="dm-editor">
      <div className="dm-editor__top"><h2 className="section-title">{v.id ? `Editar ${b.nombre}` : 'Nueva versión'}</h2><button type="button" className="btn btn--sm" onClick={() => setPegar(true)}>Pegar un script entero</button></div>
      <section className="glass panel aform">
        <Field label="Nombre"><input className="field" value={v.nombre} maxLength={80} onChange={(e) => setV({ ...v, nombre: e.target.value })} /></Field>
        <Field label="Vale desde">
          {v.desde === 'ahora' ? <button type="button" className="btn dm-editor__ahora" onClick={() => setV({ ...v, desde: aCampo(new Date().toISOString()) })}>Ahora mismo <small>Cambiar</small></button>
            : <Fecha type="datetime-local" step={900} value={v.desde} onChange={(e) => setV({ ...v, desde: e.target.value || 'ahora' })} />}
        </Field>
        <Field label="Qué cambió" full><input className="field" value={v.que_cambio} maxLength={200} onChange={(e) => setV({ ...v, que_cambio: e.target.value })} placeholder="Para acordarte después al comparar" /></Field>
        <p className="muted afield--full">Cada chat se mide con la versión que valía cuando el setter lo empezó.</p>
      </section>
      <ol className="dm-editor__pasos">
        {v.pasos.map((p, i) => (
          <li key={p.id} className="glass panel">
            <div className="dm-editor__cab"><span className="dm-elegir__n">{i + 1}</span><input className="field" value={p.titulo} maxLength={120} onChange={(e) => cambiar(i, { titulo: e.target.value })} placeholder="Nombre del paso" aria-label={`Nombre del paso ${i + 1}`} />
              <button type="button" className="dm-ico" disabled={!i} onClick={() => mover(i, -1)} aria-label="Subir el paso">↑</button><button type="button" className="dm-ico" disabled={i === v.pasos.length - 1} onClick={() => mover(i, 1)} aria-label="Bajar el paso">↓</button>
              <button type="button" className="dm-ico" disabled={v.pasos.length === 1} onClick={() => setV({ ...v, pasos: v.pasos.filter((_, j) => j !== i) })} aria-label="Sacar el paso"><Trash width={18} height={18} /></button></div>
            <Field label="Mensaje"><textarea className="field" rows={3} maxLength={2000} value={p.texto} onChange={(e) => cambiar(i, { texto: e.target.value })} placeholder="Hola [nombre], …" /></Field>
            <Field label="Qué tiene que lograr"><input className="field" value={p.objetivo} maxLength={600} onChange={(e) => cambiar(i, { objetivo: e.target.value })} placeholder="Saber si ya vende o arranca" /></Field>
            <button type="button" className="dm-switch" role="switch" aria-checked={p.obligatorio} onClick={() => cambiar(i, { obligatorio: !p.obligatorio })}><span><strong>Cuenta para el puntaje</strong></span><i aria-hidden="true" /></button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn" disabled={v.pasos.length >= 25} onClick={() => setV({ ...v, pasos: [...v.pasos, paso()] })}>Agregar un paso</button>
      <section className="glass panel"><Field label="Reglas que valen en todo el chat"><textarea className="field" rows={3} maxLength={4000} value={v.reglas} onChange={(e) => setV({ ...v, reglas: e.target.value })} placeholder="No pasar precios. Una pregunta por mensaje." /></Field></section>
      {error && <p className="state--error" role="alert">{error}</p>}
      <div className="dm-editor__pie">
        <button type="button" className="btn btn--ghost" onClick={onCancelar} disabled={ocupado}>Cancelar</button>
        {v.id && <button type="button" className="btn" disabled={ocupado} onClick={() => { setV({ ...v, id: undefined, desde: 'ahora', nombre: `${v.nombre} (nueva)` }); }}>Pasarla a versión nueva</button>}
        <button type="button" className="btn btn--primary" onClick={() => void guardar('esta')} disabled={ocupado}>{ocupado ? 'Guardando…' : v.id ? 'Guardar' : 'Guardar la versión'}</button>
      </div>
      {pegar && (
        <Modal title="Pegar un script entero" onClose={() => setPegar(false)}>
          <Field label="Separá los pasos con un renglón en blanco"><textarea className="field" rows={10} value={pegado} onChange={(e) => setPegado(e.target.value)} autoFocus /></Field>
          <p className="muted">{partes.length ? `${partes.length === 1 ? 'Queda 1 paso' : `Quedan ${partes.length} pasos`}. Reemplaza lo que hay, y después lo podés retocar.` : 'Si un paso empieza con un título corto o un número, se usa como nombre.'}</p>
          <div className="aform__actions"><button type="button" className="btn btn--ghost" onClick={() => setPegar(false)}>Cancelar</button><button type="button" className="btn btn--primary" disabled={!partes.length} onClick={() => { setV({ ...v, pasos: partes.map((p) => ({ ...paso(), ...p })) }); setPegar(false); }}>Usar estos pasos</button></div>
        </Modal>
      )}
    </div>
  );
}
