import { useState } from 'react';
import { fmtDate, fmtDateTime } from '../lib/format';
import type { LeadRow } from './api';
import { updateLead } from './api';
import {
  CrossedBadge, SegmentBadge, bajadaAt, landingOf, respuestaOf, segmentSourceLabel, setSegment, titularAt, variantOf,
  type LandingVariant, type Segment,
} from './segment';
import { Selector } from '@/admin/campos/Selector';

const LANE_LABEL: Record<string, string> = { os: 'OS', lite: 'Lite', sin_llamada: 'Sin llamada' };

/**
 * «Origen y segmento» de la ficha: qué tipo de lead es (B2B/B2C, corregible), qué respondió,
 * por qué landing, versión y anuncio entró, y el carril sugerido por el segmento.
 */
export default function OriginPanel({ row, variants, onChange }: { row: LeadRow; variants: LandingVariant[]; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const v = variantOf(row, variants);
  const land = landingOf(row, variants);
  const landingName = v?.landing_name ?? variants.find((x) => x.landing === land)?.landing_name ?? (land ? land : null);
  const t = row.tracking ?? {};
  const utm = [t.utm_campaign, t.utm_term, t.utm_content].filter(Boolean).join(' / ');
  const suggestedLane = row.segment === 'b2b' ? 'os' : row.segment === 'b2c' ? 'lite' : null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const changeSegment = (value: string) => run(() => setSegment(row.id, value === 'auto' ? null : (value as Segment)));
  const changeLane = (value: string) => run(() => updateLead(row.id, { lane: (value || null) as LeadRow['lane'] }));

  const respuesta = row.ahorro
    ? `Ahorro: ${row.ahorro}`
    : row.inversion_meta
      ? `Invierte ${row.inversion_meta} por día en Meta`
      : '—';
  const items: [string, React.ReactNode][] = [
    ['Segmento', (
      <div className="origin__row">
        {row.segment ? <SegmentBadge row={row} /> : <span className="muted">Sin segmento</span>}
        <span className="muted">
          {segmentSourceLabel(row.segment_source)}
          {row.segment_source === 'optin' && respuestaOf(row) ? ` (${respuestaOf(row)})` : ''}
          {row.segment_source === 'manual' && row.segment_updated_by_name
            ? ` por ${row.segment_updated_by_name}${row.segment_updated_at ? ` el ${fmtDate(row.segment_updated_at)}` : ''}`
            : ''}
        </span>
        <CrossedBadge row={row} variants={variants} />
        <Selector className="field field--select field--sm" aria-label="Cambiar segmento" disabled={busy} value="" onChange={(e) => e.target.value && changeSegment(e.target.value)}>
          <option value="">Cambiar…</option>
          <option value="b2b" disabled={row.segment === 'b2b' && row.segment_source === 'manual'}>B2B</option>
          <option value="b2c" disabled={row.segment === 'b2c' && row.segment_source === 'manual'}>B2C</option>
          {row.segment_source === 'manual' && <option value="auto">Volver al del registro</option>}
        </Selector>
      </div>
    )],
    ['Respuesta', respuesta],
    ['Landing', landingName ? `${landingName}${row.variant ? ` · versión ${row.variant}` : ''}` : row.variant ? `Versión ${row.variant}` : '—'],
    // Lo que vio el lead al registrarse: el titular de ese momento y la bajada solo si todavía se mostraba.
    ...(v && titularAt(v, row.optin_at) ? [['Titular', `«${titularAt(v, row.optin_at)}»`] as [string, React.ReactNode]] : []),
    ...(v && bajadaAt(v, row.optin_at) ? [['Bajada', <span className="muted">«{bajadaAt(v, row.optin_at)}»{v.bajada_hasta ? ` · se mostró hasta el ${fmtDate(v.bajada_hasta)}` : ''}</span>] as [string, React.ReactNode]] : []),
    ['Llegó por', <>{row.source ?? '—'}{utm && <div className="cell-sub">{utm}</div>}{t.ad_id && <div className="cell-sub">Anuncio {t.ad_id}</div>}</>],
    ['Fecha', row.optin_at ? `Registro ${fmtDateTime(row.optin_at)} · se registró ${row.optin_count} ${row.optin_count === 1 ? 'vez' : 'veces'}` : '—'],
    ['Carril', (
      <div className="origin__row">
        <span>{row.lane ? LANE_LABEL[row.lane] : suggestedLane ? `${LANE_LABEL[suggestedLane]} (sugerido por el segmento)` : '—'}</span>
        <Selector className="field field--select field--sm" aria-label="Cambiar carril" disabled={busy} value="" onChange={(e) => e.target.value && changeLane(e.target.value === 'none' ? '' : e.target.value)}>
          <option value="">Cambiar…</option>
          <option value="os">OS</option>
          <option value="lite">Lite</option>
          <option value="sin_llamada">Sin llamada</option>
          {row.lane && <option value="none">Sin carril</option>}
        </Selector>
      </div>
    )],
  ];

  return (
    <>
      <dl className="kv">
        {items.map(([k, val]) => (
          <div key={k} className="kv__row">
            <dt>{k}</dt>
            <dd>{val}</dd>
          </div>
        ))}
      </dl>
      {error && <p className="state--error">{error}</p>}
    </>
  );
}
