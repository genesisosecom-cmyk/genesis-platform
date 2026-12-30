import { Pill } from '../ui';
import type { Analisis, Script } from './api';

const TEMP = { caliente: ['ok', 'Caliente'], tibio: ['warn', 'Tibio'], frio: ['muted', 'Frío'] } as const;
const ESTADO = { hecho: ['ok', 'Hecho'], a_medias: ['warn', 'A medias'], salteado: ['bad', 'Salteado'], no_llego: ['muted', 'No llegó'] } as const;
export const Temperatura = ({ t }: { t: keyof typeof TEMP }) => <Pill tone={TEMP[t][0]}>{TEMP[t][1]}</Pill>;
const Cita = ({ t }: { t: string }) => (t ? <q className="dm-cita">{t}</q> : null);

/** Lo que la IA leyó en un chat. Todo lo que va entre comillas son palabras del chat, ya comprobadas. */
export function Lectura({ a, script, corta = false }: { a: Analisis; script: Script | null; corta?: boolean }) {
  const r = a.resultado;
  if (!r) return null;
  const titulo = (id: string) => script?.pasos.find((p) => p.id === id)?.titulo ?? id;
  return (
    <div className={`dm-lectura${corta ? ' es-corta' : ''}`}>
      <div className="dm-lectura__nota">
        {a.puntaje !== null ? <span className="dm-puntaje"><strong>{a.puntaje}</strong><small>de 100 en el script</small></span> : <span className="muted">Sin script para esa fecha: no se evaluó si lo siguió.</span>}
        <Temperatura t={r.temperatura} />
      </div>
      <p>{r.resumen}</p>
      {r.proximo_paso && <p className="dm-proximo"><strong>Próximo paso</strong>{r.proximo_paso}</p>}
      {r.pasos.length > 0 && (
        <div><h4>Paso por paso{script && <small>{script.nombre}</small>}</h4>
          <ol className="dm-pasos">{r.pasos.map((p) => <li key={p.id} className={`es-${p.estado}`}><span><strong>{titulo(p.id)}</strong>{!corta && p.nota && <small>{p.nota}</small>}{!corta && <Cita t={p.cita} />}</span><Pill tone={ESTADO[p.estado][0]}>{ESTADO[p.estado][1]}</Pill></li>)}</ol></div>
      )}
      {r.cayo_en && <p className="dm-cayo">Dejó de contestar después de <strong>{titulo(r.cayo_en)}</strong>. {r.por_que_se_cayo}</p>}
      {r.mejorar.length > 0 && <div><h4>Puntos débiles</h4><ul className="dm-puntos">{r.mejorar.slice(0, corta ? 2 : 4).map((m, i) => <li key={i}><strong>{m.que}</strong><Cita t={m.cita} />{m.como_decirlo && <span className="dm-mejor"><small>Podría haber sido</small>{m.como_decirlo}</span>}</li>)}</ul></div>}
      {r.bien.length > 0 && !corta && <div><h4>Lo que hizo bien</h4><ul className="dm-puntos">{r.bien.map((m, i) => <li key={i}><strong>{m.que}</strong><Cita t={m.cita} /></li>)}</ul></div>}
      {r.objeciones.length > 0 && !corta && <div><h4>Objeciones</h4><ul className="dm-puntos">{r.objeciones.map((o, i) => <li key={i}><strong>{o.objecion}</strong> <Pill tone={o.manejo === 'bien' ? 'ok' : o.manejo === 'mal' ? 'bad' : 'muted'}>{o.manejo === 'bien' ? 'Bien tratada' : o.manejo === 'mal' ? 'Mal tratada' : 'No se trató'}</Pill><Cita t={o.cita} /></li>)}</ul></div>}
      {r.reglas_rotas.length > 0 && <div><h4>Reglas que no se cumplieron</h4><ul className="dm-puntos">{r.reglas_rotas.map((x, i) => <li key={i}><strong>{x.regla}</strong><Cita t={x.cita} /></li>)}</ul></div>}
    </div>
  );
}
