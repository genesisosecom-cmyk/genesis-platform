import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Doc, External, Play } from '../../components/Icons';
import { todayISO } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { conMensaje, fetchLeadMagnets, plano, removeLeadMagnet, saveLeadMagnet, tipoDe, type LeadMagnet, type LeadMagnetInput, type MagnetReel } from '../../funnels/leadMagnets';
import { Fecha } from '../campos/Fecha';
import { EmptyState, Field, Modal, Pill, State } from '../ui';
import './leadmagnets.css';

const dia = (iso: string) => {
  const hoy = new Date(`${todayISO()}T12:00:00`);
  const d = new Date(`${iso}T12:00:00`);
  const n = Math.round((d.getTime() - hoy.getTime()) / 86_400_000);
  if (n === 0) return 'Hoy';
  if (n === 1) return 'Mañana';
  if (n === -1) return 'Ayer';
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', ...(d.getFullYear() !== hoy.getFullYear() && Math.abs(n) > 60 ? { year: 'numeric' } : {}) });
};
/** Los que ya salieron o van a salir: los frenados se ven solo en la ficha. */
const salen = (m: LeadMagnet) => m.reels.filter((r) => r.estado !== 'sin-salir').length;
const reelsDe = (n: number) => (n === 1 ? '1 reel' : `${n} reels`);

/** Copia y avisa en el mismo botón. Si el navegador no deja, `fallo` queda en true y se muestra el link para copiarlo a mano. */
function useCopiar() {
  const [copiado, setCopiado] = useState<string | null>(null);
  const [fallo, setFallo] = useState(false);
  const reloj = useRef(0);
  const copiar = async (id: string, texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setFallo(false);
      setCopiado(id);
      window.clearTimeout(reloj.current);
      reloj.current = window.setTimeout(() => setCopiado(null), 1800);
      return true;
    } catch {
      setFallo(true);
      return false;
    }
  };
  return { copiado, fallo, copiar };
}

