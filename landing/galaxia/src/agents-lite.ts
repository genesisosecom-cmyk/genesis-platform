// Los 13 pasos del Test Builder, solo con lo que dibuja la galaxia (id, nombre y orden).
// Sale de src/testbuilder/agents.ts (rama claude/app-prueba): la landing no carga las instrucciones de los agentes.
export type AgentId =
  | 'genesis' | 'configuracion'
  | 'buscador' | 'validador' | 'investigador' | 'cotizacion' | 'fiscal' | 'oferta'
  | 'marca' | 'tienda' | 'meta' | 'estratega' | 'creativos' | 'lanzador' | 'analista';
export type StepStatus = 'sin_empezar' | 'trabajando' | 'esperando' | 'listo';
type Lite = { id: AgentId; name: string; order: number };
const AGENTS: Lite[] = [
  { id: 'genesis', name: 'Genesis AI', order: 0 },
  { id: 'configuracion', name: 'Configuración', order: 0 },
  { id: 'buscador', name: 'Buscador de producto', order: 1 },
  { id: 'validador', name: 'Validador', order: 2 },
  { id: 'investigador', name: 'Investigador', order: 3 },
  { id: 'cotizacion', name: 'Cotización', order: 4 },
  { id: 'fiscal', name: 'Setup fiscal', order: 5 },
  { id: 'oferta', name: 'Oferta', order: 6 },
  { id: 'marca', name: 'Marca', order: 7 },
  { id: 'tienda', name: 'Tienda', order: 8 },
  { id: 'meta', name: 'Meta y píxel', order: 9 },
  { id: 'estratega', name: 'Estratega', order: 10 },
  { id: 'creativos', name: 'Creativos', order: 11 },
  { id: 'lanzador', name: 'Lanzador', order: 12 },
  { id: 'analista', name: 'Analista', order: 13 },
];
export const PATH = AGENTS.filter((a) => a.order > 0).sort((a, b) => a.order - b.order);
