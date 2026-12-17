import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import AgentChat from '../testbuilder/AgentChat';
import { useAnyChatBusy } from '../testbuilder/useAgentChat';
import AgentGalaxy, { type StarState } from '../testbuilder/AgentGalaxy';
import { AGENT, PATH, type AgentId, type ConnectionId } from '../testbuilder/agents';
import { createTest, listConnections, listSteps, listTests, type StepStatus, type TbConnection, type TbStep, type TbTest } from '../testbuilder/api';
import ConfigTutorials from '../testbuilder/ConfigTutorials';
import { desktop } from '../testbuilder/desktop';
import Markdown from '../testbuilder/Markdown';
import TrackerView from '../testbuilder/TrackerView';
import FabricaView from '../testbuilder/FabricaView';
import { TUTORIALS, partDone } from '../testbuilder/tutorials';
import '../testbuilder/testbuilder.css';

const TEST_KEY = 'genesis-tb-test';
const STATUS: Record<StepStatus, string> = { sin_empezar: 'Sin empezar', trabajando: 'Trabajando', esperando: 'Te espera', listo: 'Listo' };
const CONN: Record<ConnectionId, string> = { claude: 'Claude', meta: 'Meta', shopify: 'Shopify', fabrica: 'Fábrica', marca: 'Marca', fiscal: 'Fiscal' };
const pad = (n: number) => String(n).padStart(2, '0');

type Tab = 'chat' | 'entrega' | 'paso' | 'tutoriales' | 'tracker' | 'fabrica';

