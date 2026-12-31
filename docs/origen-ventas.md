# De qué anuncio viene cada venta del low ticket

La regla vive en la base (`private.low_origen`, migración `20261231180000_origen_ventas.sql`) y la usan todas las pantallas del admin: Inicio de Low ticket, Landings, Compradores y Anuncios.

1. **Por id, no por nombre.** El anuncio es el id que trae el link en `utm_term`, buscado en `lt_anuncios`. El nombre, la campaña y la cuenta salen de Meta. Dos cuentas pueden tener anuncios con el mismo nombre.
2. **Si vuelve sin los datos del anuncio,** vale el último anuncio que abrió ese mismo navegador (`lp_events.session`) antes de comprar. No sirve si cambia de navegador o de aparato.
3. **Un link con otra fuente propia** (`utm_source=mail`, por ejemplo) manda sobre el anuncio anterior.
4. **Si no hay ninguno, queda "Sin identificar".** Nunca se asigna un anuncio por suposición.

Los datos que Meta no completó en el link (`{{ad.name}}` se guarda como `ad.name`) no se muestran como si fueran un anuncio.

La columna **Según Meta** son las compras que Meta se atribuye en los mismos días (`lt_diario`). Puede no coincidir con la columna Ventas, que son las cobradas en Whop.

Los anuncios tienen que llevar en los parámetros de URL: `utm_source=meta`, `utm_campaign={{campaign.name}}`, `utm_medium={{adset.name}}`, `utm_content={{ad.name}}` y `utm_term={{ad.id}}`.
