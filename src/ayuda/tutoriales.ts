// Los tutoriales de adentro de la app. No importar desde la página de descarga ni desde src/web: el campus del
// navegador no lleva nada de esto (lo revisa npm run check:campus).
import { ARRANQUE } from './arranque';
import { conFotos, type Tutorial } from './pasos';

const FOTOS = import.meta.glob<string>('./img/{test,genesis,shopify,meta,fabrica,lanzador,tracker}-*.webp', { eager: true, query: '?url', import: 'default' });

export const TUTORIALES = conFotos(FOTOS, {
  'primer-test': {
    titulo: 'Empezá tu primer test',
    pasos: [
      { titulo: 'Ponele un nombre y tocá Crear test', texto: 'Puede ser cualquiera. Cada producto que pruebes va a tener su propio test.', img: 'test-1', w: 976, h: 688, marca: [68.85, 41.7, 21.31, 14.25], alt: 'Pantalla del Test Builder con el nombre "Mi primer test" escrito y el botón Crear test marcado.' },
      { titulo: 'Tocá la frase para arrancar', texto: 'Se abre el Buscador, el primero de los 13 agentes. Van en orden y cada uno usa lo que hizo el anterior.', img: 'test-2', w: 880, h: 840, marca: [6.14, 68.57, 54.46, 10.71], alt: 'Chat del Buscador de producto con la frase "Arranquemos a buscar producto" marcada.' },
      { titulo: 'Contestá sus preguntas', texto: 'Son cuatro y las hace de a una. Escribile como a una persona y tocá la flecha.', img: 'test-3', w: 880, h: 840, marca: [85, 83.81, 8.64, 9.05], alt: 'El Buscador pregunta en qué país vas a vender y qué categoría te interesa. La flecha para mandar la respuesta está marcada.' },
      { titulo: 'Dejalo trabajar', texto: 'Acá ves qué está haciendo. Podés usar otra parte de la app mientras tanto, pero no la cierres.', img: 'test-4', w: 880, h: 840, alt: 'El chat muestra "Trabajando ahora" y la lista de lo que el Buscador va haciendo.' },
      { titulo: 'Elegí las marcas que más te gusten', texto: 'Te trae entre 8 y 10 marcas que ya venden afuera. Contestale con al menos tres.', img: 'test-5', w: 880, h: 840, marca: [85, 83.81, 8.64, 9.05], alt: 'Lista de marcas de ejemplo y la respuesta "La A, la B y la D" lista para mandar, con la flecha marcada.' },
      { titulo: 'Pasá al agente que sigue', texto: 'Cuando el paso está listo aparece este botón. Shopify y Meta te los pide cada agente cuando llegás a su paso.', img: 'test-6', w: 880, h: 840, marca: [9.09, 66.96, 30.25, 9.23], alt: 'Cartel verde "Este paso está listo" con el botón Pasar al Validador marcado.' },
    ],
  },
  'genesis-ai': {
    titulo: 'Usá Genesis AI',
    pasos: [
      { titulo: 'Elegí un tema', texto: 'En Genesis AI le preguntás lo que quieras de tu negocio. Si no sabés por dónde empezar, tocá un tema.', img: 'genesis-1', w: 948, h: 384, marca: [33.27, 78.75, 21.93, 16.66], alt: 'Genesis AI con la caja para escribir, los temas abajo y Creativos marcado.' },
      { titulo: 'Tocá una pregunta', texto: 'O escribí la tuya. Te contesta con el método de Genesis.', img: 'genesis-2', w: 948, h: 572, marca: [5.06, 83.29, 89.03, 14.33], alt: 'Dos preguntas sugeridas sobre creativos, con la segunda marcada.' },
      { titulo: 'Sumá una captura con el botón +', texto: 'Puede ser de un anuncio, de una página o de tus métricas.', img: 'genesis-3', w: 948, h: 214, marca: [4.85, 45.8, 6.75, 29.91], alt: 'Caja para escribir de Genesis AI con el botón + marcado.' },
    ],
  },
  anuncios: {
    titulo: 'Buscá anuncios que funcionan',
    pasos: [
      { titulo: 'Buscá por producto o por problema', texto: 'Si no aparece nada, probá con la palabra en inglés.', img: 'genesis-4', w: 919, h: 142, marca: [81.16, 14.08, 14.27, 56.34], alt: 'Buscador de la sección Anuncios con el botón Buscar marcado.' },
      { titulo: 'Tocá Funnel de la marca', texto: 'Está abajo de cada anuncio. Te muestra todo lo que hace esa marca para vender.', img: 'genesis-5', w: 903, h: 685, marca: [5.09, 83.73, 89.81, 9.56], alt: 'Un anuncio de ejemplo con el botón Funnel de la marca marcado.' },
      { titulo: 'Mirá qué le funciona', texto: 'Tocá un funnel y seguí la línea: ves qué anuncios corre, a qué página mandan y qué promete. Copiá la estructura, nunca los textos ni las fotos.', img: 'genesis-6', w: 846, h: 920, alt: 'Mapa de una marca de ejemplo: la marca arriba y una línea que baja a los funnels con más anuncios.' },
    ],
  },
  shopify: {
    titulo: 'Conectá Shopify',
    pasos: [
      { titulo: 'Tocá Conectar Shopify', texto: 'Antes tenés que tener tu tienda creada. La primera vez tarda uno o dos minutos en prepararse.', img: 'shopify-1', w: 652, h: 326, marca: [3.68, 75.07, 92.64, 20.02], alt: 'Paso de la Tienda con el botón Conectar Shopify marcado.' },
      { titulo: 'Iniciá sesión en Shopify', texto: 'Se abre solo en tu navegador. Si no se abrió, tocá el botón de esta pantalla. Al terminar, volvé a Genesis.', img: 'shopify-2', w: 652, h: 234, alt: 'Genesis avisa que inicies sesión en la página de Shopify que se abrió en el navegador.' },
      { titulo: 'Elegí tu tienda y tocá Crear la app', texto: 'Genesis te pide que confirmes. Leelo y aceptá.', img: 'shopify-3', w: 652, h: 248, marca: [67.37, 61.05, 28.94, 26.29], alt: 'Dos listas para elegir el negocio y la tienda, con el botón Crear la app marcado.' },
      { titulo: 'En Shopify, tocá Instalar', texto: 'Se abre Shopify otra vez en tu navegador. Leé los permisos antes de aceptar.', img: 'shopify-4' },
      { titulo: 'Volvé y tocá Ya la instalé', texto: 'Cuando dice que tu tienda quedó conectada, terminaste.', img: 'shopify-5', w: 652, h: 234, marca: [3.68, 65.34, 28.55, 27.83], alt: 'Genesis con el botón Ya la instalé marcado.' },
    ],
  },
  'meta-conector': {
    titulo: 'Conectá Meta a tu Claude',
    pasos: [
      { titulo: 'Tocá Copiar la dirección', texto: 'Antes necesitás tu portafolio comercial y tu cuenta publicitaria. Se arman en la clase Setup de Meta.', img: 'meta-1', w: 644, h: 311, marca: [3.11, 73.93, 39.7, 20.93], alt: 'Paso de Meta con el botón Copiar la dirección marcado.' },
      { titulo: 'Tocá Abrir los conectores de Claude', texto: 'Se abre Claude en tu navegador. Fijate que sea la misma cuenta que usás en la app.', img: 'meta-2', w: 644, h: 311, marca: [3.11, 47.86, 60.24, 20.93], alt: 'Paso de Meta con el botón Abrir los conectores de Claude marcado.' },
      { titulo: 'En Claude, agregá un conector personalizado', texto: 'Tocá + y elegí agregar conector personalizado (Add custom connector). Pegá la dirección, seguí, de nombre poné Meta y agregalo.', img: 'meta-3' },
      { titulo: 'Tocá Conectar y entrá a Facebook', texto: 'Usá el perfil que administra tu cuenta. Elegí solo el negocio y la cuenta de este test, leé los permisos y aceptá.', img: 'meta-4' },
      { titulo: 'Volvé a Genesis y tocá Verificar', texto: 'Conectar no prende ninguna campaña ni gasta plata. Eso siempre lo decidís vos.', img: 'meta-6', w: 644, h: 311, marca: [45.29, 73.93, 22.74, 20.93], alt: 'Paso de Meta con el botón Verificar marcado.' },
    ],
  },
  fabrica: {
    titulo: 'Prepará la Fábrica y tus claves',
    pasos: [
      { titulo: 'Tocá Preparar la Fábrica', texto: 'Tarda unos minutos y se hace una sola vez. Con la Fábrica se hacen tus anuncios.', img: 'fabrica-1', w: 644, h: 193, marca: [3.11, 57.84, 93.79, 33.85], alt: 'Paso de Creativos con el botón Preparar la Fábrica marcado.' },
      { titulo: 'Tocá Abrir ApiMart', texto: 'Creá tu cuenta y cargá poco saldo para empezar. Hace las imágenes y los videos, y se paga aparte.', img: 'fabrica-2', w: 644, h: 631, marca: [27.72, 30.36, 30.64, 10.33], alt: 'Campos para las claves de ApiMart y ElevenLabs, vacíos, con el botón Abrir ApiMart marcado.' },
      { titulo: 'Creá una clave en ApiMart y copiala', texto: 'Una clave es como una contraseña: le deja a la Fábrica usar tu cuenta. No se la mandes a nadie, tampoco a nosotros.', img: 'fabrica-3' },
      { titulo: 'Pegala en Genesis y tocá Guardar', texto: 'Va en el campo Clave de ApiMart, nunca en un chat. Queda guardada en tu compu.', img: 'fabrica-4', w: 644, h: 631, marca: [38.28, 12.08, 58.62, 15.74], alt: 'El campo Clave de ApiMart marcado.' },
      { titulo: 'Hacé lo mismo con ElevenLabs', texto: 'Es para las voces. Copiá la clave en el momento, porque te la muestra una sola vez.', img: 'fabrica-5', w: 644, h: 631, marca: [3.11, 70.66, 36.89, 10.33], alt: 'El botón Abrir ElevenLabs marcado.' },
      { titulo: 'Tocá Verificar', texto: 'Si falta algo, te lo dice ahí mismo.', img: 'fabrica-6', w: 644, h: 631, marca: [3.11, 84.16, 22.74, 10.33], alt: 'El botón Verificar marcado.' },
    ],
  },
  lanzador: {
    titulo: 'Aprobá tus anuncios y subilos en pausa',
    pasos: [
      { titulo: 'Leé cada guion y aprobalo', texto: 'Está en el paso de Creativos, en la pestaña Fábrica. Si no te gusta, tocá Descartar.', img: 'lanzador-1', w: 828, h: 408, marca: [6.52, 72.06, 17.2, 15.69], alt: 'Un guion de ejemplo con el botón Aprobar marcado.' },
      { titulo: 'Mirá cuánto sale y aprobá el presupuesto', texto: 'Recién se gasta cuando tocás este botón.', img: 'lanzador-2', w: 828, h: 225, marca: [6.52, 49.33, 50.13, 28.44], alt: 'Un video de ejemplo con el botón Aprobar presupuesto, USD 3.40, marcado.' },
      { titulo: 'Mirá el video entero', texto: 'Si algo no va, escribí qué cambiar y en qué segundo. Rehacer una parte también gasta.', img: 'lanzador-3', w: 828, h: 339, marca: [6.52, 32.74, 18.67, 18.88], alt: 'Un video de ejemplo con el botón Ver video marcado y el campo para pedir un cambio.' },
      { titulo: 'En el Lanzador, tocá Subir a Meta en pausa', texto: 'Revisá la cuenta y el presupuesto antes de confirmar.', img: 'lanzador-4', w: 828, h: 521, marca: [6.52, 78.12, 36.48, 12.28], alt: 'Un conjunto de ejemplo con sus seis anuncios aprobados y el botón Subir a Meta en pausa marcado.' },
      { titulo: 'Prendelo vos cuando quieras', texto: 'En Meta queda apagado. Lo prendés desde el administrador de anuncios, y ahí empieza a gastar.', img: 'lanzador-5', w: 828, h: 551, alt: 'El mismo conjunto con el texto: 6 anuncios en pausa, 15 dólares por día al prenderlo.' },
    ],
  },
  analista: {
    titulo: 'Leé tu tracker',
    pasos: [
      { titulo: 'Entrá una vez por día y tocá la pregunta', texto: 'Cuando tu campaña ya está prendida, el Analista te dice cómo viene.', img: 'tracker-1', w: 880, h: 840, marca: [6.14, 68.57, 44.77, 10.71], alt: 'Chat del Analista con la pregunta "¿Cómo viene mi test hoy?" marcada.' },
      { titulo: 'Abrí la pestaña Tracker', texto: 'Cada recuadro es un conjunto, con lo que gastó, las ventas y cuánto te costó cada venta (CPA).', img: 'tracker-2', w: 828, h: 1110, alt: 'Tracker con tres conjuntos de ejemplo.' },
      { titulo: 'Si dice Aprendiendo, no lo toques', texto: 'Los primeros días no se decide nada.', img: 'tracker-3', w: 828, h: 293, marca: [60.91, 20.85, 33.05, 15.38], alt: 'Conjunto de ejemplo con la etiqueta "Aprendiendo, no se toca" marcada.' },
      { titulo: 'Después te propone apagar o escalar', texto: 'Abajo te explica por qué. El tracker solo propone: apagar y escalar lo hacés vos en Meta.', img: 'tracker-4', w: 828, h: 293, marca: [81.3, 20.85, 12.67, 15.38], alt: 'Conjunto de ejemplo con la etiqueta Apagar marcada y el motivo abajo.' },
      { titulo: 'Marcá si es ganador o no', texto: 'Con tu veredicto, los otros agentes saben qué repetir y qué dejar.', img: 'tracker-5', w: 828, h: 330, marca: [26, 66, 42, 21], alt: 'Conjunto de ejemplo con los botones Ganador y No ganador marcados.' },
    ],
  },
});

export const tutorialDe = (id: string): Tutorial | undefined => ({ ...ARRANQUE, ...TUTORIALES } as Record<string, Tutorial>)[id];
