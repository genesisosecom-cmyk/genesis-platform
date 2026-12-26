import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';

// Los contactos que brinda Genesis (contador, laboratorio, logística…). El alumno ve la lista sin los datos:
// los datos llegan del servidor recién cuando toca Reclamar, y ese pedido queda registrado para el equipo
// (alumno, contacto, fecha y hora). Ver la migración 20261220220000_contactos_genesis.

export type ContactoDatos = { contacto_nombre: string; telefono: string; email: string; direccion: string; notas: string };
export type Contacto = { id: string; nombre: string; descripcion: string; disponible: boolean; reclamado_at: string | null; datos: ContactoDatos | null };

const DEMO: Contacto[] = [
  { id: 'contador', nombre: 'Contador', descripcion: 'Te da de alta en el monotributo y te acompaña con la facturación.', disponible: true, reclamado_at: '2026-12-20T18:47:00Z', datos: { contacto_nombre: 'Nombre de ejemplo', telefono: '+54 9 11 0000-0000', email: '', direccion: '', notas: '' } },
  { id: 'laboratorio', nombre: 'Laboratorio', descripcion: 'Fabrica tu producto y te pasa la cotización.', disponible: true, reclamado_at: null, datos: null },
  { id: 'importador', nombre: 'Importador', descripcion: 'Para traer producto o materia prima de afuera.', disponible: false, reclamado_at: null, datos: null },
  { id: 'logistica', nombre: 'Logística propia Genesis', descripcion: 'Recibe tu stock y despacha tus pedidos.', disponible: true, reclamado_at: null, datos: null },
  { id: 'inpi', nombre: 'INPI', descripcion: 'Para registrar el nombre de tu marca.', disponible: true, reclamado_at: null, datos: null },
  { id: 'senasa', nombre: 'SENASA', descripcion: 'Para los trámites ante SENASA.', disponible: false, reclamado_at: null, datos: null },
  { id: 'anmat', nombre: 'ANMAT', descripcion: 'Para los trámites ante ANMAT.', disponible: false, reclamado_at: null, datos: null },
];
const DEMO_DATOS: ContactoDatos = { contacto_nombre: 'Nombre de ejemplo', telefono: '+54 9 11 0000-0000', email: 'contacto@ejemplo.com', direccion: '', notas: 'Decile que venís de Genesis.' };

const mensaje = (e: unknown, def: string) => {
  const m = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : '';
  return m && !/fetch|network|jwt|permission/i.test(m) ? m : def;
};

async function cargar(): Promise<Contacto[]> {
  const { data, error } = await supabase.rpc('contactos_lista');
  if (error) throw error;
  return (data ?? []) as Contacto[];
}
async function reclamar(id: string): Promise<{ reclamado_at: string; datos: ContactoDatos }> {
  const { data, error } = await supabase.rpc('contactos_reclamar', { p_contacto: id });
  if (error) throw error;
  return data as { reclamado_at: string; datos: ContactoDatos };
}

const fecha = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** wa.me necesita el número solo con dígitos y con el código de país. */
const whatsapp = (tel: string) => {
  const d = tel.replace(/\D/g, '');
  return d.length >= 10 ? `https://wa.me/${d}` : null;
};
const ICONO: Record<string, string> = { contador: 'C', laboratorio: 'L', importador: 'I', logistica: 'G', inpi: 'IN', senasa: 'S', anmat: 'A' };

