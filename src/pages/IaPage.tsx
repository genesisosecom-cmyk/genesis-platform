import { useEffect } from 'react';
import { useAuth } from '../auth/AuthContext';
import Mejorar from '../access/Mejorar';
import { canUse } from '../access/plan';
import GenesisWorkspace from '../genesis-ai/GenesisWorkspace';

/** Genesis AI: pantalla completa, con el cerebro como protagonista al entrar y de fondo al conversar. */
export default function IaPage() {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const { profile } = useAuth();
  if (!canUse(profile, 'ai')) {
    return <Mejorar titulo="Genesis AI es parte del Plan completo" />;
  }
  return <GenesisWorkspace />;
}