/** Todos los lead magnets a mano: buscar, copiar el link con un toque y abrir la ficha. */
export default function LeadMagnetsPage() {
  const { data, loading, error, reload } = useAsync(fetchLeadMagnets, []);
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState<string | null>(null);
  const [nuevo, setNuevo] = useState(false);
  const { copiado, copiar } = useCopiar();

  const lista = useMemo(() => {
    const partes = plano(q).split(/\s+/).filter(Boolean);
    return (data ?? []).filter((m) => { const t = plano(`${m.nombre} ${m.tema} ${m.palabra ?? ''}`); return partes.every((p) => t.includes(p)); });
  }, [data, q]);
  const actual = data?.find((m) => m.key === abierto) ?? null;

  return (
    <>
      <div className="lmag__top">
        <input className="field field--search" type="search" placeholder="Nombre, tema o palabra" aria-label="Buscar un lead magnet" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn btn--primary" onClick={() => setNuevo(true)}>Agregar</button>
      </div>

      <State loading={loading} error={error} empty={!data?.length} emptyState={{ title: 'Todavía no hay lead magnets', text: 'El de cada trial reel aparece solo cuando se carga el día. Los demás los sumás vos.', action: { label: 'Agregar uno', onClick: () => setNuevo(true) } }}>
        {!lista.length ? <EmptyState title="Ninguno coincide" text={`No hay lead magnets con "${q.trim()}".`} /> : (
          <ul className="lmag glass">
            {lista.map((m) => {
              const ok = copiado === m.key;
              return (
                <li key={m.key} className="lmag__row">
                  <button type="button" className="lmag__main" onClick={() => setAbierto(m.key)}>
                    <span className="lmag__icon" aria-hidden="true">{tipoDe(m.url) === 'Video' ? <Play width={18} height={18} /> : <Doc width={18} height={18} />}</span>
                    <span className="lmag__txt">
                      <strong>{m.nombre}</strong>
                      {m.tema && !plano(m.nombre).includes(plano(m.tema)) && <span className="lmag__tema">{m.tema}</span>}
                      <span className="lmag__meta">
                        {m.palabra && <b>{m.palabra}</b>}
                        <span>{dia(m.fecha)}</span>
                        {salen(m) > 0 && <span>{reelsDe(salen(m))}</span>}
                      </span>
                    </span>
                  </button>
                  <button type="button" className={`btn lmag__copy${ok ? ' btn--done' : ''}`} aria-label={ok ? 'Link copiado' : `Copiar el link de ${m.nombre}`} onClick={() => void copiar(m.key, m.url).then((bien) => { if (!bien) setAbierto(m.key); })}>
                    {ok ? <Check width={16} height={16} /> : <Copy width={16} height={16} />}<span>{ok ? 'Copiado' : 'Copiar link'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <p className="lmag__sr" role="status">{copiado ? 'Link copiado' : ''}</p>
      </State>

      {actual && <Ficha key={actual.key} m={actual} onClose={() => setAbierto(null)} onChanged={reload} />}
      {nuevo && (
        <Modal title="Agregar lead magnet" onClose={() => setNuevo(false)}>
          <Formulario m={null} onCancel={() => setNuevo(false)} onSaved={() => { setNuevo(false); setQ(''); reload(); }} />
        </Modal>
      )}
    </>
  );
}

const ESTADO: Record<MagnetReel['estado'], ['ok' | 'accent' | 'muted', string]> = { subido: ['ok', 'Subido'], programado: ['accent', 'Programado'], 'sin-salir': ['muted', 'Sin salir'] };

function Ficha({ m, onClose, onChanged }: { m: LeadMagnet; onClose: () => void; onChanged: () => void }) {
  const [editando, setEditando] = useState(false);
  const { copiado, fallo, copiar } = useCopiar();
  if (editando) {
    return (
      <Modal title="Editar lead magnet" onClose={onClose}>
        <Formulario m={m} onCancel={() => setEditando(false)} onSaved={() => { setEditando(false); onChanged(); }} onRemoved={() => { onClose(); onChanged(); }} />
      </Modal>
    );
  }
  return (
    <Modal title={m.nombre} onClose={onClose}>
      <div className="lmficha">
        <div className="lmficha__go">
          <button type="button" className={`btn btn--lg ${copiado === 'link' ? 'btn--done' : 'btn--primary'}`} onClick={() => void copiar('link', m.url)}>
            {copiado === 'link' ? <Check width={18} height={18} /> : <Copy width={18} height={18} />}{copiado === 'link' ? 'Link copiado' : 'Copiar link'}
          </button>
          <a className="btn btn--lg" href={m.url} target="_blank" rel="noopener noreferrer"><External width={18} height={18} />Abrir</a>
        </div>
        {fallo && <div className="lmficha__fallo" role="alert"><p>El navegador no me dejó copiarlo. Mantené apretado el link y copialo:</p><input className="field" readOnly value={m.url} onFocus={(e) => e.target.select()} aria-label="Link" /></div>}

        <dl className="lmficha__datos">
          {m.palabra && <div><dt>Palabra</dt><dd>{m.palabra}</dd></div>}
          {m.tema && <div><dt>Tema</dt><dd>{m.tema}</dd></div>}
          <div><dt>Fecha</dt><dd>{dia(m.fecha)}</dd></div>
          <div><dt>Formato</dt><dd>{tipoDe(m.url)}</dd></div>
        </dl>

        <section className="lmficha__wpp">
          <header><h3>Para WhatsApp</h3><button type="button" className={`btn btn--sm${copiado === 'wpp' ? ' btn--done' : ''}`} onClick={() => void copiar('wpp', conMensaje(m))}>{copiado === 'wpp' ? 'Copiado' : 'Copiar mensaje'}</button></header>
          <p>{conMensaje(m)}</p>
        </section>

        {m.reels.length > 0 && (
          <section className="lmficha__reels">
            <h3>Reels que lo usan</h3>
            <ul>
              {m.reels.map((r) => {
                const [tono, label] = ESTADO[r.estado];
                const cuerpo = <><span>{r.titulo}</span><small>{r.fecha && r.estado !== 'sin-salir' ? dia(new Date(r.fecha).toLocaleDateString('en-CA')) : ''}</small><Pill tone={tono}>{label}</Pill></>;
                return <li key={r.id}>{r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer">{cuerpo}</a> : <div>{cuerpo}</div>}</li>;
              })}
            </ul>
          </section>
        )}
        <button type="button" className="btn btn--ghost lmficha__edit" onClick={() => setEditando(true)}>Editar</button>
      </div>
    </Modal>
  );
}

function Formulario({ m, onCancel, onSaved, onRemoved }: { m: LeadMagnet | null; onCancel: () => void; onSaved: () => void; onRemoved?: () => void }) {
  const [v, setV] = useState<LeadMagnetInput>(m ? { nombre: m.nombre, tema: m.tema, palabra: m.palabra, url: m.url, fecha: m.fecha, mensaje: m.mensaje } : { nombre: '', tema: '', palabra: null, url: '', fecha: todayISO(), mensaje: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seguro, setSeguro] = useState(false);
  const set = (x: Partial<LeadMagnetInput>) => setV((a) => ({ ...a, ...x }));
  const run = async (fn: () => Promise<void>, listo: () => void) => {
    setBusy(true);
    setError(null);
    try { await fn(); listo(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const guardar = (e: { preventDefault: () => void }) => {
    e.preventDefault();
    if (!v.nombre.trim()) return setError('Falta el nombre.');
    if (!/^https:\/\/[^\s.]+\.\S+$/.test(v.url.trim())) return setError('Falta el link, o no empieza con https://');
    void run(() => saveLeadMagnet(m, v), onSaved);
  };
  const deReels = !!m?.origen;
  return (
    <form className="aform" onSubmit={guardar} noValidate>
      <Field label="Nombre" full><input className="field" maxLength={160} value={v.nombre} onChange={(e) => set({ nombre: e.target.value })} placeholder="Playbook de…" /></Field>
      <Field label="Link" full><input className="field" type="url" inputMode="url" autoCapitalize="none" value={v.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://" /></Field>
      <Field label="Palabra que comentan"><input className="field" maxLength={40} autoCapitalize="characters" value={v.palabra ?? ''} onChange={(e) => set({ palabra: e.target.value })} placeholder="CREATIVOS" /></Field>
      {deReels ? null : <Field label="Fecha"><Fecha type="date" className="field" value={v.fecha} onChange={(e) => set({ fecha: e.target.value || todayISO() })} /></Field>}
      <Field label="Tema" full={!deReels}><input className="field" maxLength={300} value={v.tema} onChange={(e) => set({ tema: e.target.value })} /></Field>
      <Field label="Mensaje de WhatsApp (opcional, el link va solo abajo)" full><textarea className="field field--area" rows={3} maxLength={1000} value={v.mensaje} onChange={(e) => set({ mensaje: e.target.value })} placeholder={`Buenas! Acá tenés lo que pediste: ${v.nombre.trim() || 'el playbook'}`} /></Field>
      {deReels && <p className="muted afield--full lmform__nota">Vino de los trial reels. Lo que cambies acá se ve solo en esta lista: los reels quedan como están.</p>}
      {error && <p className="state--error afield--full" role="alert">{error}</p>}
      <div className="lmform__foot afield--full">
        {m?.rowId && onRemoved && (seguro
          ? <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void run(() => removeLeadMagnet(m.rowId!), onRemoved)}>{deReels ? 'Sí, volver al original' : 'Sí, eliminarlo'}</button>
          : <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => setSeguro(true)}>{deReels ? 'Volver al original' : 'Eliminar'}</button>)}
        <span />
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onCancel}>Cancelar</button>
        <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </div>
    </form>
  );
}