export default function TestBuilderPage() {
  const [tests, setTests] = useState<TbTest[] | null>(null);
  const [testId, setTestId] = useState<string | null>(() => localStorage.getItem(TEST_KEY));
  const [steps, setSteps] = useState<TbStep[]>([]);
  const [conns, setConns] = useState<TbConnection[]>([]);
  const [sel, setSel] = useState<AgentId | null>(null);
  // Los chats abiertos quedan montados (ocultos) para que una respuesta en curso no se pierda al cambiar de estrella o de pestaña.
  const [visited, setVisited] = useState<AgentId[]>([]);
  const [lastSel, setLastSel] = useState<AgentId | null>(null);
  const [tab, setTab] = useState<Tab>('chat');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', product: '' });
  const [newOpen, setNewOpen] = useState(false);
  const chatBusy = useAnyChatBusy();

  useEffect(() => { window.scrollTo(0, 0); }, []);

  const loadTests = useCallback(async () => {
    try {
      const list = await listTests();
      setTests(list);
      setTestId((cur) => (cur && list.some((t) => t.id === cur) ? cur : list[0]?.id ?? null));
    } catch (e) {
      setTests([]);
      setError(e instanceof Error ? e.message : 'No pude cargar tus tests.');
    }
  }, []);
  const loadConns = useCallback(() => { listConnections().then(setConns).catch(() => {}); }, []);
  const loadSteps = useCallback(() => {
    if (!testId) { setSteps([]); return; }
    listSteps(testId).then(setSteps).catch(() => {});
  }, [testId]);

  useEffect(() => { void loadTests(); loadConns(); }, [loadTests, loadConns]);
  useEffect(() => { loadSteps(); if (testId) localStorage.setItem(TEST_KEY, testId); }, [loadSteps, testId]);

  const test = tests?.find((t) => t.id === testId) ?? null;
  const stepOf = (id: AgentId) => steps.find((s) => s.step === id);
  const tutorialsDone = TUTORIALS.filter((t) => partDone(conns.find((c) => c.provider === t.provider)?.detail, t.part)).length;

  const states = useMemo(() => {
    const out: Partial<Record<AgentId, StarState>> = {};
    for (const s of steps) out[s.step as AgentId] = { status: s.status, waiting: s.waiting_for };
    out.genesis = { status: 'trabajando' };
    out.configuracion = { status: tutorialsDone === TUTORIALS.length ? 'listo' : tutorialsDone ? 'esperando' : 'sin_empezar' };
    return out;
  }, [steps, tutorialsDone]);

  const next = PATH.find((a) => stepOf(a.id)?.status !== 'listo');
  const doneCount = PATH.filter((a) => stepOf(a.id)?.status === 'listo').length;

  const select = (id: AgentId) => {
    setSel(id);
    setLastSel(id);
    setVisited((v) => (v.includes(id) ? v : [...v, id]));
    setTab(id === 'configuracion' ? 'tutoriales' : 'chat');
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const t = await createTest({ name: form.name.trim(), product: form.product.trim() });
      setForm({ name: '', product: '' });
      setNewOpen(false);
      setTests((l) => [t, ...(l ?? [])]);
      setTestId(t.id);
      select('buscador');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pude crear el test.');
    } finally {
      setCreating(false);
    }
  };

  const newForm = (
    <form className="tb2__new card" onSubmit={create}>
      <input className="field" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Nombre del test (por ejemplo, Test de enero)" aria-label="Nombre del test" maxLength={80} required />
      <input className="field" value={form.product} onChange={(e) => setForm((f) => ({ ...f, product: e.target.value }))} placeholder="Producto o nicho, si ya lo tenés (opcional)" aria-label="Producto o nicho" maxLength={160} />
      <button type="submit" className="btn btn--primary" disabled={creating || !form.name.trim() || chatBusy}>{creating ? 'Creando…' : 'Crear test'}</button>
    </form>
  );

  return (
    <div className="tb2 fade-in">
      <Link to="/" className="tb__back">← Volver al campus</Link>

      <header className="tb2__head">
        <div>
          <h1 className="tb__title">Test Builder</h1>
          <p className="tb__lead">Cada paso del Fast Roadmap es un agente que trabaja con tu Claude y con el método de Genesis. Te lleva desde buscar el producto hasta tu primer test en Meta. Vos aprobás y hacés lo que necesita tu mano.</p>
        </div>
        {tests && tests.length > 0 && (
          <div className="tb2__picker">
            <label className="muted" htmlFor="tb-test">Test</label>
            <select id="tb-test" className="field" value={testId ?? ''} onChange={(e) => setTestId(e.target.value)} disabled={chatBusy} title={chatBusy ? 'Esperá a que el agente termine de responder' : undefined}>
              {tests.map((t) => <option key={t.id} value={t.id}>{t.name}{t.product ? ` · ${t.product}` : ''}</option>)}
            </select>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setNewOpen((v) => !v)} disabled={chatBusy}>{newOpen ? 'Cancelar' : 'Nuevo test'}</button>
          </div>
        )}
      </header>

      {error && <p className="ia__notice" role="status">{error}</p>}
      {!desktop() && (
        <p className="ia__notice">Los agentes trabajan con tu Claude desde la app de escritorio de Genesis. Acá podés ver tu avance y los tutoriales; para hablar con los agentes, abrí el campus desde la app.</p>
      )}
      {tests && tests.length === 0 && !error && (
        <div className="tb2__start">
          <p>Arrancá tu primer test. Después lo vas armando paso a paso con cada agente.</p>
          {newForm}
        </div>
      )}
      {newOpen && newForm}

      {test && (
        <p className="tb2__progress">
          <strong>{doneCount} de {PATH.length}</strong> pasos listos.
          {next && <> Seguís en <button type="button" className="link-btn" onClick={() => select(next.id)}>{next.name}</button>.</>}
          {tutorialsDone < TUTORIALS.length && <> Configuración: {tutorialsDone} de {TUTORIALS.length}.</>}
        </p>
      )}

      <div className={`tb2__stage${sel ? ' has-panel' : ''}`}>
        <AgentGalaxy states={states} selected={sel} onSelect={select} />
        {lastSel && (
          <aside className="tb2__panel card" aria-label={AGENT[lastSel].name} hidden={!sel}>
            <AgentPanel
              agent={lastSel}
              test={test}
              step={stepOf(lastSel)}
              conns={conns}
              tab={tab}
              setTab={setTab}
              onClose={() => setSel(null)}
              onStepSaved={loadSteps}
              onConnChange={loadConns}
              chats={visited.map((id) => {
                const step = AGENT[id].order > 0;
                return (
                  <div key={`${id}:${step ? test?.id ?? 'sin-test' : 'general'}`} className="tbp__chatwrap" hidden={!(id === lastSel && tab === 'chat')}>
                    <AgentChat agent={id} test={step ? test : null} onStepSaved={loadSteps} active={id === lastSel && tab === 'chat' && Boolean(sel)} />
                  </div>
                );
              })}
            />
          </aside>
        )}
      </div>

      <section className="tb2__path" aria-label="El camino">
        <h2 className="tb2__h2">El camino</h2>
        <ol>
          {PATH.map((a, i) => {
            const s = stepOf(a.id);
            const st = s?.status ?? 'sin_empezar';
            return (
              <li key={a.id}>
                <button type="button" className={`tb2__row is-${st}${sel === a.id ? ' is-sel' : ''}`} onClick={() => select(a.id)}>
                  <span className="tb2__num">{st === 'listo' ? '✓' : pad(i + 1)}</span>
                  <span className="tb2__name">{a.name}<small>{st === 'esperando' && s?.waiting_for ? `Te espera: ${s.waiting_for}` : a.tagline}</small></span>
                  <span className={`tb2__chip is-${st}`}>{STATUS[st]}</span>
                </button>
              </li>
            );
          })}
          <li>
            <button type="button" className={`tb2__row${sel === 'configuracion' ? ' is-sel' : ''}`} onClick={() => select('configuracion')}>
              <span className="tb2__num">⚙</span>
              <span className="tb2__name">Configuración<small>{AGENT.configuracion.tagline}</small></span>
              <span className="tb2__chip">{tutorialsDone} de {TUTORIALS.length}</span>
            </button>
          </li>
        </ol>
      </section>
    </div>
  );
}

