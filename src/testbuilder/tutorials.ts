// La estrella de Configuración: un tutorial paso a paso por cada cosa que el alumno conecta o
// deja lista para que trabajen los agentes. Cada tutorial dice de dónde sale (documento del
// cerebro de Genesis) y cómo se verifica.
import type { ConnectionId } from './agents';

export type Verify =
  /** La app de escritorio responde y Claude tiene sesión. */
  | 'claude'
  /** El campus consulta la conexión de Shopify. */
  | 'shopify'
  /** La app de escritorio encuentra la Fábrica Genesis instalada, con sus claves y la marca. */
  | 'fabrica'
  /** El alumno marca que lo hizo. */
  | 'manual';

export type Tutorial = {
  id: string;
  provider: ConnectionId;
  /** Parte dentro de la conexión (Meta tiene tres). */
  part: string;
  title: string;
  why: string;
  /** Agentes que lo necesitan. */
  usedBy: string;
  steps: string[];
  verify: Verify;
  /** Lo que falta para que este tutorial esté completo. */
  pending?: string;
  /** Link interno a la pantalla donde se conecta. */
  link?: { to: string; label: string };
  /** Documentos del cerebro de donde sale. */
  source: string[];
};

export const TUTORIALS: Tutorial[] = [
  {
    id: 'claude',
    provider: 'claude',
    part: 'app',
    title: 'Claude en la app de escritorio',
    why: 'Todos los agentes y Genesis AI trabajan con tu Claude, desde la app de escritorio de Genesis. Sin esto no corre ninguno.',
    usedBy: 'Todos',
    steps: [
      'Instalá la app de escritorio de Genesis y abrí el campus desde ahí.',
      'La primera vez, la app te pide iniciar sesión con tu cuenta de Claude. Usá la misma cuenta con la que pagás tu plan.',
      'Volvé a esta pantalla y tocá Verificar.',
    ],
    verify: 'claude',
    source: ['clases-y-recursos/guion-setup-vscode-claude-code'],
  },
  {
    id: 'meta-estructura',
    provider: 'meta',
    part: 'estructura',
    title: 'Meta: Business Manager, cuenta y páginas',
    why: 'La estructura donde van a correr tus anuncios. Si se arma con respaldo desde el día uno, una cuenta caída no te deja una semana sin vender.',
    usedBy: 'Meta, Lanzador y Analista',
    steps: [
      'Armá tres Business Manager compartidos entre sí: el píxel, la página, el Instagram y las cuentas publicitarias compartidos entre los tres.',
      'Sumá tres administradores reales en cada Business Manager, personas de verdad con perfil propio.',
      'Cargá una tarjeta de crédito real por cuenta publicitaria. Nunca la misma tarjeta en dos cuentas. Verificala con USD 10 y no la dejes como predeterminada.',
      'En una cuenta nueva, esperá 24 horas entre cargar la tarjeta y lanzar.',
      'Creá la página de la marca con su Instagram conectado. Las páginas de terceros las arma el agente de Meta con vos.',
      'En la configuración del anunciante, apagá Advantage+ creativo, los anuncios flexibles y el multianunciante.',
    ],
    verify: 'manual',
    source: ['programa/sistema-meta-genesis', 'fichas/cuentas-de-respaldo', 'fichas/medio-de-pago-por-cuenta', 'clases-y-recursos/guion-fanpages'],
  },
  {
    id: 'meta-token',
    provider: 'meta',
    part: 'token',
    title: 'Meta: token del usuario del sistema',
    why: 'Con este token el Analista trae tus números de Meta al tracker y los agentes leen tu cuenta, tus píxeles y tus páginas. Queda guardado cifrado en el campus: ni vos ni los agentes lo vuelven a ver, sirve desde la web y desde la app, y lo podés revocar cuando quieras desde tu Business Manager.',
    usedBy: 'Analista, Meta y Lanzador',
    steps: [
      'En tu Business Manager, creá una app propia de tipo empresa. Es solo tuya y se usa con tus propias cuentas.',
      'En Configuración del negocio, entrá a Usuarios del sistema y creá uno con rol de administrador.',
      'Asignale al usuario del sistema la cuenta publicitaria, las páginas (la de la marca y las de terceros) y el Instagram de la marca.',
      'Generá el token del usuario del sistema con tu app, con los permisos de anuncios y de negocio.',
      'Pegá el token en el campo de abajo, nunca en un chat, y elegí tu cuenta publicitaria.',
    ],
    verify: 'manual',
    pending: 'Los pasos para crear la app y los permisos exactos se confirman con una cuenta real.',
    source: ['fabrica-de-creativos/07-meta-y-tracker', 'fabrica-de-creativos/08-como-montarla-y-costos'],
  },
  {
    id: 'meta-pixel',
    provider: 'meta',
    part: 'pixel',
    title: 'Meta: píxel conectado a la tienda',
    why: 'Sin una compra que llegue al píxel con valor y moneda, Meta no sabe a quién mostrarle tus anuncios.',
    usedBy: 'Tienda, Lanzador y Analista',
    steps: [
      'En Shopify, instalá la app de Facebook e Instagram de Meta.',
      'Conectá la cuenta de Facebook, el portafolio, la página, la cuenta publicitaria y el píxel.',
      'Compartí los datos en el nivel máximo, así manda también la API de conversiones y no solo el píxel del navegador.',
      'Con la extensión Meta Pixel Helper, recorré la compra: página de producto, agregar al carrito e iniciar pago. Cada paso tiene que aparecer con tu píxel.',
      'Hacé un pedido de prueba real y fijate en el Administrador de eventos que la compra llegue con su valor y su moneda. Mirá la calidad de coincidencia.',
      'Si vendés con suscripción, excluí los cobros recurrentes del píxel: no cuentan como compra nueva.',
    ],
    verify: 'manual',
    source: ['clases-y-recursos/guion-loom-pixel', 'fichas/excluir-recobros-del-pixel'],
  },
  {
    id: 'shopify',
    provider: 'shopify',
    part: 'tienda',
    title: 'Shopify conectado al campus',
    why: 'El agente de Tienda lee tu tienda y el Analista cruza las ventas con lo que gastás en Meta.',
    usedBy: 'Tienda y Analista',
    steps: [
      'Entrá a Mi tienda en el campus y seguí los pasos de conexión: creás una app en tu Shopify con los permisos que te indica y pegás las credenciales ahí.',
      'Los permisos tienen que incluir los de armado (write_products, read_themes, write_themes, write_online_store_pages y write_legal_policies): con esos el agente de Tienda arma la tienda por vos, en una copia del tema y con los productos en borrador. Si ya la tenías conectada solo con lectura, agregalos en la versión de la app en el Dev Dashboard y publicá la versión.',
      'Volvé a esta pantalla y tocá Verificar.',
    ],
    verify: 'shopify',
    link: { to: '/tienda', label: 'Ir a Mi tienda' },
    source: [],
  },
  {
    id: 'fabrica',
    provider: 'fabrica',
    part: 'fabrica',
    title: 'Fábrica Genesis de creativos',
    why: 'La Fábrica produce tus estáticos, natives y videos con tus propias cuentas y los sube a Meta en pausa. Para el testeo corre en tu compu, mientras tenés abierta la app; cuando validás, la podés pasar a un servidor propio.',
    usedBy: 'Creativos, Lanzador y Analista',
    steps: [
      'Tené Claude con Claude Code instalado e iniciado con tu cuenta, y Node 22 instalado.',
      'Abrí las cuentas que usa la Fábrica: ApiMart (con saldo) para imágenes y video, y ElevenLabs para las voces. Son tuyas, la Fábrica no presta claves de nadie.',
      'Pedile al equipo de Genesis acceso al repositorio de la Fábrica con tu usuario de GitHub y aceptá la invitación que te llega por mail.',
      'Abrí Claude Code, pegale el documento de instalación de la Fábrica (INSTALAR.md) y decile "instalame la fábrica en esta compu". Te va pidiendo solo lo que hacés vos: crear las cuentas, iniciar sesión y guardar las claves en un archivo, nunca en un chat. La marca no la cargues ahí: la arma el agente de Creativos con lo que ya hiciste en el Test Builder.',
      'Volvé acá y tocá Verificar. Si la instalaste en otra carpeta que no sea fabrica-genesis en tu usuario, la app te deja elegirla.',
    ],
    verify: 'fabrica',
    source: ['fabrica-de-creativos/08-como-montarla-y-costos', 'clases-y-recursos/guion-setup-vscode-claude-code'],
  },
  {
    id: 'marca',
    provider: 'marca',
    part: 'marca',
    title: 'Nombre, dominio e Instagram de la marca',
    why: 'El nombre tiene que estar libre antes de invertir en logo, tienda y anuncios.',
    usedBy: 'Marca y Tienda',
    steps: [
      'Con el nombre que elegiste con el agente de Marca, chequeá en el INPI que esté libre en tu clase.',
      'Registrá el dominio.',
      'Reservá el usuario de Instagram con el mismo nombre.',
    ],
    verify: 'manual',
    source: [],
  },
  {
    id: 'fiscal',
    provider: 'fiscal',
    part: 'fiscal',
    title: 'Monotributo y CUIT',
    why: 'Cada venta lleva su factura. El banco y Mercado Pago le informan a ARCA lo que entra, así que vender sin facturar es lo que te mete en problemas.',
    usedBy: 'Fiscal y Oferta',
    steps: [
      'Sacá tu clave fiscal con el DNI desde la app de ARCA.',
      'Escribile al contador que te deja el campus: contale qué vas a vender y cuánto pensás facturar. Te da de alta en el monotributo con tu categoría.',
      'Habilitá el punto de venta para facturar electrónicamente.',
      'Poné la cuota en débito automático.',
    ],
    verify: 'manual',
    source: ['clases-y-recursos/genesis-setup-fiscal'],
  },
];

/** Si una parte quedó verificada, según lo guardado en la conexión. */
export function partDone(detail: Record<string, unknown> | undefined, part: string) {
  const parts = (detail?.parts ?? {}) as Record<string, unknown>;
  return parts[part] === true;
}
