import { useState } from 'react';
import { useAsync } from '../../lib/useAsync';
import { useLiveReload } from '../../lib/realtime';
import { fmtDateTime } from '../../lib/format';
import { Pill } from '../ui';
import { HANDLED_LABEL, HANDLED_TONE, MATRIX_LABEL, TYPE_LABEL, analyzeCall, fetchAnalysis, scoreTone } from './api';

const BLOCK_TONE = { bien: 'ok', mal: 'bad', falto: 'warn' } as const;
const BLOCK_LABEL = { bien: 'Bien', mal: 'Mal', falto: 'Faltó' } as const;

/** Análisis con IA de una llamada (en la ficha de la llamada): objeciones, frases y desempeño. */
export default function CallAnalysisPanel({ callId }: { callId: string }) {
  const { data: row, reload } = useAsync(() => fetchAnalysis(callId), [callId]);
  useLiveReload(['call_analyses'], reload, { delayMs: 1500 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      await analyzeCall(callId);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const working = row?.status === 'pendiente' || row?.status === 'procesando';
  const a = row?.status === 'listo' ? row.analysis : null;
  return (
    <section className="glass panel">
      <div className="analisis-card__head">
        <h2 className="panel__title">Análisis de la llamada</h2>
        {a && a.tipo !== 'otra' && row?.score != null && <Pill tone={scoreTone(row.score)}>{row.score}/100 del método</Pill>}
        {a && <Pill tone="muted">{TYPE_LABEL[a.tipo]}</Pill>}
        <button className="btn btn--ghost btn--sm" disabled={busy || working} onClick={run}>
          {working ? 'Analizando…' : a ? 'Volver a analizar' : 'Analizar ahora'}
        </button>
      </div>
      {err && <p className="state--error">{err}</p>}
      {!row && <p className="muted">Todavía no se analizó. Se analiza sola el viernes con el resto de la semana, o ahora con el botón (tarda 1 a 2 minutos).</p>}
      {working && <p className="muted">Analizando contra el script… tarda 1 a 2 minutos.</p>}
      {row?.status === 'omitida' && <p className="muted">Es muy corta para analizarla (menos de 5 minutos).</p>}
      {row?.status === 'error' && <p className="state--error">No se pudo analizar: {row.error}</p>}

      {a && (
        <div className="stack">
          <p>{a.resumen}</p>
          <p className="muted">
            {a.perfil_lead}
            {row?.closer_talk_pct != null && ` · El equipo habló el ${row.closer_talk_pct}% en los primeros 30 min.`}
            {row?.analyzed_at && ` · Analizada el ${fmtDateTime(row.analyzed_at)}.`}
          </p>

          {a.objeciones.length > 0 && (
            <>
              <h3 className="analisis-sub">Objeciones</h3>
              <ul className="analisis-quotes">
                {a.objeciones.map((o, i) => (
                  <li key={i}>
                    <strong>{o.codigo}</strong> {o.etiqueta} <span className="muted">· {MATRIX_LABEL[o.matriz]} · min {o.minuto}</span>{' '}
                    <Pill tone={HANDLED_TONE[o.manejo]}>{HANDLED_LABEL[o.manejo]}</Pill>
                    <div>«{o.frase_textual}»</div>
                    <div className="muted">{o.comentario_manejo}</div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {a.tipo !== 'otra' && (
            <>
              <h3 className="analisis-sub">Bloques del script</h3>
              <ul className="analisis-list">
                {a.desempeno.bloques.map((b, i) => (
                  <li key={i}><Pill tone={BLOCK_TONE[b.estado]}>{BLOCK_LABEL[b.estado]}</Pill> <strong>{b.bloque}</strong> <span className="muted">{b.comentario}</span></li>
                ))}
              </ul>
              {a.desempeno.preguntas_faltantes.length > 0 && (
                <>
                  <h3 className="analisis-sub">Preguntas que faltaron</h3>
                  <ul className="analisis-list">{a.desempeno.preguntas_faltantes.map((q, i) => <li key={i}>{q}</li>)}</ul>
                </>
              )}
              {a.desempeno.preguntas_mal_hechas.length > 0 && (
                <>
                  <h3 className="analisis-sub">Preguntas mal hechas</h3>
                  <ul className="analisis-quotes">
                    {a.desempeno.preguntas_mal_hechas.map((q, i) => (
                      <li key={i}>«{q.lo_que_dijo}»<div className="muted">{q.problema}</div><div><span className="muted">Mejor:</span> {q.como_deberia}</div></li>
                    ))}
                  </ul>
                </>
              )}
              {a.desempeno.reglas_rotas.length > 0 && (
                <>
                  <h3 className="analisis-sub">Reglas rotas</h3>
                  <ul className="analisis-list">{a.desempeno.reglas_rotas.map((q, i) => <li key={i}>{q}</li>)}</ul>
                </>
              )}
              <div className="two-col two-col--top">
                <div><h3 className="analisis-sub">Lo mejor</h3><ul className="analisis-list">{a.desempeno.lo_mejor.map((q, i) => <li key={i}>{q}</li>)}</ul></div>
                <div><h3 className="analisis-sub">A mejorar</h3><ul className="analisis-list">{a.desempeno.a_mejorar.map((q, i) => <li key={i}>{q}</li>)}</ul></div>
              </div>
            </>
          )}

          {(a.dolores.length > 0 || a.deseos.length > 0) && (
            <div className="two-col two-col--top">
              <div><h3 className="analisis-sub">Dolores</h3><ul className="analisis-quotes">{a.dolores.map((d, i) => <li key={i}>«{d.frase_textual}» <span className="muted">· {d.tema} · min {d.minuto}</span></li>)}</ul></div>
              <div><h3 className="analisis-sub">Deseos</h3><ul className="analisis-quotes">{a.deseos.map((d, i) => <li key={i}>«{d.frase_textual}» <span className="muted">· {d.tema} · min {d.minuto}</span></li>)}</ul></div>
            </div>
          )}

          {a.ideas_contenido.length > 0 && (
            <>
              <h3 className="analisis-sub">Ideas de contenido</h3>
              <ul className="analisis-list">{a.ideas_contenido.map((x, i) => <li key={i}>{x.idea} <span className="muted">· {x.por_que}</span></li>)}</ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