function AgentPanel({
  agent, test, step, conns, tab, setTab, onClose, onConnChange, chats,
}: {
  agent: AgentId; test: TbTest | null; step?: TbStep; conns: TbConnection[]; tab: Tab; setTab: (t: Tab) => void;
  onClose: () => void; onStepSaved: () => void; onConnChange: () => void; chats: React.ReactNode;
}) {
  const a = AGENT[agent];
  const isStep = a.order > 0;
  const st = step?.status ?? 'sin_empezar';
  const entrega = typeof step?.output?.entrega === 'string' ? (step.output.entrega as string) : '';
  const tabs: { id: Tab; label: string }[] = agent === 'configuracion'
    ? [{ id: 'tutoriales', label: 'Tutoriales' }, { id: 'chat', label: 'Ayuda' }]
    : agent === 'analista'
      ? [{ id: 'chat', label: 'Chat' }, { id: 'tracker', label: 'Tracker' }, { id: 'paso', label: 'El paso' }]
    : agent === 'creativos' || agent === 'lanzador'
      ? [{ id: 'chat', label: 'Chat' }, { id: 'fabrica', label: 'Fábrica' }, { id: 'entrega', label: 'Entrega' }, { id: 'paso', label: 'El paso' }]
    : isStep
      ? [{ id: 'chat', label: 'Chat' }, { id: 'entrega', label: 'Entrega' }, { id: 'paso', label: 'El paso' }]
      : [{ id: 'chat', label: 'Chat' }];
  const connected = (c: ConnectionId) => conns.find((x) => x.provider === c)?.status === 'conectado';

  return (
    <div className="tbp">
      <header className="tbp__head">
        <div>
          {isStep && <span className="tbp__num">Paso {pad(a.order)}</span>}
          <h2 className="tbp__title">{a.name}</h2>
          <p className="muted tbp__tag">{a.tagline}</p>
        </div>
        <button type="button" className="tbp__close" onClick={onClose} aria-label="Cerrar">×</button>
      </header>
      {isStep && (
        <p className={`tbp__status is-${st}`}>
          {STATUS[st]}{st === 'esperando' && step?.waiting_for ? `: ${step.waiting_for}` : ''}
          {step?.summary ? <span className="muted"> · {step.summary}</span> : null}
        </p>
      )}
      {isStep && !test && <p className="ia__notice">Creá o elegí un test para trabajar con este agente.</p>}
      {tabs.length > 1 && (
        <div className="tbp__tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
      )}
      <div className="tbp__body">
        {chats}
        {tab === 'tutoriales' && <ConfigTutorials connections={conns} onChange={onConnChange} />}
        {tab === 'fabrica' && (agent === 'creativos' || agent === 'lanzador') && <FabricaView modo={agent} />}
        {tab === 'tracker' && (test ? <TrackerView test={test} refreshKey={step?.updated_at} /> : <p className="muted">Elegí un test para ver su tracker.</p>)}
        {tab === 'entrega' && (entrega ? <div className="tbp__doc"><Markdown text={entrega} /></div> : <p className="muted">Todavía no hay entrega. Cuando {a.name} guarde su trabajo, aparece acá.</p>)}
        {tab === 'paso' && (
          <div className="tbp__info">
            <h3>Lo que entrega</h3>
            <p>{a.delivers}</p>
            {a.yours.length > 0 && (<><h3>Lo que hacés vos</h3><ul>{a.yours.map((y) => <li key={y}>{y}</li>)}</ul></>)}
            {a.gate && (<><h3>Para pasar al siguiente</h3><p>{a.gate}</p></>)}
            {a.needs.length > 0 && (
              <>
                <h3>Necesita</h3>
                <ul className="tbp__needs">
                  {a.needs.map((n) => <li key={n} className={connected(n) ? 'is-ok' : ''}>{connected(n) ? '✓' : '○'} {CONN[n]}</li>)}
                </ul>
              </>
            )}
            {a.pending && (<><h3>Todavía no</h3><p className="muted">{a.pending}</p></>)}
          </div>
        )}
      </div>
    </div>
  );
}
