import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { canUse } from '../access/plan';
import { useAuth } from '../auth/AuthContext';
import AgentChat from '../testbuilder/AgentChat';
import { useAnyChatBusy } from '../testbuilder/useAgentChat';
import { STEP_SAVED, patchRun, runKey, useWorking } from '../testbuilder/runs';
import AgentGalaxy, { type ConfigItem, type StarState } from '../testbuilder/AgentGalaxy';
import { faseDe, type Fase } from '../testbuilder/galaxyScene';
import { AGENT, PATH, toAgent, type AgentId, type ConnectionId } from '../testbuilder/agents';
import { createTest, listConnections, listSteps, listTests, type StepStatus, type TbConnection, type TbStep, type TbTest } from '../testbuilder/api';
import ConfigTutorials from '../testbuilder/ConfigTutorials';
import { desktop } from '../testbuilder/desktop';
import Markdown from '../testbuilder/Markdown';
import TrackerView from '../testbuilder/TrackerView';
import FabricaView from '../testbuilder/FabricaView';
import { LoginClaude, useClaudeOk, ResumenConexiones } from '../testbuilder/Conexiones';
import Contactos from '../testbuilder/Contactos';
import { PASO_CONEXIONES, PASO_DE, TUTORIALS, partDone, tutorial } from '../testbuilder/tutorials';
import VerTutorial from '../ayuda/VerTutorial';
import { TUTORIALES } from '../ayuda/tutoriales';
import '../testbuilder/testbuilder.css';

