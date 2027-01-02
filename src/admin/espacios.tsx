// Los cinco espacios del admin y el menú de cada uno. Pedido de Santi (29/12/2026): se entra desde una vista
// inicial con los cinco y, adentro de uno, se ve solo su menú (nada de webinar mezclado con orgánico).
// Para sumar una pantalla: su ruta va en AdminApp y su entrada (o pestaña) va acá.
import { useEffect, useState, type ComponentType, type SVGProps } from 'react';
import type { Funnel } from '../lib/types';
import {
  Bars, Book, Calendar, Chart, Chat, Checklist, Coins, Doc, Folder, Home, Layers, Magnet, Play, Rocket, Sliders, Target, Team, Trend, Trophy, User, UserCheck, Vault, Wallet,
} from '../components/Icons';
import { fetchClients } from './api';
import { clientActivity, fetchActivityInputs, needsAttention } from './activity';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
export type EspacioId = 'negocio' | 'webinar' | 'organico' | 'low-ticket' | 'alumnos';

export interface Pestana {
  to: string;
  label: string;
  /** Solo coincide la ruta exacta (para las que tienen pestañas colgando de la misma dirección). */
  end?: boolean;
  /** En Negocio: la pantalla cambia según el funnel, así que lleva el selector arriba. */
  funnel?: boolean;
}
export interface Entrada extends Pestana {
  icon: Icon;
  /** Nombre para la barra de abajo del celular, si el largo no entra. */
  corto?: string;
  tabs?: Pestana[];
  /** Fichas que se abren desde esta entrada pero viven en otra dirección (se comparten entre espacios). */
  fichas?: string[];
  /** Aviso con número (clientes sin entrar al campus). */
  badge?: 'inactivos';
}
export interface Espacio {
  id: EspacioId;
  nombre: string;
  /** Qué pregunta responde: se lee en la vista inicial. */
  para: string;
  icon: Icon;
  /** Tipos de funnel que le pertenecen. Sin esto, mira todo. */
  kinds?: Funnel['kind'][];
  /** Cómo se llama el ciclo en este espacio. */
  ciclo?: string;
  menu: Entrada[];
}

/** Leads, Agendas y Ventas son las mismas pantallas en Webinar y Orgánico, cada una con los datos de su funnel. */
const ventas = (base: string): Entrada => ({
  to: `${base}/ventas`, label: 'Ventas', icon: Trend,
  tabs: [{ to: `${base}/ventas`, label: 'Ventas' }, { to: `${base}/reportes-ventas`, label: 'Reportes' }],
});

