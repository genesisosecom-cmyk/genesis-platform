import { useCallback, useEffect, useState } from 'react';
import VerTutorial from '../ayuda/VerTutorial';
import { TUTORIALES } from '../ayuda/tutoriales';
import { useConexiones } from './Conexiones';
import { desktopFabrica, desktopMeta, type FabricaOk, type FabricaStatus } from './desktop';

// La pestaña Fábrica de Creativos y del Lanzador: lo que la Fábrica Genesis del alumno espera de él.
// Acá están los OK del alumno (aprobar, gastar, subir a Meta en pausa). La IA los propone en el chat,
// pero no los puede tocar: solo estos botones, y para lo que gasta o sube la app pide confirmar.

type Pieza = { codigo?: string; estado?: string; falta?: string };
type Conjunto = {
  id: string; nombre?: string; estado?: string; angulo?: string; persona?: string; oferta?: string;
  anuncios?: Array<{ codigo?: string; nivel?: string; formato?: string; idea?: string }>;
  piezas?: Pieza[];
  meta?: { estado?: string; error?: string | null; anunciosSubidos?: number; aMano?: string[]; nombre?: string; presupuesto?: number; moneda?: string } | null;
};
type Creativo = {
  tipo: 'video' | 'estatico' | 'ugc'; video?: string; id?: string; codigo?: string | null; titulo?: string; etapa?: string;
  queFalta?: string | null; mp4?: string | null; archivo?: string | null; presupuesto?: { usd?: number };
  variantes?: Array<{ variante: number; archivo: string }>; jurado?: { aprobado: boolean; arreglos?: string[] };
  pideExtra?: number; avisoExceso?: string;
};
type Guion = { id: string; titulo?: string; formato?: string; nivel?: string; texto?: string; codigo?: string };

const lista = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const usd = (n?: number) => (typeof n === 'number' ? `USD ${n.toFixed(2)}` : '');

