import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { Kpi, Modal, Pill, State } from '../ui';
import { Selector } from '../campos/Selector';
import { diaAR, fechaCorta, lunesDe, sumarDias, type Ejemplo, type Resumen, type Script, type VersionMedida } from '../dm/api';
import { Lectura, Temperatura } from '../dm/Lectura';
import { Avatar } from '../dm/partes';
import { pct, usePeriodo } from '../dm/Periodo';
import { fetchAnalizados, fetchConfig, fetchResumen, fetchScriptMetricas, fetchScripts, llamar, nombreDe, telefonoLindo, type AnalisisConChat } from './api';
import '../dm/dm.css';
import './whatsapp.css';

const TANDA = 12;

/** La lectura de la IA de los chats de WhatsApp: la misma pantalla que Dm Instagram. */
export default function AnalisisWa() {
  const { rango, control } = usePeriodo();
  const { data, loading, error, reload } = useAsync(() => Promise.all([fetchAnalizados(rango), fetchScriptMetricas(rango), fetchScripts()]), [rango.desde, rango.hasta]);
  const { data: config } = useAsync(fetchConfig, []);
  useLiveReload(['wa_analisis'], reload, { delayMs: 2000 });
  const [abierto, setAbierto] = useState<AnalisisConChat | null>(null);
  const [orden, setOrden] = useState<'peores' | 'nuevos' | 'calientes'>('peores');
  const [filas = [], m, scripts = []] = data ?? [];
  const con = filas.filter((f) => f.puntaje !== null);
  const T = { caliente: 0, tibio: 1, frio: 2 };
  const vistas = [...filas].sort((a, b) => (orden === 'nuevos' ? Date.parse(b.chat.empezo_en ?? '') - Date.parse(a.chat.empezo_en ?? '') : orden === 'calientes' ? T[a.temperatura ?? 'frio'] - T[b.temperatura ?? 'frio'] : (a.puntaje ?? 101) - (b.puntaje ?? 101)));
  const peor = [...(m?.versiones[0]?.pasos ?? [])].sort((a, b) => b.cayeron - a.cayeron)[0];
  const [cuantos, setCuantos] = useState(TANDA);
  return (
    <>
      <Semana scripts={scripts} />
      <div className="panel__head dm-titulo"><h2 className="section-title">Chat por chat</h2></div>
      {control}
      <State loading={loading} error={error} empty={data && !filas.length} emptyState={{ title: 'Todavía no hay chats analizados', text: config && !config.analisis_auto ? 'Prendé el análisis en Ajustes, o analizá un chat desde su ficha.' : 'Se analizan solos cuando llevan 12 horas quietos.' }}>
        {m && (
          <>
            {!scripts.length && <Link to="/admin/organico/whatsapp/script" className="dm-ahora es-ojo"><strong>No hay un script cargado</strong><span>Los chats se leen igual, pero no se puede medir si el setter lo sigue. Cargalo acá.</span></Link>}
            <div className="kpis kpis--4">
              <Kpi label="Chats analizados" value={m.analizados} hint={m.sin_script ? `${m.sin_script} sin script para su fecha` : undefined} />
              <Kpi label="Siguió el script" value={con.length ? `${Math.round(con.reduce((a, f) => a + f.puntaje!, 0) / con.length)}` : '—'} hint="promedio, de 100" />
              <Kpi label="Leads calientes" value={m.temperaturas.caliente ?? 0} hint={`${m.temperaturas.tibio ?? 0} tibios, ${m.temperaturas.frio ?? 0} fríos`} />
              <Kpi label="Donde más se caen" value={peor?.cayeron ? peor.titulo : '—'} hint={peor?.cayeron ? `${peor.cayeron} ${peor.cayeron === 1 ? 'dejó' : 'dejaron'} de contestar ahí` : 'Sin caídas claras'} />
            </div>
            {m.versiones.length > 0 && <Versiones versiones={m.versiones} />}
            <section className="glass panel">
              <div className="panel__head"><h2 className="panel__title">Chats</h2>
                <Selector aria-label="Orden" value={orden} onChange={(e) => setOrden(e.target.value as typeof orden)}><option value="peores">Los que menos siguieron el script</option><option value="calientes">Los más calientes</option><option value="nuevos">Los más nuevos</option></Selector></div>
              <ul className="dm-analizados">
                {vistas.slice(0, cuantos).map((a) => (
                  <li key={a.conversacion_id}><button type="button" onClick={() => setAbierto(a)}>
                    <Avatar chat={{ nombre: nombreDe(a.chat), usuario: null, foto: a.chat.foto }} size={40} />
                    <span><strong>{nombreDe(a.chat)}</strong><small>{a.resultado?.mejorar[0]?.que ?? a.resultado?.resumen}</small></span>
                    {a.temperatura && <Temperatura t={a.temperatura} />}
                    <b>{a.puntaje ?? '—'}</b>
                  </button></li>
                ))}
              </ul>
              {vistas.length > cuantos && <button type="button" className="btn btn--sm dm-lista__mas" onClick={() => setCuantos((x) => x + TANDA * 2)}>Ver más chats</button>}
            </section>
          </>
        )}
      </State>
      {abierto && (
        <Modal title={nombreDe(abierto.chat)} onClose={() => setAbierto(null)}>
          {abierto.chat.contacto && abierto.chat.telefono && <p className="muted">{telefonoLindo(abierto.chat.telefono)}</p>}
          <Lectura a={abierto} script={scripts.find((s) => s.id === abierto.script_id) ?? null} />
          <div className="aform__actions"><Link className="btn btn--primary" to={`/admin/organico/whatsapp?chat=${encodeURIComponent(abierto.conversacion_id)}`}>Abrir el chat</Link></div>
        </Modal>
      )}
    </>
  );
}

