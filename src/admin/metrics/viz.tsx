/**
 * Piezas visuales del panel de métricas: tarjeta de KPI con pastilla de variación y sparkline,
 * medidor semicircular, barra apilada con leyenda, embudo de puntos y tarjeta con número titular
 * y gráfico. Todas usan los colores del panel (variables de admin-ui.css y charts.css).
 */
import './viz.css';
import { useId, useState, type ReactNode } from 'react';
import InfoTip from '../../components/InfoTip';
import { CHART_COLORS } from '../charts';
import { fmt, type Def, type Fmt } from './defs';

const n1 = (v: number) => v.toLocaleString('es-AR', { maximumFractionDigits: 1 });

/** Variación porcentual entre dos valores (null si no se puede calcular). */
export function pctChange(now: unknown, before: unknown): number | null {
  const a = Number(now);
  const b = Number(before);
  if (now === null || now === undefined || before === null || before === undefined || !Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return ((a - b) / Math.abs(b)) * 100;
}

/** Pastilla verde/roja con la variación. `up`: true si subir es bueno, false si bajar es bueno, undefined neutro. */
export function DeltaPill({ value, up }: { value: number | null; up?: boolean }) {
  if (value === null || !Number.isFinite(value)) return null;
  const rise = value > 0;
  const tone = value === 0 || up === undefined ? 'flat' : rise === up ? 'good' : 'bad';
  return (
    <span className={`vz-pill vz-pill--${tone}`} title={`${rise ? 'Subió' : value < 0 ? 'Bajó' : 'Igual'} contra ayer`}>
      {value === 0 ? '=' : rise ? '+' : '−'}{n1(Math.abs(value))}%
    </span>
  );
}

/** Sparkline: línea suave con relleno que se desvanece y punto en el último valor. */
export function Sparkline({ values, color = 'var(--chart-1)', height = 44 }: { values: (number | null)[]; color?: string; height?: number }) {
  const id = useId().replace(/:/g, '');
  const nums = values.map((v) => (v === null || !Number.isFinite(Number(v)) ? null : Number(v)));
  const known = nums.filter((v): v is number => v !== null);
  if (known.length < 2) return <div className="vz-spark vz-spark--empty" style={{ height }} />;
  const W = 200;
  const H = height;
  const max = Math.max(...known);
  const min = Math.min(0, ...known);
  const span = max - min || 1;
  const pts = nums.map((v, i) => (v === null ? null : ([(i / (nums.length - 1)) * (W - 6) + 3, H - 4 - ((v - min) / span) * (H - 12)] as const))).filter(Boolean) as (readonly [number, number])[];
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C${p1[0] + (p2[0] - p0[0]) / 6},${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6},${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]},${p2[1]}`;
  }
  const last = pts[pts.length - 1];
  return (
    <svg className="vz-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height, color }} aria-hidden="true">
      <defs>
        <linearGradient id={`vz${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity="0.25" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${last[0]},${H} L${pts[0][0]},${H} Z`} fill={`url(#vz${id})`} />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r="2.8" fill="currentColor" />
    </svg>
  );
}

/** Tarjeta de KPI: rótulo con ⓘ, pastilla de variación, número grande, nota y sparkline. */
export function MetricCard({ label, tip, value, delta, up, caption, spark, color, size = 'md' }: {
  label: ReactNode;
  tip?: string;
  value: ReactNode;
  delta?: number | null;
  up?: boolean;
  caption?: ReactNode;
  spark?: (number | null)[];
  color?: string;
  size?: 'md' | 'sm';
}) {
  return (
    <div className={`glass vz-card vz-card--${size}`}>
      <div className="vz-card__top">
        <span className="vz-card__label">{label}{tip && <InfoTip text={tip} />}</span>
        {delta !== undefined && <DeltaPill value={delta} up={up} />}
      </div>
      <div className="vz-card__value">{value}</div>
      {caption && <div className="vz-card__caption">{caption}</div>}
      {spark && <Sparkline values={spark} color={color} height={size === 'sm' ? 30 : 40} />}
    </div>
  );
}

/** Tarjeta a partir de una definición del panel (defs.ts): valor, hoy contra ayer y serie diaria. */
export function DefCard({ def, value, today, yesterday, series, color, size, caption }: {
  def: Def;
  value: unknown;
  today?: unknown;
  yesterday?: unknown;
  series?: (number | null)[];
  color?: string;
  size?: 'md' | 'sm';
  caption?: ReactNode;
}) {
  const delta = today === undefined ? undefined : pctChange(today, yesterday);
  return (
    <MetricCard label={def.label} tip={def.tip} value={fmt(value, def.fmt)} delta={delta} up={def.up} spark={series} color={color} size={size}
      caption={caption ?? (delta === undefined ? undefined : delta === null ? 'Sin dato de ayer' : `Hoy ${fmt(today, def.fmt)} · ayer ${fmt(yesterday, def.fmt)}`)} />
  );
}

/** Escala común para comparar medidores: el próximo valor «redondo» arriba del mayor (5, 10, 20, 25, 50, 100…). */
export function scaleFor(values: (number | null | undefined)[]) {
  const top = Math.max(0, ...values.map((v) => (v === null || v === undefined || !Number.isFinite(v) ? 0 : v))) * 1.15;
  return [5, 10, 20, 25, 50, 100].find((x) => x >= top) ?? Math.ceil(top / 100) * 100;
}

/** Medidor semicircular de 0 a 100% (o hasta `max`). */
export function Gauge({ value, label, tip, max = 100, sub, color = 'var(--chart-1)', format = 'pct' }: {
  value: number | null;
  label: ReactNode;
  tip?: string;
  max?: number;
  sub?: ReactNode;
  color?: string;
  format?: Fmt;
}) {
  const r = 52;
  const len = Math.PI * r;
  const v = value === null || !Number.isFinite(value) ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div className="vz-gauge">
      <svg viewBox="0 0 128 74" className="vz-gauge__svg" role="img" aria-label={`${typeof label === 'string' ? label : ''}: ${fmt(value, format)}`}>
        <path d="M12 66 A52 52 0 0 1 116 66" className="vz-gauge__track" />
        <path d="M12 66 A52 52 0 0 1 116 66" className="vz-gauge__value" style={{ stroke: color, strokeDasharray: len, strokeDashoffset: len * (1 - v) }} />
      </svg>
      <div className="vz-gauge__center">
        <strong>{fmt(value, format)}</strong>
      </div>
      <div className="vz-gauge__label">{label}{tip && <InfoTip text={tip} />}</div>
      {sub && <div className="vz-gauge__sub">{sub}</div>}
      {max !== 100 && format === 'pct' && <div className="vz-gauge__scale">escala 0–{fmt(max, 'pct')}</div>}
    </div>
  );
}

