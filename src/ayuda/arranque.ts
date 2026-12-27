// Los tutoriales de antes de entrar a la app: también los usa la página de descarga, que se ve en el navegador.
import { conFotos } from './pasos';

const FOTOS = import.meta.glob<string>('./img/{instalar,claude}-*.webp', { eager: true, query: '?url', import: 'default' });

export const ARRANQUE = conFotos(FOTOS, {
  'instalar-windows': {
    titulo: 'Instalá la app en Windows',
    pasos: [
      { titulo: 'Tocá Descargar para Windows', texto: 'El archivo queda en tu carpeta de Descargas.', img: 'instalar-1', w: 1000, h: 376, marca: [58.87, 39.75, 34.99, 21.97], alt: 'Página de descarga de Genesis con el botón Descargar para Windows marcado.' },
      { titulo: 'Si el navegador lo frena, elegí Conservar', texto: 'En Edge, pasá el mouse por el archivo, tocá los tres puntos y elegí Conservar. Si no te sale este aviso, seguí.', img: 'instalar-1b', w: 724, h: 364, marca: [86.74, 51.1, 10.5, 17.58], alt: 'Aviso de Edge "no se descarga habitualmente" con el botón de tres puntos marcado.' },
      { titulo: 'Abrí el archivo con doble clic', texto: 'Se llama Genesis-Campus-Setup y está en tu carpeta de Descargas.', img: 'instalar-2', w: 702, h: 292, marca: [1.8, 37, 40, 14], alt: 'Carpeta Descargas de Windows con el archivo Genesis-Campus-Setup marcado.' },
      { titulo: 'Si sale un cartel azul, tocá Más información', texto: 'Sale porque la app es nueva para Windows. Si lo que ves es otro aviso que no te deja seguir, no cambies nada en tu compu y escribinos.', img: 'instalar-3', w: 798, h: 747, marca: [3.76, 23.49, 20.86, 4.22], alt: 'Cartel azul de Windows "Windows protegió su PC" con el link Más información marcado.' },
      { titulo: 'Tocá Ejecutar de todas formas', texto: 'Hacelo solo si bajaste la app desde tu página de Genesis.', img: 'instalar-4', w: 798, h: 747, marca: [35.53, 87.95, 35.53, 7.03], alt: 'El mismo cartel azul con el botón Ejecutar de todas formas marcado.' },
      { titulo: 'Tocá Siguiente', texto: 'Dejá marcado "Solo para mí", como viene.', img: 'instalar-5', w: 747, h: 579, marca: [64.26, 90.41, 16.67, 7.51], alt: 'Instalador de Genesis Campus con la opción Solo para mí elegida y el botón Siguiente marcado.' },
      { titulo: 'Tocá Instalar', texto: 'No cambies la carpeta. Tarda uno o dos minutos.', img: 'instalar-6', w: 747, h: 579, marca: [64.26, 90.41, 16.67, 7.51], alt: 'Instalador de Genesis Campus con el botón Instalar marcado.' },
      { titulo: 'Tocá Terminar', texto: 'Se abre Genesis Campus. También te queda el ícono en el escritorio.', img: 'instalar-7', w: 747, h: 579, marca: [64.26, 90.41, 16.67, 7.51], alt: 'Última pantalla del instalador con el botón Terminar marcado.' },
      { titulo: 'Entrá con tu cuenta', texto: 'Usá el mail de tu compra y la contraseña que elegiste.', img: 'instalar-login', w: 800, h: 898, marca: [10.75, 85.2, 78.5, 11.69], alt: 'Pantalla de inicio de la app con los campos Email y Contraseña vacíos y el botón Ingresar marcado.' },
    ],
  },
  'conectar-claude': {
    titulo: 'Conectá tu Claude',
    pasos: [
      { titulo: 'En el inicio, tocá Conectar mi Claude', texto: 'Se hace una sola vez. Necesitás un plan pago de Claude: Pro, Max o Ultra.', img: 'claude-1', w: 1000, h: 428, marca: [16.23, 49.34, 31.55, 19.82], alt: 'Inicio de la app con la lista Primeros pasos y el botón Conectar mi Claude marcado.' },
      { titulo: 'Tocá Conectar mi Claude otra vez', texto: 'Se abre esta ventana. Genesis nunca ve tu contraseña.', img: 'claude-2', w: 1000, h: 588, marca: [7.57, 69.63, 30.55, 14.06], alt: 'Ventana Conectá tu Claude con el botón Conectar mi Claude marcado.' },
      { titulo: 'Dejá abierta la ventana que aparece', texto: 'Es el programa oficial de Claude. La primera vez se instala y puede tardar unos minutos sin mostrar avance.', img: 'claude-3', w: 690, h: 291, alt: 'Ventana negra de Windows que dice "Paso 1 de 2: instalando Claude Code".' },
      { titulo: 'Entrá con tu cuenta de Claude', texto: 'Se abre solo en tu navegador. Usá la misma cuenta con la que pagás tu plan, y después tocá Autorizar.', img: 'claude-4', w: 714, h: 768, alt: 'Página de inicio de sesión de Claude en el navegador.' },
      { titulo: 'Volvé a Genesis y listo', texto: 'La pantalla cambia sola a "Tu Claude está conectado". Tocá Volver al campus.', img: 'claude-5', w: 1000, h: 530, marca: [7.57, 77.26, 27.15, 15.6], alt: 'Ventana con el aviso verde Tu Claude está conectado y el botón Volver al campus marcado.' },
    ],
  },
});