export const ESPACIOS: Espacio[] = [
  {
    id: 'negocio', nombre: 'Negocio', para: 'Cuánto entró, quién debe algo y qué hay pendiente', icon: Chart,
    menu: [
      {
        to: '/admin/resumen', label: 'Resumen', icon: Home,
        tabs: [
          { to: '/admin/resumen', label: 'Todo el negocio', end: true },
          { to: '/admin/resumen/funnels', label: 'Por funnel' },
          { to: '/admin/resumen/ventas', label: 'Ventas', funnel: true },
        ],
      },
      { to: '/admin/tareas', label: 'Tareas', icon: Checklist, funnel: true },
      { to: '/admin/personas', label: 'Personas', icon: UserCheck },
      { to: '/admin/finanzas', label: 'Finanzas', icon: Coins },
      {
        to: '/admin/llamadas', label: 'Llamadas', icon: Play,
        tabs: [{ to: '/admin/llamadas', label: 'Grabaciones' }, { to: '/admin/objeciones', label: 'Objeciones' }],
      },
      {
        to: '/admin/equipo', label: 'Equipo', icon: Team,
        tabs: [
          { to: '/admin/equipo', label: 'Integrantes', funnel: true },
          { to: '/admin/panel-sdr', label: 'Vista SDR', funnel: true },
          { to: '/admin/panel-closer', label: 'Vista closer', funnel: true },
        ],
      },
      { to: '/admin/sops', label: 'SOPs', icon: Folder },
      {
        to: '/admin/crm', label: 'Configuración', icon: Sliders,
        tabs: [{ to: '/admin/crm', label: 'CRM', funnel: true }, { to: '/admin/seguridad-ia', label: 'Seguridad de la IA' }],
      },
    ],
  },
  {
    id: 'webinar', nombre: 'Webinar', para: 'Cómo viene la clase: anuncios, registros, asistencia y ventas', icon: Play, kinds: ['webinar'], ciclo: 'Clase',
    menu: [
      { to: '/admin/webinar', label: 'Inicio', icon: Home, end: true },
      { to: '/admin/metricas', label: 'Métricas', icon: Bars },
      {
        to: '/admin/webinar/leads', label: 'Leads', icon: Target, fichas: ['/admin/leads/'],
        tabs: [{ to: '/admin/webinar/leads', label: 'Leads' }, { to: '/admin/asistencia', label: 'Asistencia' }],
      },
      { to: '/admin/webinar/agendas', label: 'Agendas', icon: Calendar },
      ventas('/admin/webinar'),
    ],
  },
  {
    id: 'organico', nombre: 'Orgánico', para: 'Qué sale, qué funcionó y qué conversaciones y ventas trajo', icon: Layers, kinds: ['evergreen', 'otro'], ciclo: 'Ciclo',
    menu: [
      { to: '/admin/organico', label: 'Inicio', icon: Home, end: true },
      { to: '/admin/piezas', label: 'Contenido', icon: Layers },
      { to: '/admin/organico/lead-magnets', label: 'Lead magnets', corto: 'Magnets', icon: Magnet },
      {
        to: '/admin/organico/dm', label: 'Dm Instagram', corto: 'Dm', icon: Chat,
        tabs: [
          { to: '/admin/organico/dm', label: 'Chats', end: true },
          { to: '/admin/organico/dm/metricas', label: 'Métricas' },
          { to: '/admin/organico/dm/analisis', label: 'Análisis' },
          { to: '/admin/organico/dm/script', label: 'Script' },
        ],
      },
      {
        to: '/admin/organico/whatsapp', label: 'WhatsApp', corto: 'WhatsApp', icon: Chat,
        tabs: [
          { to: '/admin/organico/whatsapp', label: 'Chats', end: true },
          { to: '/admin/organico/whatsapp/metricas', label: 'Métricas' },
          { to: '/admin/organico/whatsapp/analisis', label: 'Análisis' },
          { to: '/admin/organico/whatsapp/script', label: 'Script' },
        ],
      },
      { to: '/admin/organico/leads', label: 'Leads', icon: Target, fichas: ['/admin/leads/'] },
      { to: '/admin/organico/agendas', label: 'Agendas', icon: Calendar },
      ventas('/admin/organico'),
    ],
  },
  {
    id: 'low-ticket', nombre: 'Low ticket', para: 'Qué anuncio y qué landing venden, quién compró y quién usa la app', icon: Rocket,
    menu: [
      { to: '/admin/low-ticket', label: 'Inicio', icon: Home, end: true },
      { to: '/admin/low-ticket/anuncios', label: 'Anuncios', icon: Target },
      { to: '/admin/landings', label: 'Landings', icon: Doc },
      { to: '/admin/low-ticket/compradores', label: 'Compradores', corto: 'Compras', icon: UserCheck, fichas: ['/admin/personas/'] },
      { to: '/admin/low-ticket/uso', label: 'Uso de la app', corto: 'Uso', icon: Bars },
    ],
  },
  {
    id: 'alumnos', nombre: 'Alumnos', para: 'Quién entró, quién se trabó, quién debe una cuota y qué clases hay', icon: Book,
    menu: [
      { to: '/admin/resumen-mentoria', label: 'Resumen', icon: Home },
      { to: '/admin/clientes', label: 'Clientes y pagos', corto: 'Clientes', icon: Wallet, badge: 'inactivos' },
      { to: '/admin/onboarding', label: 'Onboarding', icon: Rocket },
      { to: '/admin/usuarios', label: 'Accesos', icon: User },
      { to: '/admin/testimonios', label: 'Wins', icon: Trophy },
      {
        to: '/admin/contenido', label: 'Clases', icon: Book,
        tabs: [{ to: '/admin/contenido', label: 'Módulos' }, { to: '/admin/herramientas', label: 'Herramientas' }, { to: '/admin/agenda', label: 'En vivo' }],
      },
      {
        to: '/admin/test-builder', label: 'Test Builder', icon: Vault,
        tabs: [{ to: '/admin/test-builder', label: 'Tests' }, { to: '/admin/contactos', label: 'Contactos' }],
      },
      {
        to: '/admin/respuestas', label: 'Formularios', icon: Chat,
        tabs: [{ to: '/admin/respuestas', label: 'Respuestas' }, { to: '/admin/formularios', label: 'Editar formularios' }],
      },
    ],
  },
];

