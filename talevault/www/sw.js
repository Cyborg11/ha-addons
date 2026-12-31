/* Service Worker, Phase 1a: nimmt nur Geteiltes aus dem Android-Menü an. Offline-Lesen kommt in Phase 2.
   Die Datei bleibt auf dem Handy, bis jemand entsperrt hat, und wird beim Öffnen des Imports hier gelöscht. */
addEventListener('install',()=>skipWaiting());
addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('fetch',e=>{
  if(e.request.method!=='POST'||new URL(e.request.url).pathname!=='/teilen')return;
  e.respondWith((async()=>{
    let ziel='/?teilen=1';
    try{
      const f=await e.request.formData(),d=f.getAll('datei').filter(x=>x instanceof File),t=d.length?await d[0].text():f.get('text')||'';
      if(!t.trim()||t.length>5e6)throw 0;
      await(await caches.open('geteilt')).put('/geteilt',new Response(t));
      if(d.length>1)ziel='/?teilen=mehrere';
    }catch{ziel='/?teilen=fehler'}
    return Response.redirect(ziel,303)})());
});
