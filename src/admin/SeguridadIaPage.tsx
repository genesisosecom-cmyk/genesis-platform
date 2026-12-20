import { useState } from 'react';
import { useAsync } from '../lib/useAsync';
import { supabase } from '../lib/supabase';
import { Kpi, Pill, State } from './ui';

// Centro de seguridad de la IA del campus (docs/seguridad-ia/): qué está leyendo cada cuenta del método de
// Genesis y qué intentos detectaron los controles. No guarda ni muestra texto de las conversaciones.
// Los datos salen de ia_resumen_seguridad (migración 20261220090000_ia_seguridad, solo equipo).

type Resumen = {
  desde: string;
  por_tipo: Record<string, number>;
  cuentas: { user_id: string | null; nombre: string | null; email: string | null; alertas: number; lecturas: number; busquedas: number; ultimo: string }[];
  ultimos: { created_at: string; tipo: string; agente: string | null; detalle: string | null; nombre: string | null }[];
  cupos: Record<string, number>;
  nombres_protegidos: number;
};

const TIPO: Record<string, { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' | 'accent' }> = {
  intento_inyeccion: { label: 'Intento de saltear reglas', tone: 'bad' },
  pedido_privado: { label: 'Pidió datos de otros', tone: 'warn' },
  extraccion: { label: 'Quiso copiar el método', tone: 'warn' },
  cupo_alcanzado: { label: 'Llegó al límite del día', tone: 'bad' },
  dato_privado_tapado: { label: 'Se tapó un dato de otra persona', tone: 'accent' },
  link_quitado: { label: 'Se quitó un link raro', tone: 'accent' },
  instrucciones_tapadas: { label: 'Se tapó una copia de las reglas', tone: 'accent' },
  volcado_tapado: { label: 'Se tapó una copia del método', tone: 'accent' },
  ruta_interna_tapada: { label: 'Se tapó un nombre interno', tone: 'muted' },
};

const PERIODOS = [{ h: 24, label: '24 horas' }, { h: 24 * 7, label: '7 días' }, { h: 24 * 30, label: '30 días' }];
const fecha = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function cargar(horas: number): Promise<Resumen | null> {
  const { data, error } = await supabase.rpc('ia_resumen_seguridad', { p_horas: horas });
  if (error) {
    // La migración todavía no está aplicada: la página lo dice en vez de fallar.
    if (error.code === 'PGRST202' || /could not find the function|does not exist/i.test(error.message)) return null;
    throw new Error(error.message);
  }
  return data as Resumen;
}

export default function SeguridadIaPage() {
  const [horas, setHoras] = useState(24);
  const { data, loading, error } = useAsync(() => cargar(horas), [horas]);
  const t = data?.por_tipo ?? {};
  const alertas = Object.entries(t).filter(([k]) => k !== 'lectura' && k !== 'busqueda').reduce((a, [, n]) => a + n, 0);
  const tapados = (t.dato_privado_tapado ?? 0) + (t.link_quitado ?? 0) + (t.instrucciones_tapadas ?? 0) + (t.volcado_tapado ?? 0);

  return (
    <>
      <div className="toolbar">
        <p className="muted">Qué lee cada cuenta del método de Genesis y qué intentos frenaron los controles de la IA. No se guarda lo que escriben los alumnos: solo el tipo de evento.</p>
        <div className="seg">
          {PERIODOS.map((p) => (
            <button key={p.h} type="button" aria-pressed={horas === p.h} className={`seg__opt${horas === p.h ? ' is-on' : ''}`} onClick={() => setHoras(p.h)}>{p.label}</button>
          ))}
        </div>
      </div>
      <State loading={loading} error={error} empty={!loading && data === null} emptyState={{ title: 'El registro todavía no está activo', text: 'Se activa con la migración de seguridad de la IA (cupo del método y registro). Mientras tanto, los controles del campus ya funcionan pero no dejan registro.' }}>
        {data && (
          <>
            <div className="kpis kpis--4">
              <Kpi label="Lecturas del método" value={(t.lectura ?? 0).toLocaleString('es-AR')} hint={`Límite por cuenta: ${data.cupos.lectura ?? '—'} por día`} />
              <Kpi label="Búsquedas" value={(t.busqueda ?? 0).toLocaleString('es-AR')} hint={`Límite por cuenta: ${data.cupos.busqueda ?? '—'} por día`} />
              <Kpi label="Alertas" value={alertas.toLocaleString('es-AR')} tone={alertas ? 'warn' : 'ok'} hint={t.cupo_alcanzado ? `${t.cupo_alcanzado} llegaron al límite` : 'Intentos y límites alcanzados'} />
              <Kpi label="Tapado en respuestas" value={tapados.toLocaleString('es-AR')} hint={`${data.nombres_protegidos} nombres y marcas protegidos`} />
            </div>

            <h3 className="section-title">Cuentas</h3>
            <div className="glass table-wrap">
              <table className="table">
                <thead><tr><th>Cuenta</th><th>Lecturas</th><th>Búsquedas</th><th>Alertas</th><th>Último uso</th></tr></thead>
                <tbody>
                  {data.cuentas.length ? data.cuentas.map((c) => (
                    <tr key={c.user_id ?? 'x'}>
                      <td><div className="cell-main">{c.nombre || '—'}</div><div className="cell-sub">{c.email || ''}</div></td>
                      <td>{c.lecturas >= (data.cupos.lectura ?? Infinity) ? <Pill tone="bad">{c.lecturas}</Pill> : c.lecturas}</td>
                      <td>{c.busquedas}</td>
                      <td>{c.alertas ? <Pill tone="warn">{c.alertas}</Pill> : <span className="muted">0</span>}</td>
                      <td className="muted">{fecha(c.ultimo)}</td>
                    </tr>
                  )) : <tr><td colSpan={5} className="muted">Nadie usó la IA en este período.</td></tr>}
                </tbody>
              </table>
            </div>

            <h3 className="section-title">Últimas alertas</h3>
            <div className="glass table-wrap">
              <table className="table">
                <thead><tr><th>Cuándo</th><th>Qué pasó</th><th>Cuenta</th><th>Agente</th><th>Detalle</th></tr></thead>
                <tbody>
                  {data.ultimos.length ? data.ultimos.map((e, i) => (
                    <tr key={`${e.created_at}-${i}`}>
                      <td className="muted">{fecha(e.created_at)}</td>
                      <td><Pill tone={TIPO[e.tipo]?.tone ?? 'muted'}>{TIPO[e.tipo]?.label ?? e.tipo}</Pill></td>
                      <td>{e.nombre || '—'}</td>
                      <td className="muted">{e.agente || '—'}</td>
                      <td className="muted">{e.detalle || ''}</td>
                    </tr>
                  )) : <tr><td colSpan={5} className="muted">Sin alertas en este período.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </State>
    </>
  );
}
