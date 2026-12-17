import { useEffect, useState } from 'react';
import { desktopMeta, type MetaStatus } from './desktop';
import { metaAccounts } from './meta';

/**
 * Pegar el token del usuario del sistema y elegir la cuenta publicitaria. El token va directo a la
 * app de escritorio, que lo guarda cifrado en la compu del alumno: no se guarda en el campus.
 */
export default function MetaConnect({ onVerified }: { onVerified: (detail: Record<string, unknown> | null) => Promise<void> }) {
  const m = desktopMeta();
  const [st, setSt] = useState<MetaStatus | null>(null);
  const [token, setToken] = useState('');
  const [accounts, setAccounts] = useState<{ id: string; name: string; currency: string; account_status: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => { m?.status().then(setSt).catch(() => {}); }, [m]);
  useEffect(() => {
    if (st?.connected) metaAccounts().then(setAccounts).catch((e) => setMsg(e instanceof Error ? e.message : String(e)));
  }, [st?.connected]);

  if (!m) return <p className="tbt__pending">Para conectar Meta, abrí el campus desde la app de escritorio de Genesis (versión nueva). El token se guarda en tu compu, no en el campus.</p>;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try { await fn(); } catch (e) { setMsg(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)); } finally { setBusy(false); }
  };

  const save = () => run(async () => {
    const next = await m.saveToken(token.trim());
    setToken('');
    setSt(next);
    setMsg(`Token guardado. Meta lo reconoce como ${next.user?.name ?? 'tu usuario del sistema'}.`);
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
    await onVerified({ cuenta: id, cuenta_nombre: acc.name ?? null, moneda: acc.currency ?? null, usuario: next.user?.name ?? null });
    setMsg('Listo: Meta conectado con esa cuenta publicitaria.');
  });
  const clear = () => run(async () => {
    if (!window.confirm('¿Borrar el token de Meta de esta compu? Los agentes dejan de leer tu cuenta hasta que lo vuelvas a pegar.')) return;
    setSt(await m.clear());
    setAccounts(null);
    await onVerified(null);
  });

  return (
    <div className="tbm">
      {!st?.connected ? (
        <form className="tbm__row" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input className="field" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Pegá acá el token del usuario del sistema" aria-label="Token de Meta" />
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || token.trim().length < 40}>{busy ? 'Comprobando…' : 'Guardar'}</button>
        </form>
      ) : (
        <>
          <p className="tbm__ok">Conectado como <strong>{st.user?.name ?? 'usuario del sistema'}</strong>. El token está guardado en esta compu.</p>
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
          <button type="button" className="link-btn" onClick={() => void clear()} disabled={busy}>Borrar el token de esta compu</button>
        </>
      )}
      {msg && <p className="tbt__msg" role="status">{msg}</p>}
    </div>
  );
}
