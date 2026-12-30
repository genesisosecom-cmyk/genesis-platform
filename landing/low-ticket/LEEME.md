# Landings del low ticket

- En vivo hay dos: `public/lp/checkout-completa.html` y `public/lp/checkout-corta.html`. Las arma `node scripts/landings-checkout.mjs` a partir de `base.html`: no editarlas a mano.
- `https://app.genesisecom.com/` reparte entre las dos: `middleware.js`, en la raíz del proyecto.
- `base.html` es la que fue la principal (vsl3) y ya no se publica. Sus imágenes siguen en `public/lp/vsl3/` porque las usan las dos.
- `archivo/` guarda las landings terminadas (vsl y vsl2). Sus direcciones viejas llevan a la principal (`redirects` de `vercel.json`).
