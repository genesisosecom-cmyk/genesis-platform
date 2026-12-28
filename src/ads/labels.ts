// Nombres en español de los valores de GetHookd. Lo que no está acá se muestra "humanizado".
export const LABELS: Record<string, string> = {
  // formatos
  video: 'Video', image: 'Estático', carousel: 'Carrusel', carousels: 'Carrusel', dco: 'Varias versiones', dcos: 'Varias versiones', dpa: 'Catálogo', dpas: 'Catálogo',
  multi_images: 'Varias imágenes', multi_videos: 'Varios videos',
  // estilo de video
  ugc: 'UGC', demo: 'Demo', motion_graphics: 'Motion graphics', animation: 'Animado', broll: 'B-roll', before_after: 'Antes y después', skit: 'Sketch',
  ai_avatar: 'Avatar con IA', scrolling_text: 'Texto en pantalla', podcast: 'Podcast', yapper: 'Yapper', vsl: 'VSL', founder_ad: 'Fundador', news_style: 'Estilo noticia',
  // estilo de estático
  sale_graphic: 'Oferta gráfica', product_shot: 'Foto de producto', lifestyle: 'Lifestyle', native: 'Native', infographic_comparison: 'Comparativa',
  organic_photo: 'Foto casera', illustration: 'Ilustración', screenshot: 'Captura', social_proof_graphic: 'Prueba social', cartoon_meme: 'Meme',
  // quién aparece
  customer_creator: 'Creadora o clienta', expert: 'Experto', founder: 'Fundador', ai_person: 'Persona con IA', mascot: 'Mascota o personaje', celebrity: 'Celebridad',
  employee: 'Alguien del equipo', multiple_people: 'Varias personas', nobody: 'Solo producto',
  // conciencia
  unaware: 'Inconsciente', problem_aware: 'Consciente del problema', solution_aware: 'Consciente de la solución', product_aware: 'Consciente del producto',
  ready_to_buy: 'Listo para comprar', most_aware: 'Listo para comprar',
  // ángulos
  benefits: 'Beneficios', offer: 'Oferta', problem_solution: 'Problema y solución', fear: 'Miedo', dream_outcome: 'Resultado soñado', educational: 'Educativo',
  social_proof: 'Prueba social', urgency: 'Urgencia', mechanism: 'Mecanismo', founder_story: 'Historia del fundador', old_way_vs_new_way: 'Lo viejo contra lo nuevo',
  myth_busting: 'Derribar un mito', david_vs_goliath: 'David contra Goliat', cost_of_waiting: 'Lo que cuesta esperar', new_launch: 'Lanzamiento', seasonal: 'Fecha especial',
  // ofertas
  percent_off: 'Descuento en %', dollar_off: 'Descuento fijo', bogo_1_1: '2x1', bogo_2_1: 'Llevá 3, pagá 2', bogo_2_2: 'Llevá 4, pagá 2', bogo_3_2: 'Llevá 5, pagá 3',
  bogo_other: 'Llevá más, pagá menos', bundle: 'Packs', free_gift: 'Regalo', free_shipping: 'Envío gratis', guarantee: 'Garantía', subscription: 'Suscripción',
  free_trial: 'Prueba gratis', payment_plans: 'Cuotas', limited_drop: 'Edición limitada', quiz: 'Quiz', none: 'Sin oferta',
  // rendimiento
  winning: 'Ganador', optimized: 'Optimizado', growing: 'Creciendo', scaling: 'Escalando', testing: 'En testeo',
  // tipos de página
  product_page: 'Página de producto', collection_page: 'Colección', listicle: 'Listicle', advertorial: 'Advertorial', squeeze_page: 'Captura de datos',
  vsl_page: 'Página con VSL', quiz_page: 'Quiz', homepage: 'Home', blog_post: 'Blog', checkout: 'Checkout', landing_page: 'Landing', other: 'Otra',
  // deseos
  health: 'Salud', looks: 'Verse mejor', save_money: 'Ahorrar', save_time: 'Ahorrar tiempo', status: 'Estatus', comfort: 'Comodidad', confidence: 'Confianza',
  energy: 'Energía', convenience: 'Practicidad', belonging: 'Pertenencia', love: 'Amor', love_family: 'Amor y familia', safety: 'Seguridad', fun: 'Diversión',
  // hooks
  callout: 'Llamado directo', question: 'Pregunta', bold_claim: 'Promesa fuerte', statistic: 'Dato', story: 'Historia', curiosity: 'Curiosidad', negative: 'En negativo',
  problem: 'Problema', price_offer: 'Precio u oferta', expert_claim: 'Lo dice un experto', stat: 'Dato', result_first: 'Primero el resultado',
  // agrupaciones del reporte
  display_formats: 'Formato', video_format: 'Estilo de video', static_format: 'Estilo de estático', offer_type: 'Oferta', angle: 'Ángulo',
  who_in_ad: 'Quién aparece', desire: 'Deseo', awareness: 'Conciencia', written_hook: 'Hook escrito', spoken_hook: 'Hook hablado',
};

export const label = (v: string) => LABELS[v] ?? (v ? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, ' ') : '');

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export function shortDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
}
export const nf = new Intl.NumberFormat('es-AR');
