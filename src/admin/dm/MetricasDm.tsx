import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { BarRank, BarsChart, FunnelSteps, TimeChart } from '../charts';
import { Kpi, State } from '../ui';
import { duracion, fetchMetricas, ORIGEN, type Metricas } from './api';
import { pct, usePeriodo } from './Periodo';
import './dm.css';

const n = (v: number) => v.toLocaleString('es-AR');

export default function MetricasDm() {
  const { rango, control } = usePeriodo();
  const { data: m, loading, error } = useAsync(() => fetchMetricas(rango), [rango.desde, rango.hasta]);
  return (
    <>
      {control}
      <State loading={loading} error={error} empty={m && !m.chats && !m.esperando} emptyState={{ title: 'Sin chats en estas fechas', text: 'Probá con un período más largo.' }}>
        {m && <Numeros m={m} />}
      </State>
    </>
  );
}

function Numeros({ m }: { m: Metricas }) {
  const horas = m.horas.map((v, h) => ({ h, v }));
  const picos = [...horas].sort((a, b) => b.v - a.v).slice(0, 1).filter((x) => x.v);
  return (
    <>
      {m.esperando > 0 && (
        <Link to="/admin/organico/dm?ver=esperan" className={`dm-ahora${m.por_vencer ? ' es-ojo' : ''}`}>
          <strong>{m.esperando === 1 ? '1 chat espera respuesta' : `${n(m.esperando)} chats esperan respuesta`}</strong>
          <span>{m.por_vencer ? `${m.por_vencer === 1 ? 'A 1 le quedan' : `A ${m.por_vencer} les quedan`} menos de 6 horas de las 24` : 'Todos con tiempo'}</span>
        </Link>
      )}
      <div className="kpis kpis--4">
        <Kpi label="Chats nuevos" value={n(m.chats)} hint={`${n(m.escribieron)} escribieron`} />
        <Kpi label="Primera respuesta" value={duracion(m.primera_mediana)} hint={m.primeras ? `${pct(m.primeras_en_meta, m.primeras)} en menos de ${duracion(m.meta_minutos)}` : 'Sin respuestas todavía'} tone={m.primera_mediana === null ? undefined : m.primera_mediana <= m.meta_minutos ? 'ok' : 'warn'} />
        <Kpi label="Siguieron la charla" value={pct(m.siguieron, m.atendidos)} hint={`${n(m.siguieron)} de ${n(m.atendidos)} atendidos`} />
        <Kpi label="Agendaron" value={n(m.agendados)} hint={`${pct(m.agendados, m.chats)} de los chats`} />
      </div>

      <section className="glass panel">
        <div className="panel__head"><h2 className="panel__title">Dónde se caen</h2></div>
        <FunnelSteps steps={[
          { key: 'escribieron', name: 'Escribieron', value: m.escribieron }, { key: 'atendidos', name: 'Atendidos', value: m.atendidos }, { key: 'siguieron', name: 'Siguieron', value: m.siguieron },
          { key: 'links', name: 'Link enviado', value: m.links }, { key: 'agendados', name: 'Agendaron', value: m.agendados },
        ]} />
      </section>
      <div className="two-col two-col--chart">
        <section className="glass panel">
          <div className="panel__head"><h2 className="panel__title">Chats nuevos por día</h2></div>
          <TimeChart area keys={m.dias.map((d) => d.dia)} series={[{ name: 'Chats nuevos', values: m.dias.map((d) => d.chats) }]} format={(v) => n(v ?? 0)} label="Chats nuevos por día" />
        </section>
        <section className="glass panel">
          <div className="panel__head"><h2 className="panel__title">Cuánto tardan en contestar</h2></div>
          <BarRank rows={m.equipo.map((e) => ({ label: `${e.quien}, ${duracion(e.mediana)}`, value: e.respuestas, sub: <span className="muted"> · {n(e.chats)} {e.chats === 1 ? 'chat' : 'chats'}</span> }))} />
          <p className="muted dm-nota">Las barras son respuestas a mano. Además salieron {n(m.automaticos)} mensajes automáticos.</p>
        </section>
      </div>
      <section className="glass panel">
        <div className="panel__head"><h2 className="panel__title">De dónde vinieron</h2></div>
        <div className="table-wrap dm-tabla">
          <table className="table">
            <thead><tr><th>Origen</th><th>Chats</th><th>Siguieron</th><th>Link</th><th>Agendaron</th></tr></thead>
            <tbody>
              {m.origenes.map((o) => (
                <tr key={`${o.origen}-${o.palabra}-${o.pieza_id}`}>
                  <td><div className="cell-main">{o.pieza ?? ORIGEN[o.origen]}</div>{(o.palabra || o.pieza) && <div className="cell-sub">{[o.pieza && ORIGEN[o.origen], o.palabra && `"${o.palabra}"`].filter(Boolean).join(' con ')}</div>}</td>
                  <td>{n(o.chats)}</td><td>{pct(o.siguieron, o.chats)}</td><td>{n(o.links)}</td><td>{n(o.agendados)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="two-col">
        <section className="glass panel">
          <div className="panel__head"><h2 className="panel__title">A qué hora escriben</h2>{picos[0] && <span className="muted">Pico a las {picos[0].h}</span>}</div>
          <BarsChart categories={Array.from({ length: 8 }, (_, i) => `${i * 3} a ${i * 3 + 3}`)} series={[{ name: 'Mensajes', values: Array.from({ length: 8 }, (_, i) => m.horas.slice(i * 3, i * 3 + 3).reduce((a, b) => a + b, 0)) }]} format={(v) => n(v ?? 0)} height={200} label="Mensajes de leads según la hora" />
        </section>
        <section className="glass panel">
          <div className="panel__head"><h2 className="panel__title">Cuando ustedes escriben primero</h2></div>
          <p className="dm-grande">{pct(m.saludados_contestaron, m.saludados)}</p>
          <p className="muted">contestó: {n(m.saludados_contestaron)} de {n(m.saludados)} personas a las que el equipo les escribió antes.</p>
        </section>
      </div>
    </>
  );
}
