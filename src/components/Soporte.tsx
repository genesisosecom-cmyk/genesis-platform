import { SOPORTE } from '../config';

/** Link para escribirle al equipo. Sin contacto cargado en src/config.ts no muestra nada. */
export default function Soporte({ antes, mensaje = 'Hola, necesito ayuda con mi acceso a Genesis.' }: { antes: string; mensaje?: string }) {
  const { whatsapp, mail } = SOPORTE;
  if (!whatsapp && !mail) return null;
  const href = whatsapp
    ? `https://wa.me/${whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(mensaje)}`
    : `mailto:${mail}?subject=${encodeURIComponent('Mi acceso a Genesis')}&body=${encodeURIComponent(mensaje)}`;
  return (
    <p className="muted">
      {antes}{' '}
      <a className="login__request" href={href} target="_blank" rel="noreferrer">
        {whatsapp ? 'Escribinos por WhatsApp' : `Escribinos a ${mail}`}
      </a>
      {whatsapp && <span className="soporte__num"> {whatsapp}</span>}
    </p>
  );
}