const TEST_KEY = 'genesis-tb-test';
/** El último agente abierto de cada test: al volver a la app, abre ahí. */
const AGENTE_KEY = (testId: string) => `genesis-tb-agente:${testId}`;
const agenteGuardado = (testId: string | null): AgentId | null => {
  if (!testId) return null;
  const id = localStorage.getItem(AGENTE_KEY(testId)) as AgentId | null;
  return id && AGENT[id] ? id : null;
};
const STATUS: Record<StepStatus, string> = { sin_empezar: 'Sin empezar', trabajando: 'En curso', esperando: 'Frenado', listo: 'Listo' };
const CONN: Record<ConnectionId, string> = { claude: 'Claude', meta: 'Meta', shopify: 'Shopify', fabrica: 'Fábrica', marca: 'Marca', fiscal: 'Fiscal' };
const pad = (n: number) => String(n).padStart(2, '0');
const FASE_TXT: Record<Fase, string> = { hecho: 'hecho', curso: 'en curso', frenado: 'frenado, te espera', pendiente: 'por hacer' };
const FASE_RESUMEN: Record<Fase, [string, string]> = { hecho: ['hecho', 'hechos'], curso: ['en curso', 'en curso'], frenado: ['frenado', 'frenados'], pendiente: ['por hacer', 'por hacer'] };
/** El chat flotante: ancho según la pantalla (en angosta se abre como hoja desde abajo). */
const WIDE = '(min-width: 1240px) and (min-height: 600px)'; // el mismo corte que testbuilder.css
function useWide() {
  const [ok, setOk] = useState(() => typeof window === 'undefined' || window.matchMedia(WIDE).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE);
    const on = () => setOk(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return ok;
}
const panelWidth = (w: number) => Math.round(Math.min(600, Math.max(440, w * 0.36)));
const panelRight = (w: number) => Math.round(Math.min(48, Math.max(16, w * 0.03)));
/** El ancho que queda para el Test Builder (la ventana menos la barra lateral). */
function useViewport() {
  const medir = () => (typeof window === 'undefined' ? 1400 : document.querySelector('.shell__main')?.clientWidth || window.innerWidth);
  const [w, setW] = useState(medir);
  useEffect(() => {
    const on = () => setW(medir());
    on();
    window.addEventListener('resize', on);
    const main = document.querySelector('.shell__main');
    const ro = main && 'ResizeObserver' in window ? new ResizeObserver(on) : null;
    if (main) ro?.observe(main);
    return () => { window.removeEventListener('resize', on); ro?.disconnect(); };
  }, []);
  return w;
}

type Tab = 'chat' | 'entrega' | 'paso' | 'tutoriales' | 'tracker' | 'fabrica';

/** El título de cada agente en su panel: la pregunta que te ayuda a responder. */
const QUESTION: Record<AgentId, string> = {
  genesis: '¿Qué querés saber del método?',
  configuracion: '¿Qué falta conectar?',
  buscador: '¿Qué producto conviene testear?',
  validador: '¿Este producto se puede testear?',
  investigador: '¿Qué le duele a tu cliente y cómo se lo decís?',
  cotizacion: '¿Cuánto te cuesta el producto puesto acá?',
  fiscal: '¿Cómo vas a facturar?',
  oferta: '¿Qué oferta te deja ganar desde el primer test?',
  marca: '¿Cómo se llama y cómo se ve tu marca?',
  tienda: '¿Tu tienda está lista para vender?',
  meta: '¿Tu cuenta de Meta está lista para lanzar?',
  estratega: '¿Qué conceptos vas a testear?',
  creativos: '¿Qué anuncios hacemos para cada concepto?',
  lanzador: '¿Está todo listo para subir a Meta?',
  analista: '¿Qué apagás, qué escalás y qué iterás hoy?',
};

/** El nombre corto de cada tutorial en el cuadro de Configuración de la galaxia. */
const CFG_LABEL: Record<string, string> = {
  claude: 'Claude en la app',
  'meta-estructura': 'Business Manager y páginas',
  'meta-conector': 'Meta conectado a tu Claude',
  'meta-pixel': 'Píxel y dominio',
  shopify: 'Shopify',
  fabrica: 'Fábrica Genesis',
  marca: 'Marca e Instagram',
  fiscal: 'Monotributo',
};

// Solo para ver el diseño sin iniciar sesión (ruta /demo/test-builder de la rama de prueba).
const DEMO_TEST: TbTest = { id: 'demo', user_id: 'demo', name: 'Test de prueba', product: 'Canela en cápsulas', niche: '', current_step: 'validador', archived: false, created_at: '', updated_at: '' };
const DEMO_STEPS: TbStep[] = [
  { test_id: 'demo', step: 'buscador', status: 'listo', waiting_for: '', summary: '', output: {}, session_id: null, updated_at: '' },
  { test_id: 'demo', step: 'validador', status: 'listo', waiting_for: '', summary: '', output: {}, session_id: null, updated_at: '' },
  { test_id: 'demo', step: 'investigador', status: 'esperando', waiting_for: 'Que pegues los comentarios de Instagram que no puedo leer', summary: '', output: {}, session_id: null, updated_at: '' },
];
const DEMO_CONNS: TbConnection[] = [
  { provider: 'shopify', status: 'conectado', detail: { parts: { tienda: true } }, verified_at: null },
  { provider: 'claude', status: 'conectado', detail: { parts: { app: true } }, verified_at: null },
];

export default function TestBuilderPage({ demo = false }: { demo?: boolean }) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  // Demo sin tests (?vacio=1) para revisar el estado vacío; ?chat=<agente> abre ese chat.
  const q = demo ? new URLSearchParams(window.location.search) : null;
  const vacio = !!q?.has('vacio');
  const claudeVivo = useClaudeOk();
  const claudeOk = demo ? (q?.get('claude') === 'no' ? false : true) : claudeVivo;
  const [tests, setTests] = useState<TbTest[] | null>(demo ? (vacio ? [] : [DEMO_TEST]) : null);
  const [testId, setTestId] = useState<string | null>(() => (demo ? (vacio ? null : 'demo') : localStorage.getItem(TEST_KEY)));
  // De qué test son los pasos cargados (para no abrir el agente 01 antes de saber en qué paso vas).
  const [stepsDe, setStepsDe] = useState<string | null>(null);
  const [steps, setSteps] = useState<TbStep[]>(demo && !vacio ? (q?.has('listo') ? DEMO_STEPS.map((x) => (x.step === 'validador' ? { ...x, status: 'listo' as const } : x)) : DEMO_STEPS) : []);
  // Demo del trabajo en vivo (?trabajando=validador): un pedido de muestra que no llama a nadie.
  useEffect(() => {
    const id = q?.get('trabajando') as AgentId | null;
    if (!demo || !id) return;
    patchRun(runKey(id, 'demo'), { agent: id, testId: 'demo' }, {
      busy: true, startedAt: Date.now() - 83_000, live: q?.has('escribiendo') ? 'Miré la Biblioteca de anuncios de Meta en Argentina: hay **4 marcas** vendiendo canela de Ceilán, la más grande con 38 anuncios activos desde agosto.' : '',
      activity: q?.has('escribiendo') ? null : 'Buscando en la Biblioteca de anuncios de Meta',
      steps: [
        { label: 'Leyendo tu test', at: 0, done: true },
        { label: 'Leyendo el método', at: 0, done: true },
        { label: 'Buscando anuncios que ya escalan', at: 0, done: true },
        { label: 'Buscando en la Biblioteca de anuncios de Meta', at: 0, done: false },
      ],
    });
  }, [demo]); // eslint-disable-line react-hooks/exhaustive-deps
  // ?sinshopify=1 deja la demo sin Shopify conectado, para probar la conexión.
  const [conns, setConns] = useState<TbConnection[]>(demo ? DEMO_CONNS.filter((c) => !(q?.get('sinshopify') && c.provider === 'shopify')) : []);
  const [sel, setSel] = useState<AgentId | null>(demo ? (vacio ? ((q?.get('chat') as AgentId) || null) : ((q?.get('chat') as AgentId) || 'validador')) : null);
  const vw = useViewport();
  const wide = useWide();
  // El chat se puede agrandar casi a pantalla completa, encima de la galaxia.
  const [grande, setGrande] = useState(false);
  // Al achicar, el chat vuelve a su tamaño con la misma animación que al agrandarse (y el fondo se aclara de a poco).
  const [achicando, setAchicando] = useState(false);
  const achicarTimer = useRef<number | undefined>(undefined);
  const achicar = useCallback(() => {
    setGrande(false);
    setAchicando(true);
    window.clearTimeout(achicarTimer.current);
    achicarTimer.current = window.setTimeout(() => setAchicando(false), 340);
  }, []);
  const agrandar = useCallback(() => { window.clearTimeout(achicarTimer.current); setAchicando(false); setGrande(true); }, []);
  const pr = panelRight(vw);
  const pw = grande && wide ? Math.max(panelWidth(vw), vw - 2 * pr) : panelWidth(vw);
  // Alto del encabezado (miga, título, avance): la galaxia se centra en lo que queda.
  const headRef = useRef<HTMLElement>(null);
  const [headBottom, setHeadBottom] = useState(0);
  // Dónde termina el contenido del encabezado a lo ancho y dónde empieza: la galaxia lo esquiva.
  const [headBox, setHeadBox] = useState({ top: 0, bottom: 0, right: 0 });
  useEffect(() => {
    const el = headRef.current;
    if (!el) return;
    const on = () => {
      const r = el.getBoundingClientRect();
      const right = Math.max(0, ...Array.from(el.children).map((c) => c.getBoundingClientRect().right));
      setHeadBottom(Math.round(r.bottom));
      setHeadBox({ top: Math.round(r.top), bottom: Math.round(r.bottom), right: Math.round(right) });
    };
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    window.addEventListener('resize', on);
    return () => { ro.disconnect(); window.removeEventListener('resize', on); };
  }, []);
  // Escape cierra el chat flotante.
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement)?.closest?.('input, textarea, select')) return;
      if (grande) achicar(); else setSel(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, grande, achicar]);
  // Los chats abiertos quedan montados (ocultos) para que una respuesta en curso no se pierda al cambiar de estrella o de pestaña.
  const [visited, setVisited] = useState<AgentId[]>(demo && !vacio ? [((q?.get('chat') as AgentId) || 'validador')] : []);
  const [lastSel, setLastSel] = useState<AgentId | null>(demo ? (vacio ? ((q?.get('chat') as AgentId) || null) : ((q?.get('chat') as AgentId) || 'validador')) : null);
  const [tab, setTab] = useState<Tab>('chat');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '' });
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
    if (!testId) { setSteps([]); setStepsDe(null); return; }
    listSteps(testId).then((l) => { setSteps(l); setStepsDe(testId); }).catch(() => {});
  }, [testId]);

  useEffect(() => { if (!demo) { void loadTests(); loadConns(); } }, [demo, loadTests, loadConns]);
  // Un agente guardó su paso (aunque su chat no esté en pantalla): se actualiza la galaxia.
  useEffect(() => {
    if (demo) return;
    const on = () => loadSteps();
    window.addEventListener(STEP_SAVED, on);
    return () => window.removeEventListener(STEP_SAVED, on);
  }, [demo, loadSteps]);
  useEffect(() => { if (demo) return; loadSteps(); if (testId) localStorage.setItem(TEST_KEY, testId); }, [demo, loadSteps, testId]);

  const test = tests?.find((t) => t.id === testId) ?? null;
  const working = useWorking(testId) as Partial<Record<AgentId, string>>;
  // Agentes que trabajan sin que su chat esté a la vista: se muestran arriba para volver a ellos.
  const workingAfuera = (Object.keys(working) as AgentId[]).filter((id) => id !== 'genesis' && !(sel === id && tab === 'chat'));
  // Pasos frenados (esperan algo): el motivo se ve arriba, sin tener que pasar el mouse por la estrella.
  const frenados = PATH.filter((a) => !working[a.id] && !(sel === a.id && tab === 'chat') && steps.find((s) => s.step === a.id)?.status === 'esperando');
  const stepOf = (id: AgentId) => steps.find((s) => s.step === id);
  const tutorialsDone = TUTORIALS.filter((t) => partDone(conns.find((c) => c.provider === t.provider)?.detail, t.part)).length;
  const hecho = (id: string) => {
    const t = tutorial(id);
    if (id === 'claude' && claudeOk !== null) return claudeOk;
    return Boolean(t && partDone(conns.find((c) => c.provider === t.provider)?.detail, t.part));
  };
  // Cada conexión se pide en el paso que la usa (no en una configuración al arrancar).
  const delPaso = (id: AgentId) => {
    const p = PASO_CONEXIONES[id];
    if (!p) return { mostrar: [] as string[], frenan: [] as string[] };
    const frenan = p.frena.filter((x) => !hecho(x));
    return { frenan, mostrar: [...frenan, ...p.ademas.filter((x) => !hecho(x))] };
  };

  const states = useMemo(() => {
    const out: Partial<Record<AgentId, StarState>> = {};
    for (const s of steps) out[s.step as AgentId] = { status: s.status, waiting: s.waiting_for };
    out.genesis = { status: 'trabajando' };
    out.configuracion = { status: tutorialsDone === TUTORIALS.length ? 'listo' : tutorialsDone ? 'esperando' : 'sin_empezar' };
    return out;
  }, [steps, tutorialsDone]);

  const next = PATH.find((a) => stepOf(a.id)?.status !== 'listo');
  // El estado de cada paso, igual que en la galaxia: hecho, en curso, frenado o por hacer.
  const fases = Object.fromEntries(PATH.map((a) => [a.id, faseDe(stepOf(a.id)?.status, a.id === next?.id, Boolean(working[a.id]))])) as Record<AgentId, Fase>;
  const resumen = (['hecho', 'curso', 'frenado', 'pendiente'] as Fase[])
    .map((f) => ({ f, n: PATH.filter((a) => fases[a.id] === f).length, txt: FASE_RESUMEN[f] }))
    .filter((r) => r.n > 0)
    .map((r) => ({ ...r, txt: r.n === 1 ? r.txt[0] : r.txt[1] }));
  const config: ConfigItem[] = TUTORIALS.map((t) => ({ label: CFG_LABEL[t.id] ?? t.title, done: hecho(t.id) }));

  const select = (id: AgentId, deTest: string | null = testId) => {
    // El núcleo es Genesis AI, que es del Plan completo: con el otro plan se ve el candado.
    if (id === 'genesis' && !demo && !canUse(profile, 'ai')) return navigate('/ia');
    setSel(id);
    setLastSel(id);
    setVisited((v) => (v.includes(id) ? v : [...v, id]));
    setTab(id === 'configuracion' ? 'tutoriales' : 'chat');
    if (deTest && !demo) localStorage.setItem(AGENTE_KEY(deTest), id);
  };

  // Desde el buscador (Ctrl+K): /test-builder?agente=marca abre ese agente.
  const [params, setParams] = useSearchParams();
  const pedido = params.get('agente') as AgentId | null;
  useEffect(() => {
    if (!pedido || !AGENT[pedido]) return;
    abiertoDe.current = testId;
    select(pedido);
    setParams((p) => { p.delete('agente'); return p; }, { replace: true });
  }, [pedido]); // eslint-disable-line react-hooks/exhaustive-deps

  // Al entrar (y al cambiar de test), el panel abre en el último agente que abriste en ese test;
  // si nunca abriste uno, en el paso en que vas. Sin pasos cargados todavía, espera para no abrir el 01.
  const abiertoDe = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (demo || !tests || abiertoDe.current === testId) return;
    const guardado = agenteGuardado(testId);
    if (!guardado && testId && stepsDe !== testId) return;
    abiertoDe.current = testId;
    // Sin tests, primero se crea uno: el panel abierto taparía ese paso. En angosto el chat es una hoja que tapa
    // casi todo: ahí se abre solo si ya venías trabajando con un agente.
    if (!testId || (!guardado && !wide)) return;
    select(guardado ?? (next ?? PATH[0]).id);
  }, [demo, tests, testId, stepsDe]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const t = await createTest({ name: form.name.trim() });
      setForm({ name: '' });
      setNewOpen(false);
      setTests((l) => [t, ...(l ?? [])]);
      abiertoDe.current = t.id;
      setTestId(t.id);
      select('buscador', t.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pude crear el test.');
    } finally {
      setCreating(false);
    }
  };

  const newForm = (
    <form className="tb2__new card" onSubmit={create}>
      <input className="field" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Nombre del test" aria-label="Nombre del test" maxLength={80} required />
      <button type="submit" className="btn btn--primary" disabled={creating || !form.name.trim() || chatBusy}>{creating ? 'Creando…' : 'Crear test'}</button>
    </form>
  );

  return (
    <div className={`tb2${(grande || achicando) && sel && wide ? ' tb2--grande' : ''}${achicando ? ' tb2--achicando' : ''}`} style={{ ['--tbp-w' as string]: `${pw}px`, ['--tbp-wh' as string]: `${panelWidth(vw)}px`, ['--tbp-r' as string]: `${pr}px`, ['--tb-head' as string]: `${headBottom}px` }}>
      <header className="tb2__head tbh" ref={headRef}>
        <div className="tbh__card">
          <div className="tbh__top">
            <div className="tbh__titles">
              <span className="tb2__kicker">Test Builder · {PATH.length} agentes</span>
              <h1 className="tbh__title">Tu test, paso a paso</h1>
            </div>
            {tests && tests.length > 0 && (
              <div className="tbh__picker">
                <select className="field" value={testId ?? ''} onChange={(e) => setTestId(e.target.value)} disabled={chatBusy} aria-label="Test" title={chatBusy ? 'Esperá a que el agente termine de responder' : test ? `${test.name}${test.product ? ` · ${test.product}` : ''}` : undefined}>
                  {tests.map((t) => <option key={t.id} value={t.id}>{t.name}{t.product ? ` · ${t.product}` : ''}</option>)}
                </select>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setNewOpen((v) => !v)} disabled={chatBusy}>{newOpen ? 'Cancelar' : 'Nuevo test'}</button>
              </div>
            )}
          </div>
          {newOpen && tests && tests.length > 0 && newForm}
          {tests && tests.length === 0 && !error && (
            <div className="tb2__start">
              <p><strong>Arrancá tu primer test:</strong> ponele un nombre y tocá Crear test.</p>
              {newForm}
              <VerTutorial t={TUTORIALES['primer-test']} />
            </div>
          )}
          {!(tests && tests.length === 0) && (
            <div className="tbh__prog">
              {/* Un segmento por paso, con el mismo estado que su estrella: tocás uno y se abre ese agente. */}
              <ol className="tbh__steps" aria-label="Avance del test">
                {PATH.map((a) => {
                  const f = fases[a.id];
                  return (
                    <li key={a.id}>
                      <button type="button" className={`tbh__seg is-${f}${sel === a.id ? ' is-sel' : ''}`} onClick={() => select(a.id)}
                        title={`${pad(a.order)} ${a.name}: ${FASE_TXT[f]}`} aria-label={`${pad(a.order)} ${a.name}: ${FASE_TXT[f]}`} />
                    </li>
                  );
                })}
              </ol>
              <p className="tbh__sum">
                {resumen.map((r, k) => <span key={r.f} className={`is-${r.f}`}>{k > 0 && <i aria-hidden="true">·</i>}{r.n} {r.txt}</span>)}
              </p>
            </div>
          )}
          {(workingAfuera.length > 0 || frenados.length > 0) && (
            <ul className="tbh__alerts">
              {workingAfuera.map((id) => (
                <li key={id}>
                  <button type="button" className="tbh__alert is-live" onClick={() => { select(id); setTab('chat'); }} title={working[id] || undefined}>
                    <span className="tb2__workdot" aria-hidden="true" />
                    <span className="tbh__alert-txt"><strong>{AGENT[id].name}</strong> está trabajando{working[id] ? `: ${working[id]}` : ''}</span>
                    <span className="tbh__go">Ver</span>
                  </button>
                </li>
              ))}
              {frenados.slice(0, 3).map((a) => {
                const motivo = steps.find((s) => s.step === a.id)?.waiting_for;
                return (
                  <li key={a.id}>
                    <button type="button" className="tbh__alert is-stop" onClick={() => select(a.id)} title={motivo ? `Te espera: ${motivo}` : undefined}>
                      <span className="tb2__stopico" aria-hidden="true"><i /><i /></span>
                      <span className="tbh__alert-txt"><strong>{a.name}</strong> te espera{motivo ? `: ${motivo}` : ''}</span>
                      <span className="tbh__go">Ver</span>
                    </button>
                  </li>
                );
              })}
              {frenados.length > 3 && <li className="tbh__more">y {frenados.length - 3} pasos más frenados</li>}
            </ul>
          )}
          <button type="button" className={`tbh__cfg${sel === 'configuracion' ? ' is-sel' : ''}`} onClick={() => select('configuracion')}>
            <span className={`tbh__cfg-dot${tutorialsDone === TUTORIALS.length ? ' is-ok' : ''}`} aria-hidden="true" />
            <span>Conexiones: <strong>{tutorialsDone} de {TUTORIALS.length}</strong> listas</span>
            <span className="tbh__go">Ver</span>
          </button>
          {/* Los contactos que brinda Genesis: se ven al tocar Reclamar y el pedido queda registrado. */}
          <Contactos demo={demo} />
          {(error || (claudeOk === false && !sel) || (!desktop() && !demo)) && (
            <div className="tb2__avisos">
              {error && <p className="ia__notice" role="status">{error}</p>}
              {claudeOk === false && !sel && <LoginClaude />}
              {!desktop() && !demo && (
                <p className="ia__notice">Los agentes trabajan con tu Claude desde la app de escritorio de Genesis. Acá podés ver tu avance y los tutoriales; para hablar con los agentes, abrí el campus desde la app.</p>
              )}
            </div>
          )}
        </div>
      </header>


      <div className={`tb2__stage${sel ? ' has-panel' : ''}`}>
        <AgentGalaxy states={states} selected={sel} onSelect={select} config={config} inset={sel && wide && !grande ? pw + pr + 16 : 0} head={headBox} working={working} />
        {sel && (grande || achicando) && wide && <button type="button" className={`tb2__dim${achicando ? ' is-out' : ''}`} aria-label="Achicar el chat" onClick={achicar} tabIndex={achicando ? -1 : 0} />}
        {lastSel && (
          <aside className="tb2__panel" aria-label={AGENT[lastSel].name} hidden={!sel}>
            <AgentPanel
              agent={lastSel}
              test={test}
              step={stepOf(lastSel)}
              conns={conns}
              tab={tab}
              setTab={setTab}
              onClose={() => { setSel(null); setGrande(false); setAchicando(false); }}
              grande={grande && wide}
              onGrande={wide ? () => (grande ? achicar() : agrandar()) : undefined}
              trabajando={Boolean(working[lastSel])}
              onStepSaved={loadSteps}
              onConnChange={loadConns}
              onGo={select}
              claudeOk={claudeOk}
              sinTests={!!tests && tests.length === 0}
              resumen={TUTORIALS.map((t) => {
                const paso = PASO_DE[t.id];
                return {
                  id: t.id,
                  titulo: CFG_LABEL[t.id] ?? t.title,
                  ok: hecho(t.id),
                  paso: paso ? `el paso ${pad(AGENT[paso].order)} · ${AGENT[paso].name}` : t.id === 'claude' ? 'al entrar al Test Builder' : null,
                  irA: paso ?? null,
                };
              })}
              chats={visited.map((id) => {
                const step = AGENT[id].order > 0;
                return (
                  <div key={`${id}:${step ? test?.id ?? 'sin-test' : 'general'}`} className="tbp__chatwrap" hidden={!(id === lastSel && tab === 'chat')}>
                    <AgentChat agent={id} test={step ? test : null} onStepSaved={loadSteps} active={id === lastSel && tab === 'chat' && Boolean(sel)}
                      pendientes={delPaso(id).frenan.map((x) => tutorial(x)?.title ?? x)}
                      header={delPaso(id).mostrar.length > 0 ? (
                        <ConfigTutorials key={delPaso(id).mostrar.join(',')} connections={conns} onChange={loadConns} ids={delPaso(id).mostrar} />
                      ) : null}
                      headerAbierto={delPaso(id).frenan.length > 0}
                      headerResumen={`${delPaso(id).frenan.length ? 'Para este paso, primero conectá' : 'Lo que hacés vos en este paso'}: ${delPaso(id).mostrar.map((x) => tutorial(x)?.title ?? x).join(' · ')}`}
                      footer={step && test ? <StepActions agent={id} step={stepOf(id)} onGo={select} onShow={setTab} /> : null} />
                  </div>
                );
              })}
            />
          </aside>
        )}
      </div>

      {/* La lista de pasos queda para teclado y lectores de pantalla; se ve solo al llegar con Tab. */}
      <section className="tb2__path tb2__path--a11y" aria-label="El camino">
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

