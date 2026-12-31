// RAMA TEMPORAL, SOLO PARA MIRAR: cuentas y cobros inventados, sin tocar la base ni Whop. No mergear.
import React, { useMemo, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from './auth/AuthContext';
import { ProgressProvider } from './progress/ProgressContext';
import { ContentProvider } from './content/ContentContext';
import type { Profile } from './lib/types';

const q = new URLSearchParams(location.search);
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PLANES = { base: 'USD 49', pro: 'USD 78', mentoria: 'Mentoría', equipo: 'Equipo' } as const;
const COBROS = { diferencia: 'Diferencia', rechazada: 'Tarjeta rechazada', checkout: 'Plan entero', termina: 'Ya canceló la de 49' } as const;
const RUTAS = { '/ia': 'Genesis AI', '/anuncios': 'Anuncios', '/test-builder': 'Test Builder', '/avance': 'Tu avance' } as const;

function simular() {
  const cobro = q.get('cobro') ?? 'diferencia';
  const renueva = new Date(Date.now() + 20 * 86400_000).toISOString();
  const dif = { modo: 'diferencia', tope: 29, precio: 78, renueva, ultimo: null as string | null, ultimo_at: null as string | null };
  let pagoAt = 0;
  const real = window.fetch.bind(window);
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (input, init) => {
    const u = String(input instanceof Request ? input.url : input);
    if (!u.includes('/functions/v1') && !u.includes('/rest/v1') && !u.includes('/auth/v1')) return real(input, init);
    if (!u.includes('/lp/mejorar')) return json([]);
    await espera(500);
    if (cobro === 'checkout' || cobro === 'termina') return json({ modo: 'checkout', precio: 78, url: '/?whop=1', otra: cobro === 'termina' ? 'termina' : 'sigue', renueva });
    if (init?.method === 'POST') { pagoAt = Date.now(); return json({ modo: 'pendiente' }); }
    if (!pagoAt) return json(dif);
    if (Date.now() - pagoAt < 4000) return json({ modo: 'pendiente' });
    if (cobro === 'rechazada') return json({ ...dif, ultimo: 'failed', ultimo_at: new Date(pagoAt).toISOString() });
    return json({ modo: 'listo' });
  };
}

function Campus({ App }: { App: React.ComponentType }) {
  const [plan, setPlan] = useState(q.get('plan') ?? 'base');
  const value = useMemo(() => {
    const equipo = plan === 'equipo';
    const profile = {
      id: '00000000-0000-4000-8000-000000000001', email: 'alumno@ejemplo.com', full_name: 'Alumno Ejemplo', active: true, must_change_password: false,
      role: equipo ? 'superadmin' : 'member', plan: plan === 'base' || plan === 'pro' ? plan : null, modules_restricted: plan === 'base' || plan === 'pro',
    } as unknown as Profile;
    const nada = async () => undefined;
    return {
      loading: false, session: { user: { id: profile.id, email: profile.email }, access_token: 'x' } as never, profile, isAdmin: equipo, rep: null, isSdr: false, isCloser: false,
      isSetter: false, isTeamOnly: false, sinRespuesta: false, refreshProfile: () => { if (q.get('cobro') !== 'checkout') window.setTimeout(() => setPlan('pro'), 1500); }, login: nada, logout: nada, sendPasswordReset: nada,
    };
  }, [plan]);
  return (
    <AuthContext.Provider value={value}>
      <ContentProvider><ProgressProvider><MemoryRouter initialEntries={[q.get('ruta') ?? '/ia']}><App /></MemoryRouter></ProgressProvider></ContentProvider>
    </AuthContext.Provider>
  );
}

function Grupo<T extends string>({ de, valor, poner }: { de: Record<T, string>; valor: T; poner: (v: T) => void }) {
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>
      {(Object.keys(de) as T[]).map((k) => (
        <button key={k} type="button" onClick={() => poner(k)} aria-pressed={k === valor} style={{ padding: '7px 12px', borderRadius: 999, border: '1px solid rgba(255,255,255,.14)', background: k === valor ? '#f3ece6' : 'transparent', color: k === valor ? '#140802' : '#d8cfc8', font: '500 13px system-ui' }}>{de[k]}</button>
      ))}
    </span>
  );
}
function Mirador() {
  const [plan, setPlan] = useState<keyof typeof PLANES>('base');
  const [cobro, setCobro] = useState<keyof typeof COBROS>('diferencia');
  const [ruta, setRuta] = useState<keyof typeof RUTAS>('/ia');
  const [tam, setTam] = useState<'compu' | 'celular'>(window.innerWidth < 700 ? 'celular' : 'compu');
  const src = `/?marco=1&plan=${plan}&cobro=${cobro}&ruta=${encodeURIComponent(ruta)}`;
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#15110e' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', padding: '10px 14px', alignItems: 'center', font: '13px system-ui', color: '#a8a09a' }}>
        <strong style={{ color: '#f3ece6' }}>Vista previa · nada de esto cobra</strong>
        <Grupo de={PLANES} valor={plan} poner={setPlan} />
        <Grupo de={RUTAS} valor={ruta} poner={setRuta} />
        {plan === 'base' && <Grupo de={COBROS} valor={cobro} poner={setCobro} />}
        <Grupo de={{ compu: 'Compu', celular: 'Angosta' }} valor={tam} poner={setTam} />
      </div>
      <iframe key={src} title="App" src={src} style={{ flex: 1, minHeight: 'calc(100vh - 60px)', width: tam === 'celular' ? 'min(390px, 100%)' : '100%', margin: '0 auto', border: 0, background: '#090705' }} />
    </div>
  );
}

async function abrir() {
  const raiz = ReactDOM.createRoot(document.getElementById('root')!);
  if (q.get('whop')) return raiz.render(<p style={{ padding: 32, font: '16px system-ui' }}>Acá se abre el pago de Whop por USD 78. En la vista previa no cobra nada.</p>);
  if (q.get('navegador')) { const { default: Web } = await import('./entrada-web'); simular(); return raiz.render(<Campus App={Web} />); }
  if (!q.get('marco')) return raiz.render(<Mirador />);
  simular();
  if (q.get('plegada')) localStorage.setItem('genesis-barra-plegada', '1'); else localStorage.removeItem('genesis-barra-plegada');
  const { default: App } = await import('./entrada-app');
  raiz.render(<Campus App={App} />);
}
void abrir();
export {};