export default function Contactos({ demo = false }: { demo?: boolean }) {
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<Contacto[] | null>(demo ? DEMO : null);
  const [error, setError] = useState<string | null>(null);
  const [pidiendo, setPidiendo] = useState<string | null>(null);
  const [fallo, setFallo] = useState<{ id: string; txt: string } | null>(null);
  const [recien, setRecien] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const refrescar = useCallback(() => {
    if (demo) return;
    setError(null);
    cargar().then(setLista).catch((e) => setError(mensaje(e, 'No pude cargar los contactos. Probá de nuevo en un rato.')));
  }, [demo]);

  // Se carga al abrir (y cada vez que se abre, por si el equipo sumó datos).
  useEffect(() => { if (abierto) refrescar(); }, [abierto, refrescar]);
  // ?contactos=1 lo deja abierto en la demo.
  useEffect(() => { if (demo && new URLSearchParams(window.location.search).has('contactos')) setAbierto(true); }, [demo]);

  // La lista no pasa del borde de abajo de la ventana: el alto que queda debajo del botón.
  const [maxAlto, setMaxAlto] = useState<number | null>(null);
  useEffect(() => {
    if (!abierto) return;
    const medir = () => {
      const b = boxRef.current?.getBoundingClientRect();
      if (b) setMaxAlto(Math.max(260, Math.min(560, window.innerHeight - b.bottom - 24)));
    };
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [abierto]);

  // Escape o un clic afuera lo cierran.
  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAbierto(false); } };
    const onDown = (e: PointerEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setAbierto(false); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown); };
  }, [abierto]);

  const pedir = async (c: Contacto) => {
    setPidiendo(c.id);
    setFallo(null);
    try {
      const r = demo ? { reclamado_at: new Date().toISOString(), datos: DEMO_DATOS } : await reclamar(c.id);
      if (demo) await new Promise((ok) => setTimeout(ok, 500));
      setLista((l) => (l ?? []).map((x) => (x.id === c.id ? { ...x, reclamado_at: r.reclamado_at, datos: r.datos } : x)));
      setRecien(c.id);
    } catch (e) {
      setFallo({ id: c.id, txt: mensaje(e, 'No pude pedir el contacto. Probá de nuevo.') });
    } finally {
      setPidiendo(null);
    }
  };

  const listos = lista?.filter((c) => c.datos).length ?? 0;

  return (
    <div className="tbc" ref={boxRef}>
      <button type="button" className={`tbh__cfg tbc__btn${abierto ? ' is-sel' : ''}`} aria-expanded={abierto} aria-controls={panelId} onClick={() => setAbierto((v) => !v)}>
        <span className="tbc__ico" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
        </span>
        <span>Contactos de Genesis{lista ? <>: <strong>{listos} de {lista.length}</strong> pedidos</> : null}</span>
        <span className={`tbc__chev${abierto ? ' is-open' : ''}`} aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
        </span>
      </button>

      {abierto && (
        <div className="tbc__pop" id={panelId} role="region" aria-label="Contactos de Genesis" style={maxAlto ? { ['--tbc-max' as string]: `${maxAlto}px` } : undefined}>
          <p className="tbc__intro">Los contactos con los que trabaja Genesis. Tocá <strong>Reclamar</strong> y te mostramos los datos; el equipo ve qué contacto pediste y cuándo.</p>
          {error && <p className="ia__notice" role="status">{error} <button type="button" className="tbc__retry" onClick={refrescar}>Reintentar</button></p>}
          {!lista && !error && <ul className="tbc__list" aria-busy="true">{Array.from({ length: 4 }, (_, i) => <li key={i} className="tbc__item is-skel" />)}</ul>}
          {lista && lista.length === 0 && <p className="muted tbc__empty">Todavía no hay contactos cargados.</p>}
          {lista && lista.length > 0 && (
            <ul className="tbc__list">
              {lista.map((c) => (
                <li key={c.id} className={`tbc__item${c.datos ? ' is-ok' : ''}${recien === c.id ? ' is-new' : ''}`}>
                  <div className="tbc__row">
                    <span className="tbc__av" aria-hidden="true">{ICONO[c.id] ?? c.nombre.slice(0, 1).toUpperCase()}</span>
                    <div className="tbc__txt">
                      <span className="tbc__name">{c.nombre}</span>
                      {c.descripcion && <span className="tbc__desc">{c.descripcion}</span>}
                    </div>
                    {!c.datos && c.disponible && (
                      <button type="button" className="tbc__claim" onClick={() => pedir(c)} disabled={pidiendo !== null} aria-label={`Reclamar el contacto de ${c.nombre}`}>
                        {pidiendo === c.id ? <span className="tbc__spin" aria-hidden="true" /> : null}
                        {pidiendo === c.id ? 'Pidiendo…' : 'Reclamar'}
                      </button>
                    )}
                    {!c.datos && !c.disponible && <span className="tbc__soon">Muy pronto</span>}
                    {c.datos && <span className="tbc__done" aria-hidden="true">✓</span>}
                  </div>
                  {!c.datos && c.disponible && (
                    <div className="tbc__mask" aria-hidden="true"><span>•••• •••• ••••</span></div>
                  )}
                  {fallo?.id === c.id && <p className="tbc__err" role="alert">{fallo.txt}</p>}
                  {c.datos && <Datos d={c.datos} cuando={c.reclamado_at} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Datos({ d, cuando }: { d: ContactoDatos; cuando: string | null }) {
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = (txt: string, que: string) => {
    void navigator.clipboard?.writeText(txt).then(() => { setCopiado(que); window.setTimeout(() => setCopiado(null), 1500); });
  };
  const wa = d.telefono ? whatsapp(d.telefono) : null;
  return (
    <div className="tbc__datos">
      {d.contacto_nombre && <p className="tbc__who">{d.contacto_nombre}</p>}
      {d.telefono && (
        <div className="tbc__line">
          <span className="tbc__val">{d.telefono}</span>
          <span className="tbc__acts">
            {wa && <a className="tbc__act is-wa" href={wa} target="_blank" rel="noreferrer noopener">WhatsApp</a>}
            <button type="button" className="tbc__act" onClick={() => copiar(d.telefono, 'tel')}>{copiado === 'tel' ? 'Copiado' : 'Copiar'}</button>
          </span>
        </div>
      )}
      {d.email && (
        <div className="tbc__line">
          <span className="tbc__val">{d.email}</span>
          <span className="tbc__acts">
            <a className="tbc__act" href={`mailto:${d.email}`}>Escribir</a>
            <button type="button" className="tbc__act" onClick={() => copiar(d.email, 'mail')}>{copiado === 'mail' ? 'Copiado' : 'Copiar'}</button>
          </span>
        </div>
      )}
      {d.direccion && (
        <div className="tbc__line">
          <span className="tbc__val">{d.direccion}</span>
          <span className="tbc__acts"><button type="button" className="tbc__act" onClick={() => copiar(d.direccion, 'dir')}>{copiado === 'dir' ? 'Copiado' : 'Copiar'}</button></span>
        </div>
      )}
      {d.notas && <p className="tbc__notas">{d.notas}</p>}
      {cuando && <p className="tbc__when">Lo pediste el {fecha(cuando)}</p>}
    </div>
  );
}