/** Barra apilada con leyenda en grilla (reparto de un total: fuentes, programas, gasto…). */
export function StackBar({ rows, format = 'num', total }: { rows: { label: string; value: number; color?: string; sub?: ReactNode }[]; format?: Fmt; total?: number }) {
  const sum = total ?? rows.reduce((s, r) => s + r.value, 0);
  const shown = rows.filter((r) => r.value > 0);
  if (!sum || !shown.length) return <p className="muted">Sin datos en el rango.</p>;
  const colorOf = (r: (typeof rows)[number], i: number) => r.color ?? CHART_COLORS[i % CHART_COLORS.length];
  return (
    <div className="vz-stack">
      <div className="vz-stack__bar" role="img" aria-label={shown.map((r) => `${r.label} ${Math.round((r.value / sum) * 100)}%`).join(', ')}>
        {shown.map((r) => <span key={r.label} style={{ flexGrow: r.value, background: colorOf(r, rows.indexOf(r)) }} title={`${r.label}: ${fmt(r.value, format)}`} />)}
      </div>
      <ul className="vz-stack__legend">
        {rows.map((r, i) => (
          <li key={r.label}>
            <i style={{ background: colorOf(r, i) }} />
            <span className="vz-stack__name">{r.label}</span>
            <strong>{fmt(r.value, format)}</strong>
            <span className="muted">{Math.round((r.value / sum) * 100)}%</span>
            {r.sub}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Embudo de puntos: cada paso con su % sobre el primero, su cantidad y una tira de puntos. */
export function DotSteps({ steps, dots = 12, relative }: { steps: { label: ReactNode; value: number | null; tip?: string }[]; dots?: number; /** % sobre el paso anterior en vez de sobre el primero. */ relative?: boolean }) {
  const first = steps.find((s) => s.value)?.value ?? 0;
  return (
    <div className="vz-dots" style={{ ['--n' as string]: steps.length }}>
      {steps.map((s, i) => {
        const base = relative ? (i ? steps[i - 1].value : s.value) : first;
        const pct = base && s.value !== null ? Math.min(100, (s.value / base) * 100) : null;
        const on = pct === null ? 0 : Math.max(s.value ? 1 : 0, Math.round((pct / 100) * dots));
        return (
          <div key={i} className="vz-dots__step">
            <span className="vz-dots__pct">{pct === null ? '—' : `${n1(pct)}%`}</span>
            <div className="vz-dots__row" aria-hidden="true">
              {Array.from({ length: dots }, (_, k) => <i key={k} className={k < on ? (k === on - 1 ? 'is-on is-last' : 'is-on') : ''} />)}
            </div>
            <span className="vz-dots__label">{s.label}{s.tip && <InfoTip text={s.tip} />}</span>
            <strong className="vz-dots__value">{s.value === null ? '—' : s.value.toLocaleString('es-AR')}</strong>
          </div>
        );
      })}
    </div>
  );
}

/** Tarjeta grande con título, resumen en una línea, números titulares a la derecha y un gráfico. */
export function HeadlineCard({ title, tip, summary, figures, actions, children }: {
  title: ReactNode;
  tip?: string;
  summary?: ReactNode;
  figures?: { label: string; value: ReactNode; delta?: number | null; up?: boolean; color?: string }[];
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="glass panel vz-head">
      <div className="vz-head__top">
        <div className="vz-head__title">
          <h3 className="panel__title">{title}{tip && <InfoTip text={tip} />}</h3>
          {summary && <p className="vz-head__summary">{summary}</p>}
        </div>
        {figures && (
          <div className="vz-head__figures">
            {figures.map((f) => (
              <div key={f.label} className="vz-head__fig">
                <span className="vz-head__fig-label">{f.color && <i style={{ background: f.color }} />}{f.label}</span>
                <span className="vz-head__fig-value">{f.value}{f.delta !== undefined && <DeltaPill value={f.delta} up={f.up} />}</span>
              </div>
            ))}
          </div>
        )}
        {actions && <div className="vz-head__actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Tabla con el detalle, plegada por defecto (los gráficos van primero). */
export function Details({ label = 'Ver la tabla con el detalle', children, open: start = false }: { label?: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(start);
  return (
    <div className="vz-details">
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? 'Ocultar la tabla' : label}
      </button>
      {open && <div className="vz-details__body">{children}</div>}
    </div>
  );
}

// ---------- Links a las landings ----------

const LANDING_KEY = 'metricas-landing-url';
/** Dominio de las landings: el de VITE_LANDING_URL o el que se cargó en el panel (se guarda en este navegador). */
export function useLandingBase(): [string, (v: string) => void] {
  const env = (import.meta.env.VITE_LANDING_URL as string | undefined) ?? '';
  const [base, setBase] = useState(() => {
    try {
      return localStorage.getItem(LANDING_KEY) || env;
    } catch {
      return env;
    }
  });
  const save = (v: string) => {
    const clean = v.trim().replace(/\/+$/, '');
    setBase(clean);
    try {
      localStorage.setItem(LANDING_KEY, clean);
    } catch {
      /* sin storage: vale para esta visita */
    }
  };
  return [base, save];
}

/** URL de una versión: /{landing}?v={código} (por ejemplo /lite?v=a2 o /clase?v=d1). */
export const variantUrl = (base: string, landing: string, code: string) => `${base}/${landing.replace(/^\/+/, '')}?v=${encodeURIComponent(code)}`;

/** Botones para abrir cada versión de la landing en una pestaña nueva. */
export function VariantLinks({ groups }: { groups: { landing: string; name: string; versions: { code: string; label?: string }[] }[] }) {
  const [base, setBase] = useLandingBase();
  const [editing, setEditing] = useState(!base);
  const [draft, setDraft] = useState(base);
  if (!groups.some((g) => g.versions.length)) return null;
  return (
    <section className="glass panel vz-links">
      <div className="panel__head">
        <h3 className="panel__title">Abrir las versiones<InfoTip text="Cada botón abre la landing forzando esa versión con ?v=código, en una pestaña nueva." /></h3>
        {!editing && <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setDraft(base); setEditing(true); }}>{base ? `Dominio: ${base.replace(/^https?:\/\//, '')}` : 'Cargar dominio'}</button>}
      </div>
      {editing && (
        <form className="vz-links__form" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { setBase(/^https?:\/\//.test(draft.trim()) ? draft : `https://${draft.trim()}`); setEditing(false); } }}>
          <input className="field" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://tu-landing.com" aria-label="Dominio de la landing" autoFocus />
          <button type="submit" className="btn btn--primary btn--sm">Guardar</button>
          {base && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(false)}>Cancelar</button>}
        </form>
      )}
      {groups.filter((g) => g.versions.length).map((g) => (
        <div key={g.landing} className="vz-links__group">
          <span className="vz-links__name">{g.name}<span className="muted"> · /{g.landing}</span></span>
          <div className="vz-links__btns">
            {g.versions.map((v) => (
              base ? (
                <a key={v.code} className="btn btn--sm vz-links__btn" href={variantUrl(base, g.landing, v.code)} target="_blank" rel="noopener noreferrer" title={v.label ? `${v.code} · ${v.label}` : v.code}>
                  <strong>{v.code}</strong>{v.label && <span className="vz-links__label">{v.label}</span>}
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
                </a>
              ) : (
                <button key={v.code} type="button" className="btn btn--sm vz-links__btn" disabled title="Cargá el dominio de la landing"><strong>{v.code}</strong>{v.label && <span className="vz-links__label">{v.label}</span>}</button>
              )
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
