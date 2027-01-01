/* Service Worker: hält die App selbst vor, nimmt Geteiltes aus dem Android-Menü an und meldet Wartendes im Hintergrund nach.
   Version und Dateiliste trägt der Server ein. Neue Fassungen laden im Hintergrund und gelten erst beim nächsten Start. */
import{senden}from'./lager.js';
const VERSION="",DATEIEN=[];
const FACH='app-'+VERSION,meine=async()=>(await caches.keys()).filter(k=>k.startsWith('app-'));
addEventListener('install',e=>e.waitUntil((async()=>{
  const erste=!(await meine()).length,c=await caches.open(FACH);
  try{await c.addAll(DATEIEN.map(d=>new Request(d,{cache:'reload'})))}catch(x){await caches.delete(FACH);throw x}
  if(erste)await skipWaiting()})()));
addEventListener('message',e=>{if(e.data==='los')skipWaiting()});
addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await meine())if(k!==FACH)await caches.delete(k);await clients.claim()})()));
addEventListener('sync',e=>{if(e.tag==='abgleich')e.waitUntil(senden())});
addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(u.origin!==location.origin)return;
  if(e.request.method==='POST'&&u.pathname==='/teilen')return e.respondWith(geteilt(e.request));
  if(e.request.method!=='GET'||u.pathname.startsWith('/api/')||u.pathname==='/health'||u.pathname==='/sw.js')return;
  e.respondWith((async()=>(await(await caches.open(FACH)).match(e.request.mode==='navigate'?'/':u.pathname))||fetch(e.request))())});
/* Die Dateien bleiben auf dem Handy, bis jemand entsperrt hat, und werden beim Öffnen des Imports hier gelöscht. */
async function geteilt(r){
  let ziel='/?teilen=1';
  try{
    const f=await r.formData(),d=f.getAll('datei').filter(x=>x instanceof File&&x.size),t=f.get('text')||'';
    if(!d.length){if(!t.trim())throw 0;d.push(new File([t],'geteilt.txt'))}
    await caches.delete('geteilt');const c=await caches.open('geteilt');
    await Promise.all(d.map((x,i)=>c.put('/geteilt/'+i,new Response(x,{headers:{'X-Name':encodeURIComponent(x.name)}}))));
  }catch{ziel='/?teilen=fehler'}
  return Response.redirect(ziel,303)}