/** Debajo del chat: los botones para seguir con el paso siguiente o ver lo que entregó el agente. */
function StepActions({ agent, step, onGo, onShow }: { agent: AgentId; step?: TbStep; onGo: (id: AgentId) => void; onShow: (t: Tab) => void }) {
  const after = PATH[PATH.findIndex((p) => p.id === agent) + 1];
  const st = step?.status ?? 'sin_empezar';
  const entrega = typeof step?.output?.entrega === 'string' && step.output.entrega;
  // El botón para pasar aparece recién cuando el paso quedó listo, con el aviso de que está todo guardado.
  if (st === 'listo') {
    return (
      <div className="tbp__actions tbp__listo">
        <p className="tbp__listo-txt"><span className="tbp__listo-ok" aria-hidden="true">✓</span>{after ? <>Este paso está listo. Todo quedó guardado y {AGENT[after.id].name} ya lo tiene.</> : <>Este paso está listo y todo quedó guardado.</>}</p>
        <div className="tbp__btns">
          {after && <button type="button" className="is-p" onClick={() => onGo(after.id)}>Pasar {toAgent(after.id)}</button>}
          {entrega && <button type="button" onClick={() => onShow('entrega')}>Ver la entrega</button>}
        </div>
      </div>
    );
  }
  // Mientras el paso sigue, la entrega y el paso están en las pestañas de arriba: el chat no pierde alto.
  return null;
}

