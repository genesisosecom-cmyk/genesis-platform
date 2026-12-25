// Otra app que graba la pantalla (como Meet, Zoom o un grabador): mide cuánto rosa ve.
const { app, BrowserWindow, desktopCapturer, session } = require('electron');
app.setPath('userData', require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'grab-')));
app.whenReady().then(async () => {
  try {
    const fuentes = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 800, height: 600 } });
    const rosa = (img) => { const b = img.toBitmap(); let n = 0; for (let i = 0; i < b.length; i += 4) if (b[i + 2] > 170 && b[i + 1] < 120 && b[i] > 110) n++; return +(n / Math.max(1, b.length / 4)).toFixed(3); };
    const r = { fuentes: fuentes.map((f) => [f.id.split(':')[0], f.name.slice(0, 30), rosa(f.thumbnail)]) };
    session.defaultSession.setDisplayMediaRequestHandler((_q, cb) => cb({ video: fuentes.find((f) => f.id.startsWith('screen')) }));
    const w = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    await w.loadFile(require('node:path').join(__dirname, 'vacio.html'));
    r.video = await Promise.race([w.webContents.executeJavaScript(`(async()=>{
      const s=await navigator.mediaDevices.getDisplayMedia({video:true}); const v=document.createElement('video'); v.srcObject=s; v.muted=true; await v.play();
      await new Promise(r=>setTimeout(r,1500)); const c=document.createElement('canvas'); c.width=v.videoWidth; c.height=v.videoHeight; const x=c.getContext('2d'); x.drawImage(v,0,0);
      const d=x.getImageData(0,0,c.width,c.height).data; let n=0; for(let i=0;i<d.length;i+=4) if(d[i]>170&&d[i+1]<120&&d[i+2]>110) n++; return +(n/(d.length/4)).toFixed(3)})()`, true), new Promise((r) => setTimeout(() => r('sin respuesta'), 12000))]);
    console.log('GRAB ' + JSON.stringify(r));
  } catch (e) { console.log('GRAB ' + JSON.stringify({ error: String(e) })); }
  app.exit(0);
});
