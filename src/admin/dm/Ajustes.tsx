import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { Fecha } from '../campos/Fecha';
import { Selector } from '../campos/Selector';
import { Field, Modal, Pill } from '../ui';
import { cargarLeads, configurarLeads, fetchEstadoLeads, guardarConfig, llamar, momento, type Config } from './api';

const ESTADO = { sin_conectar: ['muted', 'Sin conectar'], importando: ['accent', 'Trayendo chats'], conectada: ['ok', 'Conectada'], pausada: ['warn', 'En pausa'] } as const;

export default function AjustesDm({ config, onClose, onCambio }: { config: Config; onClose: () => void; onCambio: () => void }) {
  const { data: e, error: errorEstado } = useAsync(() => llamar<{ clave: boolean; ia: boolean; cuentas: { id: string; usuario: string | null }[] }>('estado'), []);
  const { data: leads, error: errorLeads } = useAsync(fetchEstadoLeads, []);
  const [cargando, setCargando] = useState<number | null>(null);
  const [cuenta, setCuenta] = useState('');
  const [v, setV] = useState({ hora_desde: config.hora_desde.slice(0, 5), hora_hasta: config.hora_hasta.slice(0, 5), meta: String(config.meta_minutos), links: config.agenda_links.join('\n'), auto: config.analisis_auto, tope: String(config.analisis_por_dia), leads: config.leads_auto, equipo: config.no_leads.map((x) => `@${x}`).join('\n') });
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const elegida = cuenta || config.cuenta_id || (e?.cuentas.length === 1 ? e.cuentas[0].id : '');
  const hacer = async (f: () => Promise<unknown>, cierra = false) => {
    setOcupado(true);
    setError(null);
    try { await f(); onCambio(); if (cierra) onClose(); } catch (x) { setError((x as Error).message); }
    setOcupado(false);
  };
  const guardar = () => {
    if (v.hora_desde >= v.hora_hasta) return setError('El horario tiene que empezar antes de terminar.');
    void hacer(async () => {
      await guardarConfig({
        hora_desde: v.hora_desde, hora_hasta: v.hora_hasta, meta_minutos: Math.min(1440, Math.max(1, Math.round(Number(v.meta)) || 60)), agenda_links: v.links.split('\n').map((x) => x.trim()).filter(Boolean),
        analisis_auto: v.auto, analisis_por_dia: Math.min(200, Math.max(1, Math.round(Number(v.tope)) || 30)),
      });
      const equipo = v.equipo.split(/[\s,]+/).filter(Boolean);
      if (v.leads !== config.leads_auto || equipo.map((x) => x.replace(/^@/, '').toLowerCase()).sort().join() !== [...config.no_leads].sort().join()) await configurarLeads(v.leads, equipo);
      if (v.leads && (leads?.faltan || !config.leads_auto)) { setCargando(0); try { await cargarLeads(setCargando); } finally { setCargando(null); } }
    }, true);
  };
  return (
    <Modal title="Ajustes de Dm Instagram" onClose={onClose} locked={ocupado}>
      <div className="dm-ajustes">
        <section>
          <h3>Conexión <Pill tone={ESTADO[config.estado][0]}>{ESTADO[config.estado][1]}</Pill></h3>
          {errorEstado && <p className="state--error">{errorEstado}</p>}
          {e && !e.clave && <p>Falta cargar la clave de Zernio en Supabase, con el nombre <code>ZERNIO_DM_API_KEY</code>.</p>}
          {config.estado === 'sin_conectar' ? (
            <>
              <p className="muted">Trae hasta 500 chats de los que ya hay y, desde ahí, cada mensaje nuevo entra al instante. No manda nada.</p>
              {e?.clave && !e.cuentas.length && <p>Zernio no tiene ninguna cuenta de Instagram conectada.</p>}
              {(e?.cuentas.length ?? 0) > 1 && <Selector aria-label="Cuenta de Instagram" value={elegida} onChange={(x) => setCuenta(x.target.value)}><option value="">Elegí la cuenta</option>{e!.cuentas.map((c) => <option key={c.id} value={c.id}>@{c.usuario ?? c.id}</option>)}</Selector>}
              <button type="button" className="btn btn--primary" disabled={ocupado || !elegida || !e?.clave} onClick={() => void hacer(() => llamar('conectar', { cuenta: elegida }))}>{ocupado ? 'Conectando…' : `Conectar${e?.cuentas.find((c) => c.id === elegida)?.usuario ? ` @${e.cuentas.find((c) => c.id === elegida)!.usuario}` : ''}`}</button>
            </>
          ) : (
            <>
              <p className="muted">{config.usuario ? `@${config.usuario}` : 'Instagram'}{config.sincronizado_en ? `, última revisión ${momento(config.sincronizado_en).toLowerCase()}` : ''}.</p>
              {config.otra_app && <p className="dm-pie__aviso es-ojo">ManyChat lleva los chats hasta que alguien contesta desde acá. Para poder tomarlos hacen falta dos permisos: en Zernio, pasar la cuenta a Facebook Login; en Meta Business Suite, en Configuración, Integraciones, Enrutamiento de conversaciones, dejar que Zernio tome el control. ManyChat queda como app predeterminada.</p>}
              <button type="button" className="btn" disabled={ocupado || config.estado === 'importando'} onClick={() => void hacer(() => llamar('pausar', { pausa: config.estado !== 'pausada' }))}>{config.estado === 'pausada' ? 'Volver a prender' : 'Pausar'}</button>
            </>
          )}
        </section>
        <section>
          <h3>Leads {leads && leads.cargados > 0 && <Pill tone="muted">{leads.cargados} cargados</Pill>}</h3>
          {errorLeads && <p className="state--error">{errorLeads}</p>}
          <button type="button" className="dm-switch" role="switch" aria-checked={v.leads} onClick={() => setV({ ...v, leads: !v.leads })}><span><strong>Cargar los leads solos</strong><small>Entra a Leads quien escribe, contesta una historia o toca el botón de un mensaje automático. Quien solo comenta no entra.</small></span><i aria-hidden="true" /></button>
          {v.leads && leads && leads.faltan > 0 && <p>Al guardar entran {leads.faltan === 1 ? '1 persona que ya escribió' : `${leads.faltan} personas que ya escribieron`} en {leads.ciclo}.</p>}
          <Field label="Cuentas del equipo, que no son leads. Una por renglón"><textarea className="field" rows={2} value={v.equipo} placeholder="@usuario" autoCapitalize="none" spellCheck={false} onChange={(x) => setV({ ...v, equipo: x.target.value })} /></Field>
        </section>
        <section>
          <h3>Tiempo de respuesta</h3>
          <div className="aform">
            <Field label="Atienden desde"><Fecha type="time" step={1800} value={v.hora_desde} onChange={(x) => setV({ ...v, hora_desde: x.target.value })} /></Field>
            <Field label="Hasta"><Fecha type="time" step={1800} value={v.hora_hasta} onChange={(x) => setV({ ...v, hora_hasta: x.target.value })} /></Field>
            <Field label="Contestar en menos de (minutos)" full><input className="field" type="number" min={1} max={1440} inputMode="numeric" value={v.meta} onChange={(x) => setV({ ...v, meta: x.target.value })} /></Field>
          </div>
          <p className="muted">Lo que llega fuera de hora cuenta desde que abren.</p>
        </section>
        <section>
          <h3>Links de agenda</h3>
          <Field label="Uno por renglón, alcanza con una parte del link"><textarea className="field" rows={2} value={v.links} onChange={(x) => setV({ ...v, links: x.target.value })} /></Field>
        </section>
        <section>
          <h3>Análisis con IA {e && <Pill tone={e.ia ? 'ok' : 'warn'}>{e.ia ? 'Clave cargada' : 'Falta la clave'}</Pill>}</h3>
          {e && !e.ia && <p>Falta cargar la clave de Anthropic en Supabase, con el nombre <code>ANTHROPIC_API_KEY</code>.</p>}
          <button type="button" className="dm-switch" role="switch" aria-checked={v.auto} onClick={() => setV({ ...v, auto: !v.auto })}><span><strong>Analizar solo</strong><small>Cada chat, cuando lleva 12 horas quieto, y el resumen los lunes a las 8</small></span><i aria-hidden="true" /></button>
          {v.auto && <Field label="Hasta cuántos chats por día"><input className="field" type="number" min={1} max={200} inputMode="numeric" value={v.tope} onChange={(x) => setV({ ...v, tope: x.target.value })} /></Field>}
          <p className="muted">Se paga por uso en la cuenta de Anthropic: entre 4 y 10 centavos de dólar por chat, según el largo.</p>
        </section>
        <p className="muted">El setter se habilita en <Link className="link" to="/admin/equipo">Equipo</Link>. Ve solo los chats y el script.</p>
        {error && <p className="state--error">{error}</p>}
        <div className="aform__actions"><button type="button" className="btn btn--ghost" onClick={onClose} disabled={ocupado}>Cancelar</button><button type="button" className="btn btn--primary" onClick={guardar} disabled={ocupado}>{cargando !== null ? `Cargando leads: ${cargando}` : ocupado ? 'Guardando…' : 'Guardar'}</button></div>
      </div>
    </Modal>
  );
}
