import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, External } from '../../components/Icons';
import { useRealtime } from '../../lib/realtime';
import { useAsync } from '../../lib/useAsync';
import { Modal } from '../ui';
import {
  enviar, fetchMensajes, fetchScripts, hace, marcarAutomatico, marcarVisto, momento, nombreDe, reaccionar, traerMedia, ventana, vigente, llamar,
  type Adjunto, type Chat as TChat, type Config, type Mensaje, type PorMandar,
} from './api';
import { Avatar, Corazon, Foto, Guion, Info, MenuFlotante, Puntos, Responder } from './partes';

const TANDA = 60;
const EMOJIS = ['❤️', '😂', '😮', '😢', '🔥', '👍'];
/** Lo que quedó escrito y lo que falta mandar, por chat: cambiar de chat no lo pierde. */
const borradores = new Map<string, string>();
const pendientes = new Map<string, PorMandar>();

/** Un archivo de Instagram: su link vence, así que si no carga se pide otro. */
function Archivo({ chat, m, a }: { chat: string; m: Mensaje; a: Adjunto }) {
  const [url, setUrl] = useState(a.url);
  const [estado, setEstado] = useState<'ok' | 'pidiendo' | 'no'>(a.url ? 'ok' : 'no');
  const pedido = useRef(false);
  const pedir = async () => {
    if (pedido.current) return setEstado('no');
    pedido.current = true;
    setEstado('pidiendo');
    try { setUrl((await traerMedia(chat, m.id, a.i)).url); setEstado('ok'); } catch { setEstado('no'); }
  };
  if (estado === 'pidiendo') return <span className="dm-arch dm-arch--vacio">Buscando…</span>;
  if (estado === 'no' || !url) {
    return <button type="button" className="dm-arch dm-arch--vacio" onClick={() => { pedido.current = false; void pedir(); }}>{{ image: 'Ver la foto', video: 'Ver el video', audio: 'Escuchar el audio', share: 'Ver lo que compartió', file: 'Abrir el archivo' }[a.tipo]}</button>;
  }
  if (a.tipo === 'image') return <a href={url} target="_blank" rel="noreferrer" className="dm-arch"><img src={url} alt="Foto" referrerPolicy="no-referrer" onError={pedir} /></a>;
  if (a.tipo === 'video') return <video className="dm-arch" src={url} controls playsInline preload="metadata" onError={pedir} />;
  if (a.tipo === 'audio') return <audio className="dm-arch dm-arch--audio" src={url} controls preload="metadata" onError={pedir} />;
  return <a href={url} target="_blank" rel="noreferrer" className="dm-arch dm-arch--vacio">{a.tipo === 'share' ? 'Ver lo que compartió' : 'Abrir el archivo'}</a>;
}

