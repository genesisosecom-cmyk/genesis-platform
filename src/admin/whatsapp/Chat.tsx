import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, External } from '../../components/Icons';
import { useRealtime } from '../../lib/realtime';
import { useAsync } from '../../lib/useAsync';
import { Field, Modal } from '../ui';
import { momento, vigente } from '../dm/api';
import { Avatar, Foto, Guion, Info, MenuFlotante, Puntos, Responder } from '../dm/partes';
import {
  ACEPTA, enlaceWa, enviar, fetchMensajes, fetchPlantillas, fetchScripts, llamar, marcarVisto, NO_ACEPTA, nombreDe, paraAvatar, reaccionar, telefonoLindo, traerMedia, ventana,
  type Adjunto, type Chat as TChat, type Config, type Mensaje, type PlantillaWa, type PorMandar,
} from './api';

const TANDA = 60;
const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
/** Lo que quedó escrito y lo que falta mandar, por chat: cambiar de chat no lo pierde. */
const borradores = new Map<string, string>();
const pendientes = new Map<string, PorMandar>();

/** Un archivo del chat. WhatsApp los borra a los pocos días: el servidor los guarda, y acá se pide el link cuando se abre. */
function Archivo({ chat, m, a }: { chat: string; m: Mensaje; a: Adjunto }) {
  const local = a.url?.startsWith('blob:') ? a.url : null;
  const [url, setUrl] = useState<string | null>(local);
  const [estado, setEstado] = useState<'nada' | 'pidiendo' | 'no'>('nada');
  const pedir = async () => {
    setEstado('pidiendo');
    try { setUrl((await traerMedia(chat, m.id, a.i)).url); setEstado('nada'); } catch { setEstado('no'); }
  };
  // Las fotos se piden solas; el resto, al tocar.
  useEffect(() => { if (!url && (a.tipo === 'image' || a.tipo === 'sticker') && m.estado === 'enviado') void pedir(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [m.id, a.i]);
  if (estado === 'pidiendo') return <span className="dm-arch dm-arch--vacio">Buscando…</span>;
  if (estado === 'no') return <span className="dm-arch dm-arch--vacio">WhatsApp ya no tiene este archivo.</span>;
  if (!url) {
    return <button type="button" className="dm-arch dm-arch--vacio" onClick={() => void pedir()}>{{ image: 'Ver la foto', sticker: 'Ver el sticker', video: 'Ver el video', audio: 'Escuchar el audio', file: `Abrir ${a.nombre ?? 'el archivo'}` }[a.tipo]}</button>;
  }
  if (a.tipo === 'image' || a.tipo === 'sticker') return <a href={url} target="_blank" rel="noreferrer" className="dm-arch"><img src={url} alt={a.tipo === 'sticker' ? 'Sticker' : 'Foto'} loading="lazy" /></a>;
  if (a.tipo === 'video') return <video className="dm-arch" src={url} controls preload="metadata" />;
  if (a.tipo === 'audio') return <audio className="dm-arch dm-arch--audio" src={url} controls preload="metadata" />;
  return <a href={url} target="_blank" rel="noreferrer" className="dm-arch dm-arch--vacio">{a.nombre ?? 'Abrir el archivo'}</a>;
}

/** El texto con sus links y las negritas de WhatsApp. Lo escribió otra persona: nunca se interpreta como HTML. */
function Texto({ t }: { t: string }) {
  return <>{t.split(/(https?:\/\/[^\s<>"]+)/g).map((x, i) => (i % 2
    ? <a key={i} href={x} target="_blank" rel="noreferrer noopener">{x.replace(/^https?:\/\/(www\.)?/, '').slice(0, 46)}{x.length > 58 ? '…' : ''}</a>
    : x.split(/(\*[^*\n]+\*)/g).map((y, j) => (j % 2 ? <strong key={`${i}-${j}`}>{y.slice(1, -1)}</strong> : y))))}</>;
}

/** Cómo va un mensaje que salió: enviado, entregado o leído, como las tildes de WhatsApp. */
const Tildes = ({ m }: { m: Mensaje }) => (m.estado !== 'enviado' ? null : m.leido_en ? <span className="wa-tildes es-leido" title={`Leído ${momento(m.leido_en).toLowerCase()}`}>✓✓</span>
  : m.entregado_en ? <span className="wa-tildes" title="Entregado">✓✓</span> : <span className="wa-tildes" title="Enviado">✓</span>);

export default function Chat({ chat, config, onVolver, onInfo, onAgendar, info, onCambio }: {
  chat: TChat; config: Config | undefined; onVolver: () => void; onInfo: () => void; onAgendar: () => void; info: boolean; onCambio: () => void;
}) {
  const [limite, setLimite] = useState(TANDA);
  const { data, error, reload } = useAsync(() => fetchMensajes(chat.id, limite), [chat.id]);
  const [locales, setLocales] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState(borradores.get(chat.id) ?? '');
  const [responde, setResponde] = useState<Mensaje | null>(null);
  const [menu, setMenu] = useState<{ m: Mensaje; en: DOMRect } | null>(null);
  const [verPlantillas, setVerPlantillas] = useState(false);
  const [verScript, setVerScript] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [archivo, setArchivo] = useState<{ file: File; url: string } | null>(null);
  const [, tic] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const abajo = useRef(true);
  const altoAntes = useRef<number | null>(null);
  const av = paraAvatar(chat);

  useRealtime([{ table: 'wa_mensajes', filter: `conversacion_id=eq.${chat.id}` }], reload, { delayMs: 250 });
  useEffect(() => { if (limite !== TANDA) reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [limite]);
  useEffect(() => { const t = window.setInterval(() => tic((n) => n + 1), 30_000); return () => window.clearInterval(t); }, []);

  const mensajes = useMemo(() => {
    const ya = new Set((data ?? []).map((m) => m.clave).filter(Boolean));
    return [...(data ?? []), ...locales.filter((m) => !ya.has(m.clave))];
  }, [data, locales]);
  const porId = useMemo(() => new Map(mensajes.map((m) => [m.id, m])), [mensajes]);

  // Leído al abrirlo y cuando llega algo con el chat a la vista. No se marca con la pestaña de fondo.
  const cual = chat.sin_leer > 0 ? chat.ultimo_en : null;
  useEffect(() => {
    if (!cual) return;
    const ver = () => {
      if (document.visibilityState !== 'visible') return;
      marcarVisto(chat.id).then(onCambio).catch(() => undefined);
      if (config?.estado === 'conectada') llamar('visto', { chat: chat.id }).catch(() => undefined);
    };
    ver();
    document.addEventListener('visibilitychange', ver);
    return () => document.removeEventListener('visibilitychange', ver);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id, cual, config?.estado]);

  useLayoutEffect(() => {
    const el = caja.current;
    if (!el || !data) return;
    if (altoAntes.current !== null) { el.scrollTop += el.scrollHeight - altoAntes.current; altoAntes.current = null; } else if (abajo.current) el.scrollTop = el.scrollHeight;
  }, [mensajes, data]);
  useLayoutEffect(() => {
    const el = campo.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [texto]);
  useEffect(() => { borradores.set(chat.id, texto); }, [chat.id, texto]);
  useEffect(() => () => { if (archivo) URL.revokeObjectURL(archivo.url); }, [archivo]);

  const v = ventana(chat.ultimo_lead_en);
  const apagado = config?.estado === 'pausada' || config?.estado === 'sin_conectar' || chat.grupo;
  const libre = v.estado === 'libre' && !apagado;

  const mandar = useCallback(async (p: PorMandar, nuevo: Mensaje | null) => {
    pendientes.set(p.clave, p);
    if (nuevo) setLocales((l) => [...l, nuevo]); else setLocales((l) => l.map((m) => (m.clave === p.clave ? { ...m, estado: 'enviando', error: null } : m)));
    abajo.current = true;
    try {
      await enviar(chat.id, p);
      pendientes.delete(p.clave);
      setLocales((l) => l.map((m) => (m.clave === p.clave ? { ...m, estado: 'enviado' } : m)));
    } catch (e) {
      setLocales((l) => l.map((m) => (m.clave === p.clave ? { ...m, estado: 'fallo', error: (e as Error).message } : m)));
    }
    reload();
    onCambio();
  }, [chat.id, reload, onCambio]);

  const base = (clave: string, texto: string, extra: Partial<Mensaje> = {}): Mensaje => ({
    id: `local:${clave}`, clave, conversacion_id: chat.id, de: 'setter', autor_nombre: null, texto, adjuntos: [], botones: [], plantilla: null, responde_a: null, reacciones: [],
    en: new Date().toISOString(), entregado_en: null, leido_en: null, editado: false, borrado: false, sin_contenido: false, estado: 'enviando', error: null, ...extra,
  });
  const escribir = (t: string, file: { file: File; url: string } | null = null) => {
    const limpio = t.trim();
    if ((!limpio && !file) || !libre || limpio.length > 4096) return;
    const clave = crypto.randomUUID(), responde_a = responde?.id ?? null;
    const tipo = (file ? (file.file.type === 'application/pdf' ? 'file' : file.file.type.split('/')[0]) : null) as Adjunto['tipo'] | null;
    // En WhatsApp la foto lleva el texto abajo, en un solo mensaje.
    void mandar({ clave, texto: limpio, responde_a, archivo: file?.file }, base(clave, limpio, { responde_a, adjuntos: file && tipo ? [{ tipo, url: URL.createObjectURL(file.file), nombre: file.file.name, i: 0 }] : [] }));
    setTexto('');
    setArchivo(null);
    setResponde(null);
  };
  const plantilla = (p: PlantillaWa, variables: string[]) => {
    let i = 0;
    const armado = p.texto.replace(/\{\{\s*[^}]+\s*\}\}/g, (x) => variables[i++] ?? x);
    const clave = crypto.randomUUID();
    void mandar({ clave, texto: '', plantilla: { nombre: p.nombre, idioma: p.idioma, variables } }, base(clave, armado, { plantilla: p.nombre }));
    setVerPlantillas(false);
  };
  const reintentar = (m: Mensaje) => {
    const p = m.clave ? pendientes.get(m.clave) : null;
    if (m.clave) void mandar(p ?? { clave: m.clave, texto: m.texto, responde_a: m.responde_a }, null);
  };
  const reaccion = async (m: Mensaje, emoji: string) => {
    setMenu(null);
    const mia = m.reacciones.find((r) => r.de === 'equipo')?.emoji;
    try { await reaccionar(chat.id, m.id, mia === emoji ? null : emoji); reload(); } catch (e) { setAviso((e as Error).message); }
  };
  const tecla = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // En la compu, Enter manda y Shift+Enter baja. En el celular, Enter baja: se manda con el botón.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover)').matches) { e.preventDefault(); escribir(texto, archivo); }
  };
  const elegir = (f: File | undefined) => {
    if (!f) return;
    if (!ACEPTA.split(',').includes(f.type)) return setAviso(NO_ACEPTA);
    setAviso(null);
    setArchivo({ file: f, url: URL.createObjectURL(f) });
  };
  const wa = enlaceWa(chat.telefono);

  return (
    <section className="dm-chat" aria-label={`Chat con ${nombreDe(chat)}`}>
      <header className="dm-chat__top">
        <button type="button" className="dm-ico dm-chat__volver" onClick={onVolver} aria-label="Volver a los chats"><ArrowLeft width={22} height={22} /></button>
        <button type="button" className="dm-chat__quien" onClick={onInfo} aria-expanded={info}>
          <Avatar chat={av} size={38} />
          <span><strong>{nombreDe(chat)}</strong><small>{chat.grupo ? 'Grupo' : chat.contacto ? (chat.nombre && chat.nombre !== chat.contacto ? `~${chat.nombre}` : 'WhatsApp') : 'Sin agendar'}</small></span>
        </button>
        {!chat.contacto && !chat.grupo && <button type="button" className="btn btn--sm" onClick={onAgendar}>Agendar</button>}
        {wa && !chat.grupo && <a className="dm-ico" href={wa} target="_blank" rel="noreferrer" aria-label="Abrir en WhatsApp" title="Abrir en WhatsApp"><External width={20} height={20} /></a>}
        <button type="button" className={`dm-ico${info ? ' is-on' : ''}`} onClick={onInfo} aria-label="Ficha del lead" title="Ficha del lead"><Info /></button>
      </header>

      <div className="dm-chat__caja wa-caja" ref={caja} role="log" aria-live="polite" onScroll={(e) => { const el = e.currentTarget; abajo.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {error && <p className="dm-chat__nota">No se pudieron traer los mensajes. <button type="button" className="link" onClick={reload}>Probar de nuevo</button></p>}
        {!data && !error && <p className="dm-chat__nota">Cargando…</p>}
        {data && data.length >= limite && <button type="button" className="btn btn--sm dm-chat__mas" onClick={() => { altoAntes.current = caja.current?.scrollHeight ?? null; setLimite((n) => n + TANDA); }}>Ver mensajes anteriores</button>}
        {data && data.length < limite && <div className="dm-chat__perfil"><Avatar chat={av} size={84} /><strong>{nombreDe(chat)}</strong><span>{chat.telefono ? telefonoLindo(chat.telefono) : chat.usuario ?? ''}</span></div>}
        {mensajes.map((m, i) => {
          const antes = mensajes[i - 1], sigue = mensajes[i + 1];
          const corte = !antes || Date.parse(m.en) - Date.parse(antes.en) > 3_600_000;
          const mio = m.de !== 'lead';
          const quien = (x: Mensaje) => `${x.de}:${x.de === 'setter' ? x.autor_nombre ?? '' : ''}`;
          const primero = corte || quien(antes) !== quien(m);
          const ultimo = !sigue || quien(sigue) !== quien(m) || Date.parse(sigue.en) - Date.parse(m.en) > 3_600_000;
          const cita = m.responde_a ? porId.get(m.responde_a) : null;
          const rotulo = m.de === 'automatico' ? 'Automático' : m.de === 'whatsapp' ? 'Desde el celular' : m.de === 'setter' ? m.autor_nombre : null;
          return (
            <div key={m.clave ?? m.id}>
              {corte && <p className="dm-chat__hora">{momento(m.en)}</p>}
              <div className={`dm-m${mio ? ' dm-m--mio wa-m--mio' : ''}${m.de === 'automatico' ? ' dm-m--auto' : ''}${primero ? ' es-primero' : ''}${ultimo ? ' es-ultimo' : ''}${m.estado === 'enviando' ? ' va' : ''}`}>
                {!mio && <span className="dm-m__av">{ultimo && <Avatar chat={av} size={28} />}</span>}
                <div className="dm-m__col">
                  {primero && rotulo && <span className="dm-m__quien">{rotulo}{m.plantilla && ' · plantilla'}</span>}
                  {m.responde_a && <span className="dm-m__cita">{cita ? `Respuesta a: ${cita.texto || 'un archivo'}` : 'Respuesta a un mensaje anterior'}</span>}
                  <div className="dm-m__fila">
                    <div className="dm-m__globos">
                      {m.borrado ? <p className="dm-m__globo es-vacio">Mensaje eliminado</p> : (
                        <>
                          {m.adjuntos.map((a) => <Archivo key={a.i} chat={chat.id} m={m} a={a} />)}
                          {m.texto && <p className="dm-m__globo"><Texto t={m.texto} /></p>}
                          {m.sin_contenido && !m.botones.length && <p className="dm-m__globo es-vacio">Este tipo de mensaje no se ve acá.{wa && <> <a href={wa} target="_blank" rel="noreferrer">Verlo en WhatsApp</a></>}</p>}
                          {m.botones.length > 0 && <ul className="dm-m__botones">{m.botones.map((b) => <li key={b}>{b}</li>)}</ul>}
                        </>
                      )}
                      {m.reacciones.length > 0 && <span className="dm-m__reac">{m.reacciones.map((r) => r.emoji).join('')}</span>}
                    </div>
                    {m.estado === 'enviado' && !m.borrado && <button type="button" className="dm-m__mas" aria-label="Opciones del mensaje" aria-haspopup="menu" onClick={(e) => setMenu({ m, en: e.currentTarget.getBoundingClientRect() })}><Puntos width={18} height={18} /></button>}
                  </div>
                  {m.estado === 'fallo' && <span className="dm-m__fallo">No salió. {m.error} {m.clave && <button type="button" onClick={() => reintentar(m)}>Reintentar</button>}</span>}
                  {mio && ultimo && m.estado === 'enviado' && <span className="dm-m__pie"><Tildes m={m} /></span>}
                  {m.editado && !m.borrado && <span className="dm-m__pie">Editado</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <footer className="dm-pie">
        {aviso && <p className="dm-pie__aviso es-mal" role="alert">{aviso} <button type="button" onClick={() => setAviso(null)}>Cerrar</button></p>}
        {config?.estado === 'pausada' ? <p className="dm-pie__aviso">WhatsApp está en pausa.</p>
          : chat.grupo ? <p className="dm-pie__aviso">Es un grupo: se contesta desde el celular.</p>
          : chat.bloqueado ? <p className="dm-pie__aviso es-ojo">Este contacto está bloqueado en el número.</p>
          : v.estado === 'plantilla' ? (
            <p className="dm-pie__aviso">
              {chat.ultimo_lead_en ? 'Pasaron más de 24 horas desde lo último que escribió: WhatsApp solo deja mandar una plantilla aprobada.' : 'Todavía no escribió: para empezar la charla, WhatsApp pide una plantilla aprobada.'}
              {' '}<button type="button" onClick={() => setVerPlantillas(true)}>Mandar una plantilla</button>
            </p>
          )
          : v.vence! - Date.now() < 6 * 3_600_000 && chat.ultimo_de === 'lead' ? <p className="dm-pie__aviso es-ojo">Quedan {Math.max(1, Math.round((v.vence! - Date.now()) / 3_600_000))} h para contestar con texto libre.</p> : null}
        {responde && <div className="dm-pie__cita"><span>Respondiendo a: {responde.texto || 'un archivo'}</span><button type="button" className="dm-ico" onClick={() => setResponde(null)} aria-label="No responder a ese mensaje">✕</button></div>}
        {archivo && <div className="dm-pie__cita">{archivo.file.type.startsWith('image') ? <img src={archivo.url} alt="Foto elegida" /> : <span>{archivo.file.name}</span>}<button type="button" className="dm-ico" onClick={() => setArchivo(null)} aria-label="Sacar el archivo">✕</button></div>}
        {libre && (
          <div className="dm-comp">
            <label className="dm-ico" title="Mandar una foto, un video, un audio o un PDF"><Foto /><input type="file" accept={ACEPTA} aria-label="Elegir una foto, un video, un audio o un PDF" onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ''; }} /></label>
            <textarea ref={campo} rows={1} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={tecla} placeholder="Escribí un mensaje…" aria-label="Escribí un mensaje" />
            {texto.length > 3900 && <span className={`dm-comp__cuenta${texto.trim().length > 4096 ? ' es-mal' : ''}`}>{4096 - texto.trim().length}</span>}
            {texto.trim() || archivo ? <button type="button" className="dm-comp__enviar" onClick={() => escribir(texto, archivo)} disabled={texto.trim().length > 4096}>Enviar</button>
              : <><button type="button" className="dm-ico" onClick={() => setVerScript(true)} aria-label="Usar el script" title="Usar el script"><Guion /></button><button type="button" className="btn btn--sm btn--ghost" onClick={() => setVerPlantillas(true)} title="Mandar una plantilla aprobada">Plantilla</button></>}
          </div>
        )}
      </footer>

      {menu && (
        <MenuFlotante en={menu.en} onClose={() => setMenu(null)}>
          <div className="dm-menu__emojis">{EMOJIS.map((e) => <button key={e} type="button" onClick={() => void reaccion(menu.m, e)} aria-label={`Reaccionar con ${e}`} className={menu.m.reacciones.some((r) => r.de === 'equipo' && r.emoji === e) ? 'is-on' : ''}>{e}</button>)}</div>
          {libre && <button type="button" role="menuitem" onClick={() => { setResponde(menu.m); setMenu(null); campo.current?.focus(); }}><Responder width={18} height={18} /> Responder</button>}
          {menu.m.texto && <button type="button" role="menuitem" onClick={() => { void navigator.clipboard?.writeText(menu.m.texto); setMenu(null); }}>Copiar el texto</button>}
        </MenuFlotante>
      )}
      {verPlantillas && <ElegirPlantilla chat={chat} onClose={() => setVerPlantillas(false)} onMandar={plantilla} />}
      {verScript && <ElegirPaso chat={chat} onClose={() => setVerScript(false)} onElegir={(t) => { setTexto(t); setVerScript(false); window.setTimeout(() => campo.current?.focus(), 200); }} />}
    </section>
  );
}

/** El script a mano: tocar un paso lo deja escrito para retocarlo antes de mandar. */
function ElegirPaso({ chat, onClose, onElegir }: { chat: TChat; onClose: () => void; onElegir: (t: string) => void }) {
  const { data, error } = useAsync(fetchScripts, []);
  const s = data ? vigente(data) : null;
  const nombre = ((chat.contacto || chat.nombre).split(' ')[0] || '').trim();
  return (
    <Modal title={s ? s.nombre : 'Script'} onClose={onClose}>
      {error && <p className="state--error">{error}</p>}
      {data && !s && <p className="muted">Todavía no hay un script de WhatsApp cargado. Se carga en la pestaña Script.</p>}
      <ol className="dm-elegir">
        {s?.pasos.map((p, i) => (
          <li key={p.id}>
            <button type="button" disabled={!p.texto} onClick={() => onElegir(p.texto.replace(/\[nombre\]/gi, nombre || '[nombre]'))}>
              <span className="dm-elegir__n">{i + 1}</span><span><strong>{p.titulo}</strong><small>{p.texto || p.objetivo}</small></span>
            </button>
          </li>
        ))}
      </ol>
      {s?.reglas && <><h3 className="section-title">Reglas</h3><p className="dm-pre muted">{s.reglas}</p></>}
    </Modal>
  );
}

/** Las plantillas aprobadas del número: se elige una, se completan sus datos y se ve cómo le va a llegar. */
function ElegirPlantilla({ chat, onClose, onMandar }: { chat: TChat; onClose: () => void; onMandar: (p: PlantillaWa, variables: string[]) => void }) {
  const { data, error, loading } = useAsync(fetchPlantillas, []);
  const [cual, setCual] = useState<PlantillaWa | null>(null);
  const [vars, setVars] = useState<string[]>([]);
  const nombre = ((chat.contacto || chat.nombre).split(' ')[0] || '').trim();
  const abrir = (p: PlantillaWa) => { setCual(p); setVars(Array.from({ length: p.variables }, (_, i) => (i === 0 && nombre ? nombre : ''))); };
  let i = 0;
  const vista = cual ? cual.texto.replace(/\{\{\s*[^}]+\s*\}\}/g, (x) => vars[i++] || x) : '';
  return (
    <Modal title={cual ? cual.nombre.replace(/_/g, ' ') : 'Mandar una plantilla'} onClose={onClose}>
      {error && <p className="state--error">{error}</p>}
      {loading && <p className="muted">Buscando las plantillas aprobadas…</p>}
      {data && !data.length && <p className="muted">Este número no tiene plantillas aprobadas. Se crean en Zernio o en el administrador de WhatsApp de Meta, y Meta las revisa antes de que se puedan usar.</p>}
      {!cual && data && data.length > 0 && (
        <ol className="dm-elegir">
          {data.map((p) => (
            <li key={`${p.nombre}-${p.idioma}`}>
              <button type="button" onClick={() => abrir(p)}>
                <span className="dm-elegir__n">{p.idioma.slice(0, 2).toUpperCase()}</span><span><strong>{p.nombre.replace(/_/g, ' ')}</strong><small>{p.texto || 'Sin texto'}</small></span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {cual && (
        <form className="aform" onSubmit={(e) => { e.preventDefault(); if (vars.every((x) => x.trim())) onMandar(cual, vars.map((x) => x.trim())); }}>
          {vars.map((x, n) => <Field key={n} label={`Dato ${n + 1}`} full><input className="field" value={x} onChange={(e) => setVars(vars.map((y, m) => (m === n ? e.target.value : y)))} required /></Field>)}
          <div className="wa-vista" aria-label="Cómo le llega"><p className="dm-m__globo"><Texto t={vista} /></p></div>
          {cual.categoria === 'MARKETING' && <p className="muted">Es de marketing: WhatsApp cobra más por estas y puede no entregarla si la persona no acepta promociones.</p>}
          <div className="aform__actions"><button type="button" className="btn btn--ghost" onClick={() => setCual(null)}>Elegir otra</button><button className="btn btn--primary" disabled={!vars.every((x) => x.trim())}>Mandar</button></div>
        </form>
      )}
    </Modal>
  );
}
