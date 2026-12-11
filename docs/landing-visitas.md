# Landing: contar una visita por persona (clase 15/12 en adelante)

**Dónde:** en la landing (applygenesis.com, el HTML de /lite y /os), reemplazar el bloque que empieza en
`/* Tracking de la URL */` y termina después de `/* Visita: una por sesión … */` (el `try { … sessionStorage … }`)
por el código de abajo. No hay que tocar nada más: el registro sigue usando `tracking()`.

**Qué cambia**

- **Una visita por persona por día** (antes: una por pestaña). Se guarda un id del navegador (`genesis_vid`)
  y el día de la última visita contada.
- **Solo cuenta cuando la página se ve de verdad:** visible al menos 1 segundo. Las precargas del navegador
  de Instagram/Facebook, las pestañas en segundo plano y el prerender de Chrome no cuentan.
- **Manda `vid` y `utm_origen`** (`link` si los parámetros vinieron en el link, `guardado` si se reusaron
  los guardados en el navegador). El `fbclid` ya se mandaba.

La plataforma ya está lista para recibirlo: descarta el mismo `fbclid` y el mismo `vid` en el día. La landing
vieja sigue funcionando hasta que se cambie (ya se descartan los clics repetidos por `fbclid`).

```js
  /* Tracking de la URL */
  /* Id del navegador: sirve para contar una visita por persona (no por pestaña). */
  function idNavegador() {
    try {
      var v = localStorage.getItem("genesis_vid");
      if (!v) {
        v = window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
        localStorage.setItem("genesis_vid", v);
      }
      return v;
    } catch (e) { return ""; }
  }
  var VID = idNavegador();
  /* Parámetros del anuncio (los arma Meta desde «Parámetros de URL»). Se guardan al entrar,
     así no se pierden si la persona vuelve más tarde sin ellos. utm_origen dice de dónde salieron. */
  function tracking() {
    var p = new URLSearchParams(location.search), t = {};
    p.forEach(function (v, k) { if (k.indexOf("utm_") === 0 || k === "fbclid" || k === "sl" || k === "ad_id") t[k] = v; });
    var origen = Object.keys(t).length ? "link" : "guardado";
    try {
      if (origen === "link") localStorage.setItem("genesis_utm", JSON.stringify(t));
      else t = JSON.parse(localStorage.getItem("genesis_utm") || "{}");
    } catch (e) {}
    if (Object.keys(t).length) t.utm_origen = origen;
    if (VID) t.vid = VID;
    if (conVersion) t.ab = variant; /* qué landing y qué titular vio: a1 … a3 (Lite) o b1 … b3 (OS) */
    return t;
  }
  tracking();
  /* Visita: una por persona por día, y solo cuando la página se ve de verdad (al menos 1 segundo).
     No cuentan las precargas del navegador de Instagram/Facebook ni las pestañas en segundo plano. */
  (function () {
    var hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
    try { if (localStorage.getItem("genesis_visita_dia") === hoy) return; } catch (e) {}
    var enviada = false, timer = null;
    function enviar() {
      if (enviada || document.visibilityState !== "visible") return;
      enviada = true;
      try { localStorage.setItem("genesis_visita_dia", hoy); } catch (e) {}
      var cuerpo = JSON.stringify({ tracking: tracking() });
      if (navigator.sendBeacon) navigator.sendBeacon("/api/visita", new Blob([cuerpo], { type: "text/plain" }));
      else fetch("/api/visita", { method: "POST", body: cuerpo, keepalive: true }).catch(function () {});
    }
    function esperar() {
      clearTimeout(timer);
      if (document.visibilityState === "visible" && !document.prerendering) timer = setTimeout(enviar, 1000);
    }
    document.addEventListener("visibilitychange", esperar);
    document.addEventListener("prerenderingchange", esperar);
    esperar();
  })();
```

**Cómo probarlo después de publicarlo**

1. Abrir la landing con `?utm_source=Test&fbclid=prueba1` en una ventana de incógnito y esperar 2 segundos.
2. Recargar y abrir otra pestaña con el mismo link: no tiene que sumar otra visita.
3. Avisar para revisar en la base que quedó una sola visita de prueba, con `vid` y `utm_origen` (las de fuente «Test» no cuentan en las métricas).
