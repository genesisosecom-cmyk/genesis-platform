// Mails de acceso del low ticket. Se mandan por Resend, con un dominio propio verificado. No sale ninguno hasta que
// CORREOS_ACCESO valga "si".
//
//   RESEND_API_KEY   (secret) clave de Resend con permiso para enviar.
// Lo demás no es secreto y va en private.lp_config; un secret con el mismo nombre le gana:
//   CORREOS_ACCESO   "si" para prenderlos. Cualquier otro valor (o vacío): apagados.
//   CORREOS_DE       remitente, por ejemplo: Genesis <acceso@tudominio.com>
//   CORREOS_RESPONDER (opcional) a dónde llegan las respuestas.
let guardada: Record<string, string> = {};
/** Los valores de private.lp_config. Los carga index.ts. */
export const configurar = (c: Record<string, string>) => void (guardada = c);
const env = (k: string) => (Deno.env.get(k) ?? '').trim() || (k.startsWith('CORREOS_') ? (guardada[k] ?? '').trim() : '');
export const remitente = () => env('CORREOS_DE');

export type TipoCorreo = 'activar' | 'sumada' | 'clave';
export const correosPrendidos = () => env('CORREOS_ACCESO') === 'si' && Boolean(env('RESEND_API_KEY')) && Boolean(env('CORREOS_DE'));

type Pieza = { asunto: string; previa: string; titulo: string; texto: string[]; boton: string; cierre: string[] };
// La dirección para escribir a mano en la computadora, por si ahí no tiene su mail abierto.
const A_MANO = 'app.genesisecom.com/descargar';
// El mismo WhatsApp que SOPORTE en src/config.ts.
const WHATSAPP = { numero: '+54 9 2267 63-7954', link: 'https://wa.me/5492267637954?text=' + encodeURIComponent('Hola, compré Genesis y necesito una mano para bajar la app.') };

const PIEZAS: Record<TipoCorreo, Pieza> = {
  // Sale apenas paga. Sirve igual si ya eligió su contraseña en el celular o si cerró todo antes.
  activar: {
    asunto: 'Abrí este mail en tu computadora',
    previa: 'Es el último paso para bajar la app de Genesis.',
    titulo: 'Seguí desde tu computadora',
    texto: [
      'Soy Manu. Tu pago ya está confirmado y te falta un solo paso: bajar la app.',
      'La app se instala en una computadora con Windows o Mac, no en el celular. Abrí este mail ahí y tocá el botón.',
      'Entrás con este mail y tu contraseña. Si todavía no la elegiste, la elegís en ese momento.',
    ],
    boton: 'Bajar la app en mi compu',
    cierre: [`¿En la compu no tenés tu mail? Abrí el navegador y escribí ${A_MANO}`, 'Este link es solo tuyo, no lo compartas.'],
  },
  // Compró con el mail de una cuenta que ya existía.
  sumada: {
    asunto: 'Abrí este mail en tu computadora',
    previa: 'Sumé tu compra a la cuenta que ya tenías.',
    titulo: 'Tu compra ya está en tu cuenta',
    texto: [
      'Soy Manu. Ya tenías una cuenta con este mail, así que sumé la compra ahí. Entrás con tu contraseña de siempre.',
      'La app se instala en una computadora con Windows o Mac, no en el celular. Abrí este mail ahí y tocá el botón. Si ya la tenés abierta, cerrala y volvé a abrirla.',
    ],
    boton: 'Bajar la app en mi compu',
    cierre: [`¿En la compu no tenés tu mail? Abrí el navegador y escribí ${A_MANO}`, '¿No te acordás la contraseña? Pedí una nueva donde dice "¿La olvidaste?".'],
  },
  clave: {
    asunto: 'Elegí una contraseña nueva para Genesis',
    previa: 'El link vence en poco tiempo.',
    titulo: 'Elegí tu contraseña nueva',
    texto: ['Alguien pidió cambiar la contraseña de tu cuenta. Si fuiste vos, tocá el botón y elegí una nueva.'],
    boton: 'Cambiar mi contraseña',
    cierre: ['El link sirve una sola vez y vence en poco tiempo. Si no lo pediste, no hagas nada: tu contraseña sigue igual.'],
  },
};

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function armar(tipo: TipoCorreo, link: string) {
  const p = PIEZAS[tipo];
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(p.asunto)}</title></head>
<body style="margin:0;padding:0;background:#090705;color:#f3ece6;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${esc(p.previa)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#090705"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px"><tr><td>
<p style="margin:0 0 24px;font-size:12px;letter-spacing:5px;text-transform:uppercase;color:#f0641f">Genesis</p>
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.25;font-weight:400;color:#f3ece6">${esc(p.titulo)}</h1>
${p.texto.map((t) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.55;color:#f3ece6">${esc(t)}</p>`).join('\n')}
<p style="margin:24px 0"><a href="${esc(link)}" style="display:block;padding:16px 20px;border-radius:12px;background:#f0641f;color:#140802;font-size:16px;font-weight:bold;text-align:center;text-decoration:none">${esc(p.boton)}</a></p>
<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#a8a09a">Si el botón no abre, copiá este link en tu navegador:</p>
<p style="margin:0 0 24px;font-size:13px;line-height:1.5;word-break:break-all"><a href="${esc(link)}" style="color:#a8a09a">${esc(link)}</a></p>
${p.cierre.map((t, i) => `<p style="margin:0 0 12px;${i ? '' : 'padding-top:16px;border-top:1px solid #2a2522;'}font-size:14px;line-height:1.5;color:#a8a09a">${esc(t)}</p>`).join('\n')}
<p style="margin:0;font-size:14px;line-height:1.5;color:#a8a09a">¿Te trabaste? <a href="${esc(WHATSAPP.link)}" style="color:#f0641f">Escribinos por WhatsApp</a>, ${WHATSAPP.numero}</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [p.titulo, '', ...p.texto, '', `${p.boton}: ${link}`, '', ...p.cierre, `¿Te trabaste? Escribinos por WhatsApp: ${WHATSAPP.numero}`].join('\n');
  return { asunto: p.asunto, html, text };
}

/** Manda el mail. Devuelve el detalle para guardar: el id de Resend si salió, o por qué no. */
export async function enviar(tipo: TipoCorreo, para: string, link: string, clave: string | null = null): Promise<{ ok: boolean; detalle: string }> {
  if (!correosPrendidos()) return { ok: false, detalle: 'apagados' };
  const { asunto, html, text } = armar(tipo, link);
  const responder = env('CORREOS_RESPONDER');
  try {
    const r = await fetch(`${env('RESEND_API_URL') || 'https://api.resend.com'}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json', ...(clave ? { 'Idempotency-Key': clave } : {}) },
      body: JSON.stringify({ from: env('CORREOS_DE'), to: [para], subject: asunto, html, text, ...(responder ? { reply_to: responder } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json().catch(() => ({}));
    return r.ok ? { ok: true, detalle: String(d?.id ?? '') } : { ok: false, detalle: `${r.status} ${String(d?.name ?? '')}`.trim() };
  } catch (e) {
    return { ok: false, detalle: e instanceof Error ? e.name : 'sin respuesta' };
  }
}
