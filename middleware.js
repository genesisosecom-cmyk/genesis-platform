// La dirección de los anuncios (https://app.genesisecom.com/) reparte mitad y mitad entre las dos landings del low ticket.
// Sirve la página directo, sin redirigir: los parámetros del anuncio (utm, fbclid, ?t=) quedan en la dirección y la landing
// los lee de ahí. A cada persona le queda fija la que le tocó (cookie gz_landing; la misma que anota la landing si alguien
// entra por su link propio). Corre solo en "/".
// - Quien ya entró al campus (cookie gz_adentro, src/auth/AuthContext.tsx) y la app de escritorio siguen de largo al campus.
// - El admin y las demás direcciones del proyecto no se tocan.
// - Para probarlo en una vista previa: /?reparto=prueba
const DIRECCION = 'app.genesisecom.com';
const LANDINGS = ['checkout-completa', 'checkout-corta'];
const DIAS = 180;

export const config = { matcher: '/' };

const galleta = (texto, nombre) => new RegExp(`(?:^|;\\s*)${nombre}=([^;]*)`).exec(texto)?.[1] ?? '';

export default function middleware(request) {
  const url = new URL(request.url);
  const previa = process.env.VERCEL_ENV === 'preview' && url.searchParams.get('reparto') === 'prueba';
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '').split(':')[0];
  if (url.hostname !== DIRECCION && host !== DIRECCION && !previa) return undefined;
  const cookies = request.headers.get('cookie') ?? '';
  if (galleta(cookies, 'gz_adentro') || /Electron/.test(request.headers.get('user-agent') ?? '')) return undefined;

  const guardada = galleta(cookies, 'gz_landing');
  const landing = LANDINGS.includes(guardada) ? guardada : LANDINGS[crypto.getRandomValues(new Uint8Array(1))[0] % LANDINGS.length];
  const headers = new Headers({
    // Es lo que arma rewrite() de @vercel/functions: servir otra página sin cambiar la dirección.
    'x-middleware-rewrite': new URL(`/lp/${landing}.html`, url).toString(),
    // La misma dirección da dos páginas distintas: que nadie la guarde para otra persona.
    'Cache-Control': 'private, no-cache',
  });
  if (guardada !== landing) headers.append('Set-Cookie', `gz_landing=${landing}; Path=/; Max-Age=${DIAS * 86400}; SameSite=Lax; Secure`);
  return new Response(null, { headers });
}
