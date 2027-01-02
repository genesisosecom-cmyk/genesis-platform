import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../lib/useAsync';
import { Fecha } from '../campos/Fecha';
import { Selector } from '../campos/Selector';
import { Field, Modal, Pill } from '../ui';
import { momento } from '../dm/api';
import { guardarConfig, llamar, telefonoLindo, type Config } from './api';

const ESTADO = { sin_conectar: ['muted', 'Sin conectar'], importando: ['accent', 'Trayendo chats'], conectada: ['ok', 'Conectado'], pausada: ['warn', 'En pausa'] } as const;
type Cuenta = { id: string; numero: string | null; nombre: string | null };
const rotulo = (c: Cuenta) => [c.nombre, c.numero && /^\+?\d[\d\s-]+$/.test(c.numero) ? telefonoLindo(c.numero.replace(/\D/g, '')) : c.numero].filter(Boolean).join(' · ') || c.id;

export default function AjustesWa({ config, onClose, onCambio }: { config: Config; onClose: () => void; onCambio: () => void }) {
  const { data: e, error: errorEstado } = useAsync(() => llamar<{ clave: boolean; ia: boolean; cuentas: Cuenta[] }>('estado'), []);
  const [cuenta, setCuenta] = useState('');
  const [v, setV] = useState({ hora_desde: config.hora_desde.slice(0, 5), hora_hasta: config.hora_hasta.slice(0, 5), meta: String(config.meta_minutos), links: config.agenda_links.join('\n'), auto: config.analisis_auto, tope: String(config.analisis_por_dia) });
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
    void hacer(() => guardarConfig({
      hora_desde: v.hora_desde, hora_hasta: v.hora_hasta, meta_minutos: Math.min(1440, Math.max(1, Math.round(Number(v.meta)) || 60)), agenda_links: v.links.split('\n').map((x) => x.trim()).filter(Boolean),
      analisis_auto: v.auto, analisis_por_dia: Math.min(200, Math.max(1, Math.round(Number(v.tope)) || 30)),
    }), true);
  };
  const actual = e?.cuentas.find((c) => c.id === elegida);
  return (
    <Modal title="Ajustes de WhatsApp" onClose={onClose} locked={ocupado}>
      <div className="dm-ajustes">
        <section>
          <h3>Conexión <Pill tone={ESTADO[config.estado][0]}>{ESTADO[config.estado][1]}</Pill></h3>
          {errorEstado && <p className="state--error">{errorEstado}</p>}
          {e && !e.clave && <p>Falta cargar la clave de Zernio en Supabase, con el nombre <code>ZERNIO_WA_API_KEY</code>. Si es la misma cuenta de Zernio que Instagram, ya sirve la que está.</p>}
          {config.estado === 'sin_conectar' ? (
            <>
              <p className="muted">Trae hasta 500 chats de los que ya hay y, desde ahí, cada mensaje nuevo entra al instante. No manda nada.</p>
              {e?.clave && !e.cuentas.length && <p>Zernio no tiene ningún número de WhatsApp conectado. Se conecta en Zernio, en Cuentas. Si el número ya se usa en la app WhatsApp Business del celular, elegí conectarlo sin perder la app: así sigue andando en el celular y los chats entran también acá.</p>}
              {(e?.cuentas.length ?? 0) > 1 && <Selector aria-label="Número de WhatsApp" value={elegida} onChange={(x) => setCuenta(x.target.value)}><option value="">Elegí el número</option>{e!.cuentas.map((c) => <option key={c.id} value={c.id}>{rotulo(c)}</option>)}</Selector>}
              <button type="button" className="btn btn--primary" disabled={ocupado || !elegida || !e?.clave} onClick={() => void hacer(() => llamar('conectar', { cuenta: elegida }))}>{ocupado ? 'Conectando…' : `Conectar${actual ? ` ${rotulo(actual)}` : ''}`}</button>
            </>
          ) : (
            <>
              <p className="muted">{[config.nombre, config.numero].filter(Boolean).join(' · ') || 'WhatsApp'}{config.sincronizado_en ? `, última revisión ${momento(config.sincronizado_en).toLowerCase()}` : ''}.</p>
              <button type="button" className="btn" disabled={ocupado || config.estado === 'importando'} onClick={() => void hacer(() => llamar('pausar', { pausa: config.estado !== 'pausada' }))}>{config.estado === 'pausada' ? 'Volver a prender' : 'Pausar'}</button>
            </>
          )}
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
          <p className="muted">Cuando un mensaje del equipo lleva uno de estos links, el chat pasa solo a "Link enviado".</p>
        </section>
        <section>
          <h3>Análisis con IA {e && <Pill tone={e.ia ? 'ok' : 'warn'}>{e.ia ? 'Clave cargada' : 'Falta la clave'}</Pill>}</h3>
          {e && !e.ia && <p>Falta cargar la clave de Anthropic en Supabase, con el nombre <code>ANTHROPIC_API_KEY</code>. Es la misma que usa Dm Instagram.</p>}
          <button type="button" className="dm-switch" role="switch" aria-checked={v.auto} onClick={() => setV({ ...v, auto: !v.auto })}><span><strong>Analizar solo</strong><small>Cada chat, cuando lleva 12 horas quieto, y el resumen los lunes a las 8. Los grupos no se analizan</small></span><i aria-hidden="true" /></button>
          {v.auto && <Field label="Hasta cuántos chats por día"><input className="field" type="number" min={1} max={200} inputMode="numeric" value={v.tope} onChange={(x) => setV({ ...v, tope: x.target.value })} /></Field>}
        </section>
        <section>
          <h3>Plantillas</h3>
          <p className="muted">Pasadas 24 horas desde lo último que escribió el lead, WhatsApp solo deja mandar plantillas aprobadas por Meta, y cobra por cada conversación que abren. Se crean en Zernio o en el administrador de WhatsApp de Meta.</p>
        </section>
        <p className="muted">El setter se habilita en <Link className="link" to="/admin/equipo">Equipo</Link>: es el mismo permiso que Dm Instagram.</p>
        {error && <p className="state--error">{error}</p>}
        <div className="aform__actions"><button type="button" className="btn btn--ghost" onClick={onClose} disabled={ocupado}>Cancelar</button><button type="button" className="btn btn--primary" onClick={guardar} disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button></div>
      </div>
    </Modal>
  );
}