/** El texto con sus links. Lo escribió otra persona: nunca se interpreta como HTML. */
function Texto({ t }: { t: string }) {
  return <>{t.split(/(https?:\/\/[^\s<>"]+)/g).map((x, i) => (i % 2 ? <a key={i} href={x} target="_blank" rel="noreferrer noopener">{x.replace(/^https?:\/\/(www\.)?/, '').slice(0, 46)}{x.length > 58 ? '…' : ''}</a> : x))}</>;
}

export default function Chat({ chat, config, admin, onVolver, onInfo, info, onCambio, script }: {
  chat: TChat; config: Config | undefined; admin: boolean; onVolver: () => void; onInfo: () => void; info: boolean; onCambio: () => void; script: boolean;
}) {
  const [limite, setLimite] = useState(TANDA);
  const { data, error, reload } = useAsync(() => fetchMensajes(chat.id, limite), [chat.id]);
  const [locales, setLocales] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState(borradores.get(chat.id) ?? '');
  const [responde, setResponde] = useState<Mensaje | null>(null);
  const [menu, setMenu] = useState<{ m: Mensaje; en: DOMRect } | null>(null);
  const [verScript, setVerScript] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [archivo, setArchivo] = useState<{ file: File; url: string } | null>(null);
  const [, tic] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const abajo = useRef(true);
  const altoAntes = useRef<number | null>(null);

  useRealtime([{ table: 'dm_mensajes', filter: `conversacion_id=eq.${chat.id}` }], reload, { delayMs: 250 });
  // `limite` no está en las dependencias de la carga: así, al pedir más viejos, lo que se ve no se borra.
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
  const cerrado = v.estado === 'cerrada' || config?.estado === 'pausada' || config?.estado === 'sin_conectar';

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

  const escribir = (t: string, file: { file: File; url: string } | null = null) => {
    const limpio = t.trim();
    if ((!limpio && !file) || cerrado || limpio.length > 1000) return;
    const base = { conversacion_id: chat.id, de: 'setter' as const, autor_nombre: null, botones: [], historia: null, reacciones: [], leido_en: null, editado: false, borrado: false, sin_contenido: false, estado: 'enviando' as const, error: null };
    const uno = (texto: string, archivo: { file: File; url: string } | null, i: number) => {
      const clave = crypto.randomUUID(), responde_a = i ? null : responde?.id ?? null;
      const tipo = archivo?.file.type.split('/')[0] as Adjunto['tipo'] | undefined;
      return mandar({ clave, texto, responde_a, archivo: archivo?.file }, { ...base, id: `local:${clave}`, clave, texto, responde_a, en: new Date(Date.now() + i).toISOString(), adjuntos: archivo && tipo ? [{ tipo, url: URL.createObjectURL(archivo.file), i: 0 }] : [] });
    };
    // Instagram manda la foto y el texto como dos mensajes: van en ese orden.
    if (file) void uno('', file, 0).then(() => (limpio ? uno(limpio, null, 1) : undefined)); else void uno(limpio, null, 0);
    setTexto('');
    setArchivo(null);
    setResponde(null);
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
    if (!/^(image\/(jpeg|png)|video\/(mp4|quicktime)|audio\/)/.test(f.type)) return setAviso('Instagram acepta fotos JPG o PNG, videos MP4 o MOV y audios M4A, AAC o WAV.');
    setAviso(null);
    setArchivo({ file: f, url: URL.createObjectURL(f) });
  };
  const ultimoVisto = [...mensajes].reverse().find((m) => m.de !== 'lead' && m.leido_en && m.estado === 'enviado');
  const muestraVisto = ultimoVisto && mensajes.at(-1)?.id === ultimoVisto.id ? ultimoVisto.id : null;

  return (
    <section className="dm-chat" aria-label={`Chat con ${nombreDe(chat)}`}>
      <header className="dm-chat__top">
        <button type="button" className="dm-ico dm-chat__volver" onClick={onVolver} aria-label="Volver a los chats"><ArrowLeft width={22} height={22} /></button>
        <button type="button" className="dm-chat__quien" onClick={onInfo} aria-expanded={info}>
          <Avatar chat={chat} size={38} />
          <span><strong>{nombreDe(chat)}</strong><small>{chat.usuario ? `@${chat.usuario}` : 'Instagram'}{chat.sigue === true ? ' · sigue la cuenta' : chat.sigue === false ? ' · no sigue la cuenta' : ''}</small></span>
        </button>
        {chat.link && <a className="dm-ico" href={chat.link} target="_blank" rel="noreferrer" aria-label="Abrir en Instagram" title="Abrir en Instagram"><External width={20} height={20} /></a>}
        <button type="button" className={`dm-ico${info ? ' is-on' : ''}`} onClick={onInfo} aria-label="Ficha del lead" title="Ficha del lead"><Info /></button>
      </header>

      <div className="dm-chat__caja" ref={caja} role="log" aria-live="polite" onScroll={(e) => { const el = e.currentTarget; abajo.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {error && <p className="dm-chat__nota">No se pudieron traer los mensajes. <button type="button" className="link" onClick={reload}>Probar de nuevo</button></p>}
        {!data && !error && <p className="dm-chat__nota">Cargando…</p>}
        {data && data.length >= limite && <button type="button" className="btn btn--sm dm-chat__mas" onClick={() => { altoAntes.current = caja.current?.scrollHeight ?? null; setLimite((n) => n + TANDA); }}>Ver mensajes anteriores</button>}
        {data && data.length < limite && (
          <div className="dm-chat__perfil"><Avatar chat={chat} size={84} /><strong>{nombreDe(chat)}</strong>
            <span>{[chat.usuario && `@${chat.usuario}`, chat.seguidores !== null && `${chat.seguidores.toLocaleString('es-AR')} seguidores`].filter(Boolean).join(' · ')}</span></div>
        )}
        {mensajes.map((m, i) => {
          const antes = mensajes[i - 1], sigue = mensajes[i + 1];
          const corte = !antes || Date.parse(m.en) - Date.parse(antes.en) > 3_600_000;
          const mio = m.de !== 'lead';
          const quien = (x: Mensaje) => `${x.de}:${x.de === 'setter' ? x.autor_nombre ?? '' : ''}`;
          const primero = corte || quien(antes) !== quien(m);
          const ultimo = !sigue || quien(sigue) !== quien(m) || Date.parse(sigue.en) - Date.parse(m.en) > 3_600_000;
          const cita = m.responde_a ? porId.get(m.responde_a) : null;
          const rotulo = m.de === 'manychat' ? 'Automático' : m.de === 'instagram' ? 'Desde Instagram' : m.de === 'setter' ? m.autor_nombre : null;
          return (
            <div key={m.clave ?? m.id}>
              {corte && <p className="dm-chat__hora">{momento(m.en)}</p>}
              <div className={`dm-m${mio ? ' dm-m--mio' : ''}${m.de === 'manychat' ? ' dm-m--auto' : ''}${primero ? ' es-primero' : ''}${ultimo ? ' es-ultimo' : ''}${m.estado === 'enviando' ? ' va' : ''}`}>
                {!mio && <span className="dm-m__av">{ultimo && <Avatar chat={chat} size={28} />}</span>}
                <div className="dm-m__col">
                  {primero && rotulo && <span className="dm-m__quien">{rotulo}</span>}
                  {m.historia && <span className="dm-m__cita">{m.historia.tipo === 'mencion' ? 'Te mencionó en su historia' : 'Respondió a tu historia'}{m.historia.url && <> · <a href={m.historia.url} target="_blank" rel="noreferrer">verla</a></>}</span>}
                  {m.responde_a && <span className="dm-m__cita">{cita ? `Respuesta a: ${cita.texto || 'un archivo'}` : 'Respuesta a un mensaje anterior'}</span>}
                  <div className="dm-m__fila">
                    <div className="dm-m__globos" onDoubleClick={() => !m.borrado && m.estado === 'enviado' && void reaccion(m, '❤️')}>
                      {m.borrado ? <p className="dm-m__globo es-vacio">Mensaje eliminado</p> : (
                        <>
                          {m.adjuntos.map((a) => <Archivo key={a.i} chat={chat.id} m={m} a={a} />)}
                          {m.texto && <p className="dm-m__globo"><Texto t={m.texto} /></p>}
                          {m.sin_contenido && !m.botones.length && <p className="dm-m__globo es-vacio">Instagram no comparte este mensaje. {chat.link && <a href={chat.link} target="_blank" rel="noreferrer">Verlo allá</a>}</p>}
                          {m.botones.length > 0 && <ul className="dm-m__botones">{m.botones.map((b) => <li key={b}>{b.replace(/ https?:\/\/\S+$/, '')}</li>)}</ul>}
                        </>
                      )}
                      {m.reacciones.length > 0 && <span className="dm-m__reac">{m.reacciones.map((r) => r.emoji).join('')}</span>}
                    </div>
                    {m.estado === 'enviado' && !m.borrado && <button type="button" className="dm-m__mas" aria-label="Opciones del mensaje" aria-haspopup="menu" onClick={(e) => setMenu({ m, en: e.currentTarget.getBoundingClientRect() })}><Puntos width={18} height={18} /></button>}
                  </div>
                  {m.estado === 'fallo' && <span className="dm-m__fallo">No salió. {m.error} <button type="button" onClick={() => reintentar(m)}>Reintentar</button></span>}
                  {m.editado && !m.borrado && <span className="dm-m__pie">Editado</span>}
                  {muestraVisto === m.id && <span className="dm-m__pie">Visto {hace(m.leido_en) === 'ahora' ? 'recién' : `hace ${hace(m.leido_en)}`}</span>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <footer className="dm-pie">
        {aviso && <p className="dm-pie__aviso es-mal" role="alert">{aviso} <button type="button" onClick={() => setAviso(null)}>Cerrar</button></p>}
        {config?.estado === 'pausada' ? <p className="dm-pie__aviso">Dm Instagram está en pausa.</p>
          : v.estado === 'cerrada' ? <p className="dm-pie__aviso">{chat.ultimo_lead_en ? 'Pasaron más de 7 días desde lo último que escribió: Instagram solo deja contestar desde su app.' : 'Todavía no escribió: Instagram deja contestar desde acá recién cuando te escribe.'} {chat.link && <a href={chat.link} target="_blank" rel="noreferrer">Abrir en Instagram</a>}</p>
          : chat.otra_app ? <p className="dm-pie__aviso es-ojo">ManyChat está a cargo de este chat: Instagram puede no dejar contestar desde acá.</p>
          : v.estado === 'humana' ? <p className="dm-pie__aviso">Pasaron más de 24 horas. Podés contestar hasta el {momento(new Date(v.vence!).toISOString())}.</p>
          : v.vence! - Date.now() < 6 * 3_600_000 && chat.ultimo_de === 'lead' ? <p className="dm-pie__aviso es-ojo">Quedan {Math.max(1, Math.round((v.vence! - Date.now()) / 3_600_000))} h para contestar dentro de las 24 horas.</p> : null}
        {responde && <div className="dm-pie__cita"><span>Respondiendo a: {responde.texto || 'un archivo'}</span><button type="button" className="dm-ico" onClick={() => setResponde(null)} aria-label="No responder a ese mensaje">✕</button></div>}
        {archivo && <div className="dm-pie__cita">{archivo.file.type.startsWith('image') ? <img src={archivo.url} alt="Foto elegida" /> : <span>{archivo.file.name}</span>}<button type="button" className="dm-ico" onClick={() => setArchivo(null)} aria-label="Sacar el archivo">✕</button></div>}
        {!cerrado && (
          <div className="dm-comp">
            <label className="dm-ico" title="Mandar una foto, un video o un audio"><Foto /><input type="file" accept="image/jpeg,image/png,video/mp4,video/quicktime,audio/mp4,audio/x-m4a,audio/aac,audio/wav" aria-label="Elegir una foto, un video o un audio" onChange={(e) => { elegir(e.target.files?.[0]); e.target.value = ''; }} /></label>
            <textarea ref={campo} rows={1} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={tecla} placeholder="Escribí un mensaje…" aria-label="Escribí un mensaje" />
            {texto.length > 900 && <span className={`dm-comp__cuenta${texto.trim().length > 1000 ? ' es-mal' : ''}`}>{1000 - texto.trim().length}</span>}
            {texto.trim() || archivo ? <button type="button" className="dm-comp__enviar" onClick={() => escribir(texto, archivo)} disabled={texto.trim().length > 1000}>Enviar</button> : (
              <>
                {script && <button type="button" className="dm-ico" onClick={() => setVerScript(true)} aria-label="Usar el script" title="Usar el script"><Guion /></button>}
                <button type="button" className="dm-ico" onClick={() => escribir('❤️')} aria-label="Mandar un corazón" title="Mandar un corazón"><Corazon /></button>
              </>
            )}
          </div>
        )}
      </footer>

      {menu && (
        <MenuFlotante en={menu.en} onClose={() => setMenu(null)}>
          <div className="dm-menu__emojis">{EMOJIS.map((e) => <button key={e} type="button" onClick={() => void reaccion(menu.m, e)} aria-label={`Reaccionar con ${e}`} className={menu.m.reacciones.some((r) => r.de === 'equipo' && r.emoji === e) ? 'is-on' : ''}>{e}</button>)}</div>
          {!cerrado && <button type="button" role="menuitem" onClick={() => { setResponde(menu.m); setMenu(null); campo.current?.focus(); }}><Responder width={18} height={18} /> Responder</button>}
          {menu.m.texto && <button type="button" role="menuitem" onClick={() => { void navigator.clipboard?.writeText(menu.m.texto); setMenu(null); }}>Copiar el texto</button>}
          {admin && menu.m.texto && (menu.m.de === 'instagram' || menu.m.de === 'manychat') && (
            <button type="button" role="menuitem" onClick={async () => {
              const { m } = menu;
              setMenu(null);
              try { await marcarAutomatico(m.id, m.de === 'instagram'); reload(); } catch (e) { setAviso((e as Error).message); }
            }}>{menu.m.de === 'instagram' ? 'Es un mensaje automático' : 'Lo escribió una persona'}</button>
          )}
        </MenuFlotante>
      )}
      {verScript && <ElegirPaso chat={chat} onClose={() => setVerScript(false)} onElegir={(t) => { setTexto(t); setVerScript(false); window.setTimeout(() => campo.current?.focus(), 200); }} />}
    </section>
  );
}

/** El script a mano: tocar un paso lo deja escrito para retocarlo antes de mandar. */
function ElegirPaso({ chat, onClose, onElegir }: { chat: TChat; onClose: () => void; onElegir: (t: string) => void }) {
  const { data, error } = useAsync(fetchScripts, []);
  const s = data ? vigente(data) : null;
  const nombre = (chat.nombre.split(' ')[0] || '').trim();
  return (
    <Modal title={s ? s.nombre : 'Script'} onClose={onClose}>
      {error && <p className="state--error">{error}</p>}
      {data && !s && <p className="muted">Todavía no hay un script cargado. Se carga en la pestaña Script.</p>}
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
