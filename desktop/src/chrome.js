// Claude in Chrome como ayuda opcional, para los pasos que el alumno igual hace en una web (sacar la clave
// de ApiMart o ElevenLabs, buscar el dominio o la marca en el INPI).
//
// Es la extensión oficial de Anthropic en el Chrome del alumno, con su plan de Claude. La app solo la
// prende para el agente que la pide (--chrome) y le pone tres frenos:
// - Nunca en Meta, Facebook, Instagram ni Shopify: esas van por sus conectores oficiales (Meta prohíbe
//   automatizar su web).
// - Ningún sitio de bancos ni pagos: pagar y cargar tarjetas es del alumno.
// - Cada sitio nuevo lo aprueba el alumno en una ventana de la app.
// Las contraseñas, los códigos de verificación, aceptar términos y pagar los hace el alumno: la extensión
// además frena sola en inicios de sesión y captchas.

/** Prefijo de las herramientas de la extensión en Claude Code. */
export const PREFIJO = 'mcp__claude-in-chrome__';

const PROHIBIDOS = [
  /(^|\.)facebook\.com$/,
  /(^|\.)fb\.com$/,
  /(^|\.)instagram\.com$/,
  /(^|\.)meta\.com$/,
  /(^|\.)messenger\.com$/,
  /(^|\.)whatsapp\.com$/,
  /(^|\.)shopify\.com$/,
  /(^|\.)myshopify\.com$/,
  /(^|\.)paypal\.com$/,
  /(^|\.)mercadopago\.com(\.[a-z]{2})?$/,
  /(^|\.)stripe\.com$/,
  /(^|\.)afip\.gob\.ar$/,
  /(^|\.)arca\.gob\.ar$/,
];

/** Sitios que la app ya sabe que son para un paso de las conexiones (igual se aprueban la primera vez). */
export const SUGERIDOS = ['apimart.ai', 'elevenlabs.io', 'nic.ar', 'portaltramites.inpi.gob.ar', 'inpi.gob.ar'];

export function host(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

export const prohibido = (h) => !h || PROHIBIDOS.some((r) => r.test(h)) || /bank|banco/.test(h);

/** Herramientas de la extensión que no hacen falta y nunca se dan. */
const NUNCA = new Set(['javascript_tool', 'file_upload', 'upload_image']);

/**
 * El permiso de cada llamada a la extensión. `aprobarSitio(host)` muestra la ventana de la app y resuelve
 * true o false; lo aprobado vale para este pedido.
 */
export function permisos(aprobarSitio) {
  const aprobados = new Set();
  return async (nombre, input) => {
    if (!nombre.startsWith(PREFIJO)) return { behavior: 'deny', message: 'Esa herramienta no está permitida.' };
    const corto = nombre.slice(PREFIJO.length);
    if (NUNCA.has(corto)) return { behavior: 'deny', message: 'Esa herramienta de Chrome no está permitida en el campus.' };
    // Abrir un sitio: el alumno lo aprueba, y nunca Meta, Shopify, bancos o pagos.
    const url = input?.url ?? (corto === 'tabs_create_mcp' ? input?.url : undefined);
    if (url != null) {
      const h = host(url);
      if (prohibido(h)) return { behavior: 'deny', message: `No abro ${h ?? 'esa página'} desde acá: Meta y Shopify van por sus conectores, y pagos o bancos los hace el alumno.` };
      if (!aprobados.has(h)) {
        if (!(await aprobarSitio(h))) return { behavior: 'deny', message: `El alumno no aprobó abrir ${h}.`, interrupt: true };
        aprobados.add(h);
      }
    }
    return { behavior: 'allow', updatedInput: input };
  };
}