function AgentPanel({
  agent, test, step, conns, tab, setTab, onClose, onGo, chats, resumen, claudeOk, sinTests, grande, onGrande, trabajando,
}: {
  claudeOk: boolean | null; sinTests: boolean; grande: boolean; onGrande?: () => void; trabajando: boolean;
  agent: AgentId; test: TbTest | null; step?: TbStep; conns: TbConnection[]; tab: Tab; setTab: (t: Tab) => void;
  onClose: () => void; onStepSaved: () => void; onConnChange: () => void; onGo: (id: AgentId) => void; chats: React.ReactNode;
  resumen: React.ComponentProps<typeof ResumenConexiones>['filas'];
}) {
  const a = AGENT[agent];
  const isStep = a.order > 0;
  const st = step?.status ?? 'sin_empezar';
  const entrega = typeof step?.output?.entrega === 'string' ? (step.output.entrega as string) : '';
  const tabs: { id: Tab; label: string }[] = agent === 'configuracion'
    ? [{ id: 'tutoriales', label: 'Lo conectado' }, { id: 'chat', label: 'Ayuda' }]
    : agent === 'analista'
      ? [{ id: 'chat', label: 'Chat' }, { id: 'tracker', label: 'Tracker' }, { id: 'paso', label: 'El paso' }]
    : agent === 'creativos' || agent === 'lanzador'
      ? [{ id: 'chat', label: 'Chat' }, { id: 'fabrica', label: 'Fábrica' }, { id: 'entrega', label: 'Entrega' }, { id: 'paso', label: 'El paso' }]
    : isStep
      ? [{ id: 'chat', label: 'Chat' }, { id: 'entrega', label: 'Entrega' }, { id: 'paso', label: 'El paso' }]
      : [{ id: 'chat', label: 'Chat' }];
  const conn = (c: ConnectionId) => conns.find((x) => x.provider === c)?.status;
  const label = isStep ? `Agente ${pad(a.order)} · ${a.name}` : a.name;

  return (
    <div className="tbp">
      <header className="tbp__head">
        <span className={`tbp__star${agent === 'configuracion' ? ' is-cfg' : st === 'listo' ? ' is-ok' : ''}`} aria-hidden="true" />
        <div className="tbp__titles">
          <span className="tbp__num">{label}</span>
          <h2 className="tbp__title">{QUESTION[agent]}</h2>
          <p className="tbp__tag">{isStep ? 'Con el contexto de Genesis AI y las clases del método' : a.tagline}</p>
        </div>
        {onGrande && (
          <button type="button" className="tbp__grow" onClick={onGrande} aria-label={grande ? 'Achicar el chat' : 'Agrandar el chat'} title={grande ? 'Achicar' : 'Agrandar'}>
            {grande ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /></svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
            )}
          </button>
        )}
        <button type="button" className="tbp__close" onClick={onClose} aria-label="Cerrar">×</button>
      </header>
      <div className="tbp__bar">
      {tabs.length > 1 && (
        <div className="tbp__tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
      )}
      {(isStep || a.needs.length > 0) && (
        <div className="tbp__chips">
          {trabajando && <span className="tbp__chip is-live"><span className="tb2__workdot" aria-hidden="true" />Trabajando ahora</span>}
          {isStep && !trabajando && <span className={`tbp__chip is-${st}`} title={st === 'esperando' && step?.waiting_for ? `Te espera: ${step.waiting_for}` : undefined}>{STATUS[st]}{st === 'esperando' && step?.waiting_for ? ` · Te espera: ${step.waiting_for}` : ''}</span>}
          {a.needs.map((n) => {
            if (n === 'claude') {
              if (claudeOk === null) return null;
              return <span key={n} className={`tbp__chip${claudeOk ? ' is-ok' : ' is-err'}`}>{claudeOk ? 'Claude conectado' : 'Falta iniciar sesión en Claude'}</span>;
            }
            const s = conn(n);
            return <span key={n} className={`tbp__chip${s === 'conectado' ? ' is-ok' : s === 'error' ? ' is-err' : ''}`}>{CONN[n]} {s === 'conectado' ? 'conectado' : s === 'error' ? 'con error' : 'sin configurar'}</span>;
          })}
        </div>
      )}
      </div>
      {claudeOk === false && tab === 'chat' && <div className="tbp__login"><LoginClaude /></div>}
      {isStep && !test && <p className="ia__notice tbp__pad">{sinTests ? 'Primero creá tu test arriba, en Arrancá tu primer test: ponele un nombre y tocá Crear test. Después trabajás acá con este agente.' : 'Elegí un test arriba para trabajar con este agente.'}</p>}
      <div className="tbp__body">
        {chats}
        {tab === 'tutoriales' && <ResumenConexiones filas={resumen} onIr={(id) => onGo(id as AgentId)} />}
        {tab === 'fabrica' && (agent === 'creativos' || agent === 'lanzador') && <FabricaView modo={agent} />}
        {tab === 'tracker' && (test ? <TrackerView test={test} refreshKey={step?.updated_at} /> : <p className="muted">Elegí un test para ver su tracker.</p>)}
        {tab === 'entrega' && (entrega ? <div className="tbp__doc"><Markdown text={entrega} /></div> : <p className="muted">Todavía no hay entrega. Cuando {a.name} guarde su trabajo, aparece acá.</p>)}
        {tab === 'paso' && (
          <div className="tbp__info">
            <h3>Qué hace</h3>
            <p>{a.tagline}</p>
            <h3>Lo que entrega</h3>
            <p>{a.delivers}</p>
            {a.yours.length > 0 && (<><h3>Lo que hacés vos</h3><ul>{a.yours.map((y) => <li key={y}>{y}</li>)}</ul></>)}
            {a.gate && (<><h3>Para pasar al siguiente</h3><p>{a.gate}</p></>)}
            {a.pending && (<><h3>Todavía no</h3><p className="muted">{a.pending}</p></>)}
          </div>
        )}
      </div>
    </div>
  );
}