/** Cada versión del script, paso por paso: cuántos lo hicieron bien y dónde se fue la gente. */
function Versiones({ versiones }: { versiones: VersionMedida[] }) {
  const [cual, setCual] = useState(versiones[0].id);
  const v = versiones.find((x) => x.id === cual) ?? versiones[0];
  return (
    <section className="glass panel">
      <div className="panel__head"><h2 className="panel__title">El script, paso por paso</h2></div>
      {versiones.length > 1 && (
        <div className="table-wrap dm-tabla"><table className="table">
          <thead><tr><th>Versión</th><th>Chats</th><th>Lo siguió</th><th>Link enviado</th><th>Agendaron</th></tr></thead>
          <tbody>{versiones.map((x) => (
            <tr key={x.id} className={`table__row${x.id === v.id ? ' is-on' : ''}`} onClick={() => setCual(x.id)}>
              <td><button type="button" className="link dm-vers" aria-pressed={x.id === v.id}>{x.nombre}</button><div className="cell-sub">desde el {fechaCorta(x.vigente_desde)}</div></td><td>{x.chats}</td><td>{x.puntaje ?? '—'}</td><td>{pct(x.links, x.chats)}</td><td>{pct(x.agendados, x.chats)}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      {v.chats < 20 && <p className="muted dm-nota">{v.nombre} tiene {v.chats} chats: con tan pocos, los porcentajes cambian mucho de un día al otro.</p>}
      <ol className="dm-pasosm">
        {v.pasos.map((p) => (
          <li key={p.id}>
            <span className="dm-pasosm__t"><strong>{p.titulo}</strong><small>{p.llegaron ? `${pct(p.hechos, p.llegaron)} bien hecho` : 'Nadie llegó'}{p.cayeron > 0 && <> · <em>{p.cayeron} {p.cayeron === 1 ? 'dejó' : 'dejaron'} de contestar acá</em></>}</small></span>
            <span className="dm-pasosm__b" role="img" aria-label={`${p.hechos} hechos, ${p.a_medias} a medias, ${p.salteados} salteados, de ${p.llegaron}`}>
              {p.llegaron > 0 && <><i className="es-hecho" style={{ flexGrow: p.hechos }} /><i className="es-medias" style={{ flexGrow: p.a_medias }} /><i className="es-salteado" style={{ flexGrow: p.salteados }} /></>}
            </span>
          </li>
        ))}
      </ol>
      <p className="dm-ley"><span><i className="es-hecho" />Hecho</span><span><i className="es-medias" />A medias</span><span><i className="es-salteado" />Salteado</span></p>
    </section>
  );
}

function Semana({ scripts }: { scripts: Script[] }) {
  const actual = lunesDe(diaAR());
  const [semana, setSemana] = useState(sumarDias(actual, -7));
  const { data: r, loading, error, reload } = useAsync(() => fetchResumen(semana), [semana]);
  const [pidiendo, setPidiendo] = useState(false);
  const [falla, setFalla] = useState<string | null>(null);
  const armar = async () => {
    setPidiendo(true);
    setFalla(null);
    try { await llamar('semana', { semana }); } catch (e) { setFalla((e as Error).message); }
    setPidiendo(false);
    reload();
  };
  const x = r?.estado === 'listo' ? r.resultado : null;
  return (
    <section className="glass panel dm-semana">
      <div className="panel__head"><h2 className="panel__title">La semana</h2>
        <Selector aria-label="Semana" value={semana} onChange={(e) => setSemana(e.target.value)}>
          {Array.from({ length: 8 }, (_, i) => sumarDias(actual, -7 * i)).map((s, i) => <option key={s} value={s}>{i === 0 ? 'Esta semana' : i === 1 ? 'La semana pasada' : `${fechaCorta(`${s}T12:00:00Z`)} al ${fechaCorta(`${sumarDias(s, 6)}T12:00:00Z`)}`}</option>)}
        </Selector></div>
      {(error || falla || r?.error) && <p className="state--error">{falla ?? error ?? r?.error}</p>}
      {loading ? <p className="muted">Cargando…</p> : x ? <Contenido r={x} scripts={scripts} /> : (
        <p className="muted">{r?.estado === 'listo' ? 'No hubo chats analizados esa semana.' : 'Todavía no se armó el resumen de esta semana.'}</p>
      )}
      <div className="dm-leido__pie"><button type="button" className="btn btn--sm" disabled={pidiendo || r?.estado === 'armando'} onClick={() => void armar()}>{pidiendo || r?.estado === 'armando' ? 'Armando…' : x ? 'Armar de nuevo' : 'Armar el resumen'}</button>{x && <span className="muted">{r!.chats} chats leídos</span>}</div>
    </section>
  );
}

const Ejemplos = ({ e }: { e: Ejemplo[] }) => (e.length ? <ul className="dm-ejemplos">{e.map((x, i) => <li key={i}><q className="dm-cita">{x.cita}</q><Link to={`/admin/organico/whatsapp?chat=${encodeURIComponent(x.chat)}`}>Ver el chat</Link></li>)}</ul> : null);
function Contenido({ r, scripts }: { r: NonNullable<Resumen['resultado']>; scripts: Script[] }) {
  const titulo = (id: string) => scripts.flatMap((s) => s.pasos).find((p) => p.id === id)?.titulo ?? id;
  return (
    <div className="dm-semana__cuerpo">
      <p className="dm-semana__frase">{r.resumen}</p>
      {r.leads && <p><strong>Los leads.</strong> {r.leads}</p>}
      {r.puntos_debiles.length > 0 && <div><h3>Puntos débiles</h3><ol className="dm-debiles">{r.puntos_debiles.map((p, i) => <li key={i}><strong>{p.titulo}</strong><p>{p.detalle}</p><Ejemplos e={p.ejemplos} /><p className="dm-proximo"><strong>Qué hacer</strong>{p.que_hacer}</p></li>)}</ol></div>}
      {r.lo_que_funciona.length > 0 && <div><h3>Lo que funciona</h3><ul className="dm-debiles">{r.lo_que_funciona.map((p, i) => <li key={i}><strong>{p.titulo}</strong><p>{p.detalle}</p><Ejemplos e={p.ejemplos} /></li>)}</ul></div>}
      {r.cambios_script.length > 0 && <div><h3>Cambios para el script <Pill tone="muted">Sugeridos</Pill></h3><ul className="dm-debiles">{r.cambios_script.map((c, i) => <li key={i}><strong>{titulo(c.paso)}</strong><p>{c.problema}</p><span className="dm-mejor"><small>Podría decir</small>{c.propuesta}</span></li>)}</ul></div>}
      {r.ideas_contenido.length > 0 && <div><h3>Ideas para contenido</h3><ul className="dm-debiles">{r.ideas_contenido.map((c, i) => <li key={i}><strong>{c.idea}</strong><p>{c.por_que}</p></li>)}</ul></div>}
    </div>
  );
}