export const espacioDe = (id: EspacioId) => ESPACIOS.find((e) => e.id === id)!;
/** El espacio de un funnel, según su tipo. */
export const espacioDeFunnel = (f: Funnel | null | undefined): Espacio | null => (f ? ESPACIOS.find((e) => e.kinds?.includes(f.kind)) ?? null : null);

const toca = (path: string, p: Pestana) => path === p.to || (!p.end && path.startsWith(`${p.to}/`));

export interface Lugar { espacio: Espacio; entrada: Entrada; pestana: Pestana }

/**
 * Dónde está parada la persona. Las fichas que se abren desde dos espacios (un lead, una persona) se quedan
 * en el último espacio usado, así el menú no cambia al abrirlas.
 */
export function lugarDe(path: string, ultimo: EspacioId | null): Lugar | null {
  const todos: (Lugar & { peso: number })[] = [];
  for (const espacio of ESPACIOS) {
    for (const entrada of espacio.menu) {
      for (const pestana of entrada.tabs ?? [entrada]) {
        if (toca(path, pestana)) todos.push({ espacio, entrada, pestana, peso: pestana.to.length });
      }
      if (entrada.fichas?.some((f) => path.startsWith(f))) todos.push({ espacio, entrada, pestana: entrada.tabs?.[0] ?? entrada, peso: espacio.id === ultimo ? 1000 : 1 });
    }
  }
  return todos.sort((a, b) => b.peso - a.peso)[0] ?? null;
}

const ULTIMO = 'admin-espacio';
const ULTIMO_FUNNEL = 'admin-espacio-funnel';
const leer = (k: string) => {
  try {
    const v = localStorage.getItem(k);
    return ESPACIOS.some((e) => e.id === v) ? (v as EspacioId) : null;
  } catch {
    return null;
  }
};
export const ultimoEspacio = () => leer(ULTIMO);
/** Para los links viejos sin funnel (/admin/leads, /admin/ventas…): el último de Webinar u Orgánico que se usó. */
export const ultimoDeFunnel = (): EspacioId => leer(ULTIMO_FUNNEL) ?? 'webinar';
export function recordarEspacio(id: EspacioId) {
  try {
    localStorage.setItem(ULTIMO, id);
    if (espacioDe(id).kinds) localStorage.setItem(ULTIMO_FUNNEL, id);
  } catch {
    /* sin storage: no se recuerda */
  }
}

/** Clientes activos que no entran al campus hace 10 días o más (o nunca entraron). Se refresca cada 10 min. */
export function useInactivos(activo = true) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!activo) return;
    let alive = true;
    const run = () =>
      Promise.all([fetchClients(), fetchActivityInputs()])
        .then(([clients, byUser]) => { if (alive) setN(clients.filter((c) => needsAttention(c, clientActivity(c, byUser))).length); })
        .catch(() => undefined);
    run();
    const t = window.setInterval(run, 10 * 60 * 1000);
    return () => { alive = false; window.clearInterval(t); };
  }, [activo]);
  return n;
}
