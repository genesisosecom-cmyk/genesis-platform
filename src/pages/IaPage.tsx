import { useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import { LockedPanel } from '../access/Locked';
import { canUse, UPGRADE_URL } from '../access/plan';
import GenesisWorkspace from '../genesis-ai/GenesisWorkspace';

/** Genesis AI: pantalla completa, con el cerebro como protagonista al entrar y de fondo al conversar. */
export default function IaPage() {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const { profile } = useAuth();
  if (!canUse(profile, 'ai')) {
    return (
      <LockedPanel
        title="Genesis AI es parte del Plan completo"
        text="Le preguntás lo tuyo y te contesta con el método y las fichas de Genesis. Tu plan ya incluye el Fast Roadmap y el Test Builder con sus 13 agentes."
        cta="Pasarme al Plan completo"
        href={UPGRADE_URL}
      />
    );
  }
  return <GenesisWorkspace />;
}
