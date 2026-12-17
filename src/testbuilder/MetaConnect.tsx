import { useEffect, useState } from 'react';
import { metaAccounts } from './meta';
import { desktopHasToken, metaClient, type MetaClient, type MetaInfo } from './metaClient';

/**
 * Pegar el token del usuario del sistema y elegir la cuenta publicitaria. El token se guarda
 * cifrado en el campus (función meta-alumno) y esta página nunca lo vuelve a ver. Si la función
 * todavía no está publicada, se guarda cifrado en la app de escritorio, como antes.
 */
export default function MetaConnect({ onVerified }: { onVerified: (detail: Record<string, unknown> | null) => Promise<void> }) {
  const [m, setM] = useState<MetaClient | null | undefined>(undefined);
  const [st, setSt] = useState<MetaInfo | null>(null);
  const [token, setToken] = useState('');
  const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string; account_status: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [enCompu, setEnCompu] = useState(false);

  useEffect(() => {
    metaClient().then(async (c) => {
      setM(c);
      if (!c) return;
      const s = await c.status();
      setSt(s);
      // Tenía el token en la compu (versión anterior): hay que pegarlo una vez más para pasarlo al campus.
      if (c.where === 'campus' && !s.connected) setEnCompu(await desktopHasToken());
    }).catch((e) => { setM(null); setMsg(e instanceof Error ? e.message : String(e)); });
  }, []);
  useEffect(() => {
    if (st?.connected) metaAccounts().then(setAccounts).catch((e) => setMsg(e instanceof Error ? e.message : String(e)));
  }, [st?.connected]);

  if (m === undefined) return <p className="muted">Revisando la conexión con Meta…</p>;
  if (!m) return <p className="tbt__pending">{msg || 'Meta todavía no se puede conectar desde acá. Abrí el campus desde la app de escritorio de Genesis (versión nueva).'}</p>;

  const donde = m.where === 'campus' ? 'cifrado en el campus' : 'cifrado en esta compu';

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try { await fn(); } catch (e) { setMsg(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)); } finally { setBusy(false); }
  };

  const save = () => run(async () => {
    const next = await m.saveToken(token.trim());
    setToken('');
    setSt(next);
    setEnCompu(false);
    setMsg(`Token guardado ${donde}. Meta lo reconoce como ${next.user?.name ?? 'tu usuario del sistema'}.`);
  });
  const pick = (id: string) => run(async () => {
    // Comprueba que el token sigue sirviendo para esa cuenta y toma de ahí el nombre y la moneda.
    let acc: { name?: string; currency?: string };
    try {
      acc = (await m.get(id, { fields: 'name,currency' })) as { name?: string; currency?: string };
    } catch (e) {
      await onVerified(null);
      throw e;
    }
    const next = await m.setAdAccount(id);
    setSt(next);
    await onVerified({ cuenta: id, cuenta_nombre: acc.name ?? null, moneda: acc.currency ?? null, usuario: next.user?.name ?? null, guardado: m.where });
    setMsg('Listo: Meta conectado con esa cuenta publicitaria.');
  });
  const clear = () => run(async () => {
    const aviso = m.where === 'campus'
      ? '¿Borrar el token de Meta del campus? Los agentes dejan de leer tu cuenta hasta que lo vuelvas a pegar.'
      : '¿Borrar el token de Meta de esta compu? Los agentes dejan de leer tu cuenta hasta que lo vuelvas a pegar.';
    if (!window.confirm(aviso)) return;
    setSt(await m.clear());
    setAccounts(null);
    await onVerified(null);
  });

  return (
    <div className="tbm">
      {enCompu && <p className="tbt__pending">Tu token estaba guardado en la app de escritorio. Ahora se guarda cifrado en el campus: pegalo una vez más acá y después lo podés borrar de la compu.</p>}
      {!st?.connected ? (
        <form className="tbm__row" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input className="field" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Pegá acá el token del usuario del sistema" aria-label="Token de Meta" />
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || token.trim().length < 40}>{busy ? 'Comprobando…' : 'Guardar'}</button>
        </form>
      ) : (
        <>
          <p className="tbm__ok">Conectado como <strong>{st.user?.name ?? 'usuario del sistema'}</strong>. El token está guardado {donde}.</p>
          {st.error && <p className="tbt__pending">Meta dejó de aceptar el token: {st.error} Generá uno nuevo y pegalo de nuevo.</p>}
          {accounts && (
            <label className="tbm__row">
              <span className="muted">Cuenta publicitaria</span>
              <select className="field" value={st.adAccount ?? ''} onChange={(e) => e.target.value && void pick(e.target.value)} disabled={busy}>
                <option value="">Elegí la cuenta</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}{a.account_status !== 1 ? ' · no activa' : ''}</option>)}
              </select>
            </label>
          )}
          {st.adAccount && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void pick(st.adAccount!)} disabled={busy}>Verificar la conexión</button>
          )}
          {accounts && !accounts.length && <p className="tbt__pending">El usuario del sistema no tiene ninguna cuenta publicitaria asignada. Asignásela en tu Business Manager.</p>}
          <button type="button" className="link-btn" onClick={() => void clear()} disabled={busy}>{m.where === 'campus' ? 'Borrar el token del campus' : 'Borrar el token de esta compu'}</button>
        </>
      )}
      {msg && <p className="tbt__msg" role="status">{msg}</p>}
    </div>
  );
}
