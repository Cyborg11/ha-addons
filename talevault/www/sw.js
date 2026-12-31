/* Service Worker: nimmt nur Geteiltes aus dem Android-Menü an. Offline-Lesen kommt in Phase 2.
   Die Dateien bleiben auf dem Handy, bis jemand entsperrt hat, und werden beim Öffnen des Imports hier gelöscht. */
addEventListener('install',()=>skipWaiting());
addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('fetch',e=>{
  if(e.request.method!=='POST'||new URL(e.request.url).pathname!=='/teilen')return;
  e.respondWith((async()=>{
    let ziel='/?teilen=1';
    try{
      const f=await e.request.formData(),d=f.getAll('datei').filter(x=>x instanceof File&&x.size),t=f.get('text')||'';
      if(!d.length){if(!t.trim())throw 0;d.push(new File([t],'geteilt.txt'))}
      await caches.delete('geteilt');const c=await caches.open('geteilt');
      await Promise.all(d.map((x,i)=>c.put('/geteilt/'+i,new Response(x,{headers:{'X-Name':encodeURIComponent(x.name)}}))));
    }catch{ziel='/?teilen=fehler'}
    return Response.redirect(ziel,303)})());
});
