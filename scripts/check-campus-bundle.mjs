// Revisa que el build del campus no traiga código del admin ni de los paneles de SDR/closer.
// Uso: npm run build && npm run check:campus
// Cada marca es algo que solo usa el admin (rutas, tablas, funciones). Si aparece en el
// bundle del campus, alguien importó código del admin desde una pantalla del campus.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.argv[2] ?? 'dist', 'assets');
const MARKERS = [
  'reportes-ventas', 'panel-closer', 'panel-sdr',          // rutas del admin
  'crm_', 'funnel_overview',                               // funciones de la base del CRM
  'sales_calls', 'lead_launches', 'team_payouts', 'expenses', 'payments', // tablas del admin
  'meta-ads', 'vturb', '"fathom"', '"fathom_calls"',        // funciones edge del admin y sus tablas (con comillas: el
                                                           // filtro de los agentes nombra fathom_calls para taparlo)
];

const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
const hits = [];
for (const f of files) {
  const src = readFileSync(join(dir, f), 'utf8');
  for (const m of MARKERS) if (src.includes(m)) hits.push(`${f}: ${m}`);
}
if (hits.length) {
  console.error('El bundle del campus trae código del admin:\n  ' + hits.join('\n  '));
  process.exit(1);
}
console.log(`OK: ${files.length} archivos del campus sin código del admin.`);
