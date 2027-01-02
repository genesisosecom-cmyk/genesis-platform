import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { BarRank, BarsChart, FunnelSteps, TimeChart } from '../charts';
import { Kpi, State } from '../ui';
import { duracion } from '../dm/api';
import { pct, usePeriodo } from '../dm/Periodo';
import { fetchMetricas, type Metricas } from './api';
import '../dm/dm.css';

const n = (v: number) => v.toLocaleString('es-AR');

export default function MetricasWa() {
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
  const pico = [...horas].sort((a, b) => b.v - a.v).find((x) => x.v);
  return (
    <>
      {m.esperando > 0 && (
        <Link to="/admin/organico/whatsapp?ver=esperan" className={`dm-ahora${m.por_vencer ? ' es-ojo' : ''}`}>
          <strong>{m.esperando === 1 ? '1 chat espera respuesta' : `${n(m.esperando)} chats esperan respuesta`}</strong>
          <span>{m.por_vencer ? `${m.por_vencer === 1 ? 'A 1 le quedan' : `A ${m.por_vencer} les quedan`} menos de 6 horas para contestar sin plantilla` : 'Todos con tiempo'}</span>
        </Link>
      )}
      <div className="kpis kpis--4">
        <Kpi label="Chats nuevos" value={n(m.chats)} hint={`${n(m.escribieron)} escribieron · ${n(m.con_lead)} están en Leads`} />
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
          <p className="muted dm-nota">Las barras son respuestas a mano. Además salieron {n(m.plantillas)} {m.plantillas === 1 ? 'plantilla' : 'plantillas'} y {n(m.automaticos)} mensajes automáticos.</p>
        </section>
      </div>
      <div className="two-col">
        <section className="glass panel">
          <div className="panel__head"><h2 className="panel__title">A qué hora escriben</h2>{pico && <span className="muted">Pico a las {pico.h}</span>}</div>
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
