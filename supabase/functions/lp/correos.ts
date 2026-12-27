// Mails de acceso del low ticket. Están escritos y conectados, pero APAGADOS: no sale ninguno hasta que
// el secret CORREOS_ACCESO valga "si". Se mandan por Resend, con un dominio propio verificado.
//
//   CORREOS_ACCESO   "si" para prenderlos. Cualquier otro valor (o vacío): apagados.
//   RESEND_API_KEY   clave de Resend con permiso para enviar.
//   CORREOS_DE       remitente, por ejemplo: Genesis <acceso@tudominio.com>
//   CORREOS_RESPONDER (opcional) a dónde llegan las respuestas.
const env = (k: string) => (Deno.env.get(k) ?? '').trim();

export type TipoCorreo = 'activar' | 'sumada' | 'clave';
export const correosPrendidos = () => env('CORREOS_ACCESO') === 'si' && Boolean(env('RESEND_API_KEY')) && Boolean(env('CORREOS_DE'));

type Pieza = { asunto: string; titulo: string; texto: string[]; boton: string; cierre: string };
const PIEZAS: Record<TipoCorreo, Pieza> = {
  // Pagó y todavía no creó su contraseña.
  activar: {
    asunto: 'Tu acceso a Genesis está listo',
    titulo: 'Activá tu acceso',
    texto: [
      'Tu pago ya está confirmado. Falta un paso: elegir tu contraseña.',
      'Después bajás la app desde tu computadora y arrancás con el Fast Roadmap. Las clases también las podés ver desde el celular.',
    ],
    boton: 'Elegir mi contraseña',
    cierre: 'Este link es tuyo: no lo compartas. Si ya creaste tu contraseña, entrá directo con tu mail.',
  },
  // Compró con el mail de una cuenta que ya existía.
  sumada: {
    asunto: 'Sumamos tu compra a tu cuenta de Genesis',
    titulo: 'Tu compra ya está en tu cuenta',
    texto: ['Ya tenías una cuenta con este mail, así que sumamos la compra ahí.', 'Entrá con tu mail y tu contraseña de siempre. Si no te la acordás, pedí una nueva desde el login.'],
    boton: 'Bajar la app',
    cierre: 'La app se instala en una computadora con Windows o Mac.',
  },
  clave: {
    asunto: 'Elegí una contraseña nueva para Genesis',
    titulo: 'Elegí tu contraseña nueva',
    texto: ['Alguien pidió cambiar la contraseña de tu cuenta. Si fuiste vos, tocá el botón y elegí una nueva.'],
    boton: 'Cambiar mi contraseña',
    cierre: 'El link sirve una sola vez y vence en poco tiempo. Si no lo pediste, no hace falta que hagas nada: tu contraseña sigue igual.',
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function armar(tipo: TipoCorreo, link: string) {
  const p = PIEZAS[tipo];
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.asunto)}</title></head>
<body style="margin:0;padding:0;background:#090705;color:#f3ece6;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#090705"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px"><tr><td>
<p style="margin:0 0 24px;font-size:12px;letter-spacing:5px;text-transform:uppercase;color:#f0641f">Genesis</p>
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.25;font-weight:400;color:#f3ece6">${esc(p.titulo)}</h1>
${p.texto.map((t) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.55;color:#f3ece6">${esc(t)}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${esc(link)}" style="display:block;padding:16px 20px;border-radius:12px;background:#f0641f;color:#140802;font-size:16px;font-weight:bold;text-align:center;text-decoration:none">${esc(p.boton)}</a></p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#a8a09a">Si el botón no abre, copiá este link en tu navegador:</p>
<p style="margin:0 0 24px;font-size:13px;line-height:1.5;word-break:break-all"><a href="${esc(link)}" style="color:#a8a09a">${esc(link)}</a></p>
<p style="margin:0;padding-top:16px;border-top:1px solid #2a2522;font-size:13px;line-height:1.5;color:#a8a09a">${esc(p.cierre)}</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [p.titulo, '', ...p.texto, '', `${p.boton}: ${link}`, '', p.cierre].join('\n');
  return { asunto: p.asunto, html, text };
}

/** Manda el mail. Devuelve el detalle para guardar: el id de Resend si salió, o por qué no. */
export async function enviar(tipo: TipoCorreo, para: string, link: string): Promise<{ ok: boolean; detalle: string }> {
  if (!correosPrendidos()) return { ok: false, detalle: 'apagados' };
  const { asunto, html, text } = armar(tipo, link);
  const responder = env('CORREOS_RESPONDER');
  try {
    const r = await fetch(`${env('RESEND_API_URL') || 'https://api.resend.com'}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('CORREOS_DE'), to: [para], subject: asunto, html, text, ...(responder ? { reply_to: responder } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, detalle: String(d?.id ?? '') } : { ok: false, detalle: `${r.status} ${String(d?.name ?? '')}`.trim() };
  } catch (e) {
    return { ok: false, detalle: e instanceof Error ? e.name : 'sin respuesta' };
  }
}
