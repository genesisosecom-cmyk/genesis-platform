import { useEffect } from 'react';
import GenesisWorkspace from '../genesis-ai/GenesisWorkspace';

/** Genesis AI: pantalla completa, con el cerebro como protagonista al entrar y de fondo al conversar. */
export default function IaPage() {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return <GenesisWorkspace />;
}