export default function FabricaView({ modo }: { modo: 'creativos' | 'lanzador' }) {
  const fab = desktopFabrica();
  const conexiones = useConexiones();
  const [st, setSt] = useState<FabricaStatus | null>(null);
  const [marca, setMarca] = useState<string>('');
  const [conjuntos, setConjuntos] = useState<Conjunto[]>([]);
  const [creativos, setCreativos] = useState<Creativo[]>([]);
  const [guiones, setGuiones] = useState<Guion[]>([]);
  const [aprobados, setAprobados] = useState<Guion[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [cambio, setCambio] = useState<Record<string, string>>({});

  const cargar = useCallback(async () => {
    if (!fab) return;
    try {
      const s = await fab.status();
      setSt(s);
      const m = marca && s.marcas.includes(marca) ? marca : s.marcas[0] ?? '';
      if (m !== marca) setMarca(m);
      if (!s.instalada || !m) return;
      const [cs, cr, gs, ga] = await Promise.all([
        fab.ver('ver_conjuntos', { marca: m }),
        modo === 'creativos' ? fab.ver('ver_creativos', { marca: m, estado: 'para_aprobar' }) : Promise.resolve([]),
        modo === 'creativos' ? fab.ver('ver_guiones', { marca: m, estado: 'propuesto' }) : Promise.resolve([]),
        modo === 'creativos' ? fab.ver('ver_guiones', { marca: m, estado: 'aprobado' }) : Promise.resolve([]),
      ]);
      setConjuntos(lista<Conjunto>(cs));
      setCreativos(lista<Creativo>(cr));
      setGuiones(lista<Guion>(gs));
      setAprobados(lista<Guion>(ga));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'No se pudo leer la Fábrica.');
    }
  }, [fab, marca, modo]);

  useEffect(() => {
    void cargar();
    const t = setInterval(() => void cargar(), 20_000);
    return () => clearInterval(t);
  }, [cargar]);

  if (!fab) return <p className="muted">La Fábrica se maneja desde la app de escritorio de Genesis. Abrí el campus desde la app (la versión con la Fábrica).</p>;
  if (!st) return <p className="muted">Mirando la Fábrica…</p>;
  if (!st.instalada) return <p className="muted">No encontré la Fábrica en esta compu. Instalala desde Configuración → Fábrica Genesis de creativos.</p>;

  const hacer = async (clave: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(clave);
    setMsg('');
    try {
      const r = (await fn()) as { cancelado?: boolean } | undefined;
      setMsg(r && typeof r === 'object' && r.cancelado ? 'Cancelado: no se hizo nada.' : ok);
      await cargar();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'No se pudo.');
    } finally {
      setBusy(null);
    }
  };
  // Lo que gasta o sube lo confirma el alumno en una ventana de la app, con lo que dice la Fábrica.
  const ok = (nombre: FabricaOk, args: Record<string, unknown>, okMsg: string) =>
    hacer(`${nombre}:${JSON.stringify(args)}`, () => fab.aprobar(nombre, args), okMsg);
  const ver = (archivo?: string | null) => archivo && hacer(`abrir:${archivo}`, () => fab.abrir(archivo), '');
  const ocupado = busy !== null;

  // Subir a Meta en pausa con el conector oficial de la Claude del alumno (app 0.4 o más nueva). La app
  // muestra el plan de la Fábrica en su ventana y el alumno confirma; si no está el conector, sube la
  // Fábrica con el token, como antes.
  const metaApp = desktopMeta();
  const porConector = Boolean(metaApp?.subir) && conexiones.estado?.meta.estado === 'conectado';
  const evMeta = conexiones.evento && 'origen' in conexiones.evento && conexiones.evento.origen === 'meta' ? conexiones.evento : null;
  const subirPorConector = (conjunto: string, parcial: boolean) =>
    hacer(`subir:${conjunto}`, async () => {
      try {
        return await metaApp!.subir!(conjunto, parcial);
      } catch (e) {
        // La Fábrica todavía no tiene la cuenta leída con el conector: se revisa Meta y se vuelve a intentar.
        if (!(e instanceof Error) || !/Revisar Meta/.test(e.message)) throw e;
        await metaApp!.revisar!(marca);
        return metaApp!.subir!(conjunto, parcial);
      }
    }, 'Listo: quedó en Meta en pausa (o en borrador). Revisalo en el administrador de anuncios: prenderlo o publicarlo lo hacés vos cuando quieras lanzar, y ahí empieza a gastar.');
  const revisarMeta = () => hacer('revisar-meta', () => metaApp!.revisar!(marca), 'Listo: la Fábrica ya tiene tu cuenta, tus páginas y tu píxel de Meta.');

  return (
    <div className="tbf">
      <VerTutorial t={TUTORIALES.lanzador} texto="Cómo aprobar y subir tus anuncios" />
      <div className="tbf__bar">
        <span className={`tbf__dot${st.prendida ? ' is-on' : ''}`} aria-hidden="true" />
        <span>{st.prendida ? 'Fábrica prendida' : 'Fábrica apagada'}{st.version ? <small className="muted"> · {st.version}</small> : null}</span>
        {st.marcas.length > 1 && (
          <select value={marca} onChange={(e) => setMarca(e.target.value)} aria-label="Marca">
            {st.marcas.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        )}
        {st.prendida
          ? (st.prendidaPorLaApp && <button type="button" className="btn btn--ghost btn--sm" disabled={ocupado} onClick={() => hacer('apagar', () => fab.apagar(), 'Fábrica apagada.')}>Apagar</button>)
          : <button type="button" className="btn btn--primary btn--sm" disabled={ocupado} onClick={() => hacer('prender', () => fab.prender(), 'Fábrica prendida.')}>Prender</button>}
      </div>
      {st.faltan.length > 0 && <p className="tbt__pending">Le falta: {st.faltan.join('; ')}.</p>}
      {!st.prendida && <p className="muted">Mientras está apagada se puede mirar, pero no produce ni aprueba nada. Producir necesita la app abierta.</p>}
      {msg && <p className="tbt__msg" role="status">{msg}</p>}
      {!marca && <p className="muted">Todavía no hay marca en la Fábrica. Pedile al agente de Creativos que la cargue con lo que armaste en el Test Builder.</p>}

      {modo === 'creativos' && guiones.length > 0 && (
        <section className="tbf__sec">
          <h3>Guiones para aprobar</h3>
          {guiones.map((g) => (
            <article key={g.id} className="tbf__card">
              <header><strong>{g.codigo || g.id}</strong> <span className="muted">{[g.formato, g.nivel].filter(Boolean).join(' · ')}</span></header>
              {g.titulo && <p>{g.titulo}</p>}
              {g.texto && <details><summary>Leer el guion</summary><p className="tbf__texto">{g.texto}</p></details>}
              <div className="tbf__acts">
                <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida} onClick={() => ok('aprobar_guion', { id: g.id }, 'Guion aprobado.')}>Aprobar</button>
                <button type="button" className="btn btn--ghost btn--sm" disabled={ocupado || !st.prendida} onClick={() => ok('descartar_guion', { id: g.id, motivo: cambio[g.id] || 'Lo descartó el alumno' }, 'Guion descartado.')}>Descartar</button>
              </div>
            </article>
          ))}
        </section>
      )}

      {modo === 'creativos' && aprobados.length > 0 && (
        <section className="tbf__sec">
          <h3>Guiones aprobados sin producir</h3>
          <p className="muted">{aprobados.map((g) => g.codigo || g.titulo || g.id).join(' · ')}</p>
          <div className="tbf__acts">
            <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida || !marca}
              onClick={() => ok('producir', { marca, ids: aprobados.map((g) => g.id) }, 'Producción arrancada: cada video te va a pedir su presupuesto.')}>
              Producir {aprobados.length}
            </button>
          </div>
        </section>
      )}

      {modo === 'creativos' && creativos.length > 0 && (
        <section className="tbf__sec">
          <h3>Esperan tu OK</h3>
          {creativos.map((c) => {
            const key = c.video || c.id || '';
            return (
              <article key={key} className="tbf__card">
                <header><strong>{c.codigo || key}</strong> <span className="muted">{c.tipo === 'estatico' ? 'Estático' : 'Video'}{c.titulo ? ` · ${c.titulo}` : ''}</span></header>
                {c.avisoExceso ? <p className="muted">Frenó por el tope: {c.avisoExceso}.</p> : c.queFalta && <p className="muted">{c.queFalta.replace(/\s*\([a-z_]+\)/g, '')}</p>}
                {c.jurado && !c.jurado.aprobado && (c.jurado.arreglos?.length ?? 0) > 0 && <p className="muted">El jurado pidió: {c.jurado.arreglos!.join('; ')}</p>}
                <div className="tbf__acts">
                  {typeof c.pideExtra === 'number' && c.video && (
                    <>
                      <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida}
                        onClick={() => ok('ampliar_presupuesto', { video: c.video, monto: c.pideExtra }, 'Presupuesto ampliado: el video sigue.')}>
                        Aprobar {usd(c.pideExtra)} más
                      </button>
                      <button type="button" className="btn btn--ghost btn--sm" disabled={ocupado || !st.prendida} onClick={() => ok('no_ampliar', { video: c.video }, 'Queda frenado: no se gasta más en ese video.')}>Dejarlo así</button>
                    </>
                  )}
                  {c.etapa === 'esperaPresupuesto' && c.video && (
                    <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida}
                      onClick={() => ok('aprobar_presupuesto', { video: c.video }, 'Presupuesto aprobado: se generan las imágenes y los clips.')}>
                      Aprobar presupuesto{usd(c.presupuesto?.usd) ? ` (${usd(c.presupuesto?.usd)})` : ''}
                    </button>
                  )}
                  {c.etapa === 'esperaImagenes' && c.video?.includes('/') && (
                    <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida}
                      onClick={() => { const [pedido, guion] = c.video!.split('/'); void ok('aprobar_imagenes', { pedido, guion }, 'Imágenes aprobadas: se animan los clips.'); }}>
                      Aprobar imágenes
                    </button>
                  )}
                  {(c.etapa === 'paraAprobar' || (c.tipo === 'ugc' && c.etapa === 'revisar')) && c.video && (
                    <>
                      {c.mp4 && <button type="button" className="btn btn--ghost btn--sm" disabled={ocupado} onClick={() => ver(c.mp4)}>Ver video</button>}
                      <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida} onClick={() => ok('aprobar_video', { video: c.video }, 'Video aprobado.')}>Aprobar video</button>
                    </>
                  )}
                  {c.tipo === 'estatico' && c.id && c.variantes?.map((v) => (
                    <span key={v.variante} className="tbf__var">
                      <button type="button" className="btn btn--ghost btn--sm" disabled={ocupado} onClick={() => ver(v.archivo)}>Ver {v.variante + 1}</button>
                      <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida} onClick={() => ok('elegir_estatico', { id: c.id, variante: v.variante }, 'Estático elegido.')}>Elegir {v.variante + 1}</button>
                    </span>
                  ))}
                </div>
                {(c.etapa === 'paraAprobar' || (c.tipo === 'ugc' && c.etapa === 'revisar')) && c.video && (
                  <div className="tbf__cambio">
                    <input className="field" placeholder='Qué cambiar, con el segundo (ej. "en el 0:07 el texto tapa la cara")' value={cambio[key] ?? ''} onChange={(e) => setCambio((x) => ({ ...x, [key]: e.target.value }))} />
                    <button type="button" className="btn btn--ghost btn--sm" disabled={ocupado || !st.prendida || !(cambio[key] ?? '').trim()} onClick={() => ok('pedir_cambio', { video: c.video, texto: cambio[key] }, 'Cambio pedido.')}>Pedir cambio</button>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

      <section className="tbf__sec">
        <h3>Conjuntos</h3>
        {conjuntos.length === 0 && <p className="muted">Todavía no hay conjuntos. {modo === 'creativos' ? 'Pedile al agente que le pase el concepto del Estratega a la Fábrica.' : 'Los arma Creativos.'}</p>}
        {conjuntos.map((c) => {
          const piezas = c.piezas ?? [];
          const listas = piezas.filter((p) => p.estado === 'listo' || p.estado === 'aprobado').length;
          const subidos = c.meta?.anunciosSubidos ?? 0;
          const subiendo = c.meta?.estado === 'subiendo';
          const faltaSubir = listas > subidos;
          return (
            <article key={c.id} className="tbf__card">
              <header><strong>{c.meta?.nombre || c.nombre || c.id}</strong> <span className="muted">{c.estado}</span></header>
              {c.oferta && <p className="muted">Oferta: {c.oferta}</p>}
              {piezas.length > 0 && (
                <ul className="tbf__piezas">
                  {piezas.map((p) => <li key={p.codigo} className={p.estado === 'listo' || p.estado === 'aprobado' ? 'is-ok' : ''}>{p.codigo}: {p.falta || p.estado}</li>)}
                </ul>
              )}
              {c.meta && (
                <p className={c.meta.error ? 'tbt__pending' : 'muted'}>
                  Meta: {c.meta.error || `${c.meta.estado ?? 'subiendo'} · ${subidos} anuncios en pausa${typeof c.meta.presupuesto === 'number' ? ` · ${c.meta.presupuesto} ${c.meta.moneda ?? ''} por día al prenderlo` : ''}`}
                  {(c.meta.aMano?.length ?? 0) > 0 ? `. A mano: ${c.meta.aMano!.join('; ')}` : ''}
                </p>
              )}
              <div className="tbf__acts">
                {modo === 'creativos' && c.estado === 'propuesta' && (
                  <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida} onClick={() => ok('aprobar_conjunto', { id: c.id }, 'Conjunto aprobado: arrancan los guiones y los estáticos.')}>Aprobar conjunto</button>
                )}
                {c.estado !== 'propuesta' && !subiendo && faltaSubir && (
                  <button type="button" className="btn btn--primary btn--sm" disabled={ocupado || !st.prendida}
                    onClick={() => porConector
                      ? subirPorConector(c.id, listas < piezas.length)
                      : ok('subir_a_meta', { conjunto: c.id, parcial: listas < piezas.length }, 'Subiendo a Meta en pausa: en un rato aparece acá cómo quedó. Después lo revisás en el administrador de anuncios y lo prendés vos.')}>
                    {subidos ? `Subir lo que falta (${listas - subidos})` : `Subir a Meta en pausa${listas < piezas.length ? ` (${listas} de ${piezas.length})` : ''}`}
                  </button>
                )}
                {busy === `subir:${c.id}` && evMeta && (
                  <span className="muted">
                    {evMeta.tipo === 'anuncio' ? `${evMeta.hechos} de ${evMeta.total} anuncios en Meta` : evMeta.tipo === 'archivo' ? `Subiendo ${evMeta.nombre}` : 'Claude está armando la subida'}
                    {' '}
                    <button type="button" className="link-btn" onClick={() => metaApp?.frenar?.(evMeta.id)}>Frenar</button>
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </section>
      {modo === 'lanzador' && porConector && (
        <p className="muted">
          Meta se sube con el conector de tu Claude.{' '}
          <button type="button" className="link-btn" disabled={ocupado || !st.prendida} onClick={() => void revisarMeta()}>Revisar mi cuenta de Meta</button>
        </p>
      )}
    </div>
  );
}
