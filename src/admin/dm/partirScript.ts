/**
 * Un script pegado entero → pasos. Corta en los renglones en blanco y en los que empiezan numerados ("1.", "Paso 2:").
 * El primer renglón es el nombre si es corto o viene numerado; si no, el nombre sale de las primeras palabras.
 */
export function partirScript(t: string): { titulo: string; texto: string }[] {
  const NUM = /^\s*(?:paso\s+)?\d{1,2}\s*[.):-]\s*/i;
  const bloques: string[][] = [];
  let actual: string[] = [];
  const cerrar = () => { if (actual.length) bloques.push(actual); actual = []; };
  for (const r of t.replace(/\r/g, '').split('\n')) {
    if (!r.trim()) cerrar();
    else { if (NUM.test(r)) cerrar(); actual.push(r.trim()); }
  }
  cerrar();
  // Un título solo (corto, sin signos de cierre) va con el bloque que sigue.
  const juntos: string[][] = [];
  for (const b of bloques) {
    const previo = juntos.at(-1);
    if (previo?.length === 1 && previo[0].length <= 60 && !/[?.!…]$/.test(previo[0]) && !NUM.test(b[0])) previo.push(...b); else juntos.push([...b]);
  }
  return juntos.slice(0, 25).map((b, i) => {
    const primero = b[0].replace(NUM, '').replace(/:$/, '').trim();
    if (b.length > 1 && primero && primero.length <= 80) return { titulo: primero, texto: b.slice(1).join('\n') };
    const texto = [primero, ...b.slice(1)].join('\n');
    const palabras = primero.split(/\s+/);
    return { titulo: palabras.length > 6 ? `${palabras.slice(0, 6).join(' ')}…` : primero || `Paso ${i + 1}`, texto };
  });
}
