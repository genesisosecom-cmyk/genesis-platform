import { useState } from 'react';
import { useAsync } from '../../lib/useAsync';
import { Field, Modal, Pill } from '../ui';
import { isoDay, type ContentPiece } from '../../funnels/api';
import { configureTrials, isReplica, setTrialTheme, trialState, trialUrls, type Trial, type TrialConfig, type TrialData } from '../../funnels/trials';
import { Fecha } from '@/admin/campos/Fecha';
import { Selector } from '@/admin/campos/Selector';

type Row = { piece: ContentPiece; trial: Trial };
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false }) : '');
const dayName = (d: string) => (d === inDays(0) ? 'Hoy' : d === inDays(1) ? 'Mañana' : new Date(`${d}T12:00:00`).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'short' }));

/** Los trial reels del día: qué sale, a qué hora y si la subida automática está prendida. */
export default function TrialBar({ pieces, data, onOpen, onChanged }: { pieces: ContentPiece[]; data: TrialData; onOpen: (id: string) => void; onChanged: () => void }) {
  const rows = pieces.flatMap((piece): Row[] => { const trial = data.trials.get(piece.id); return trial?.dia && piece.status !== 'descartado' ? [{ piece, trial }] : []; });
  // El día que importa: hoy, o el próximo que tenga algo; si no hay, el último.
  const days = [...new Set(rows.map((r) => r.trial.dia!))].sort();
  const day = days.find((d) => d >= inDays(0)) ?? days.at(-1) ?? inDays(0);
  const today = rows.filter((r) => r.trial.dia === day).sort((a, b) => (a.trial.orden ?? 9) - (b.trial.orden ?? 9));
  // El día de un ganador lleva dos filas: los nuevos y sus réplicas.
  const fresh = today.filter((r) => !isReplica(r.trial));
  const replicas = today.filter((r) => isReplica(r.trial));
  const winners = [...new Set(replicas.map((r) => pieces.find((p) => p.id === r.trial.replica_de)?.title).filter((x): x is string => !!x))];
  const done = today.filter((r) => r.trial.subida === 'subida').length;
  const theme = data.days.find((d) => d.dia === day)?.tema;
  const covers = useAsync(() => trialUrls(today.map((r) => r.trial.portada_path).filter((p): p is string => !!p)), [today.map((r) => r.trial.portada_path).join('|')]);
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { auto } = data.config;

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try { await configureTrials({ auto: !auto }); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <section className={`trials glass${replicas.length ? ' trials--six' : ''}`} aria-label="Trial reels del día">
      <header className="trials__head">
        <div className="trials__day">
          <h2>{dayName(day)}{theme && <span>{theme}</span>}</h2>
          <p className="muted">{today.length ? (done === today.length ? 'Ya subieron todos.' : `${done} de ${today.length} subidos`) : 'Todavía no hay trial reels cargados.'}</p>
        </div>
        <label className="trials__auto">
          <span><strong>Subida automática</strong><small>{auto ? 'Salen solos los que pasan el criterio' : 'En pausa: salen solo los que programes vos'}</small></span>
          <button type="button" role="switch" aria-checked={auto} aria-label="Subida automática" className="tswitch" disabled={busy} onClick={() => void toggle()}><i /></button>
        </label>
      </header>
      {today.length > 0 && (
        <div className="trials__slots">
          {[fresh, replicas].filter((g) => g.length > 0).map((group) => (
            <div key={group === replicas ? 'replicas' : 'nuevos'} className="trials__group">
              {replicas.length > 0 && <h3>{group === replicas ? <>Réplicas{winners.length > 0 && <span>de {winners.join(' y ')}</span>}</> : 'Nuevos'}</h3>}
              <ol className="trials__row">
                {group.map(({ piece, trial }) => {
                  const s = trialState(piece, trial, data.config);
                  const src = trial.portada_path ? covers.data?.[trial.portada_path] : undefined;
                  return (
                    <li key={piece.id}>
                      <button type="button" className="tslot" onClick={() => onOpen(piece.id)} aria-label={`${piece.title}. ${s.label}. ${s.detail}`}>
                        <span className="tslot__cover">{src ? <img src={src} alt="" /> : <span aria-hidden="true">{trial.orden}</span>}</span>
                        <span className="tslot__time">{time(trial.subida_en ?? piece.publish_at)}</span>
                        <Pill tone={s.tone}>{s.label}</Pill>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      )}
      <footer className="trials__foot">
        {error ? <p className="state--error" role="alert">{error}</p> : <p className="muted">Horas de siempre: {data.config.horas.join(', ')}{replicas.length > 0 && <><br />Réplicas: {data.config.horas_replicas.join(', ')}</>}</p>}
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSetup(true)}>Horas y tema</button>
      </footer>
      {setup && <Setup config={data.config} day={inDays(1)} theme={data.days.find((d) => d.dia === inDays(1))?.tema ?? ''} onClose={() => setSetup(false)} onSaved={() => { setSetup(false); onChanged(); }} />}
    </section>
  );
}

function Setup({ config, day, theme, onClose, onSaved }: { config: TrialConfig; day: string; theme: string; onClose: () => void; onSaved: () => void }) {
  const [hours, setHours] = useState(config.horas);
  const [again, setAgain] = useState(config.horas_replicas);
  const [grad, setGrad] = useState(config.graduacion);
  const [t, setT] = useState(theme);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if ([...hours, ...again].some((h) => !h) || new Set([...hours, ...again]).size < 6) return setError('Las seis horas tienen que ser distintas.');
    setBusy(true);
    setError(null);
    try {
      await configureTrials({ horas: hours, horas_replicas: again, graduacion: grad });
      if (t.trim() !== theme) await setTrialTheme(day, t);
      onSaved();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Modal title="Horas y tema" onClose={onClose}>
      <div className="aform">
        <Field label="Tema de mañana" full><input className="field" value={t} onChange={(e) => setT(e.target.value)} placeholder="De qué van los 3 de mañana" /></Field>
        <div className="afield afield--full">
          <span className="afield__label">A qué hora salen</span>
          <div className="trials__hours">{hours.map((h, i) => <Fecha key={i} type="time" className="field" aria-label={`Hora ${i + 1}`} value={h} onChange={(e) => setHours(hours.map((x, j) => (j === i ? e.target.value : x)))} />)}</div>
          <span className="afield__label">A qué hora salen las réplicas</span>
          <div className="trials__hours">{again.map((h, i) => <Fecha key={i} type="time" className="field" aria-label={`Hora de la réplica ${i + 1}`} value={h} onChange={(e) => setAgain(again.map((x, j) => (j === i ? e.target.value : x)))} />)}</div>
          <span className="muted psheet__note">Las réplicas salen solo cuando un reel ganó. Vale para los próximos que se carguen. Los de hoy se cambian desde su ficha.</span>
        </div>
        <Field label="Cuándo lo ven tus seguidores" full>
          <Selector className="field field--select" value={grad} onChange={(e) => setGrad(e.target.value as TrialConfig['graduacion'])}>
            <option value="MANUAL">Cuando lo pasemos desde Instagram</option>
            <option value="SS_PERFORMANCE">Instagram lo pasa solo si rinde bien</option>
          </Selector>
        </Field>
        {error && <p className="login__error afield--full" role="alert">{error}</p>}
        <div className="aform__actions afield--full"><button type="button" className="btn btn--primary" disabled={busy} onClick={() => void save()}>{busy ? 'Guardando…' : 'Guardar'}</button></div>
      </div>
    </Modal>
  );
}
