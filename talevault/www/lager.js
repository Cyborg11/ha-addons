/* Das Lager auf dem Handy: Kopien zum Lesen und die Warteliste mit Änderungen. Läuft in der Seite und im Service Worker.
   Kopien bleiben nur auf Geräten mit Touchbedienung liegen. Am PC stehen sie im Arbeitsspeicher, denn dort sitzen vielleicht beide am selben Konto. */
export const DAUER=typeof matchMedia==='undefined'||matchMedia('(pointer:coarse)').matches;
/* Ändert sich, was der Server zu einem Text liefert, hochzählen: Dann holt das Handy alle Texte neu. */
export const FORM=1;
const fluechtig=new Map();
const offen=new Promise(r=>{try{const a=indexedDB.open('talevault',1);a.onupgradeneeded=()=>{a.result.createObjectStore('daten');a.result.createObjectStore('warten',{keyPath:'k'})};a.onsuccess=()=>r(a.result);a.onerror=()=>r(null)}catch{r(null)}});
const ersatz=new Map();  // Warteliste, falls der Browser kein Lager hergibt
async function tx(fach,art,f){const d=await offen;return new Promise((gut,schlecht)=>{const t=d.transaction(fach,art),a=f(t.objectStore(fach));t.oncomplete=()=>gut(a?.result);t.onerror=t.onabort=()=>schlecht(t.error||Error('Lager'))})}
const bereich=p=>IDBKeyRange.bound(p,p+'\uffff'),mitDb=async()=>DAUER&&!!await offen,unter=p=>[...fluechtig.keys()].filter(k=>k.startsWith(p));
export const lies=async k=>await mitDb()?tx('daten','readonly',s=>s.get(k)):fluechtig.get(k);
export const setze=async(k,v)=>{if(await mitDb())await tx('daten','readwrite',s=>{s.put(v,k)});else fluechtig.set(k,structuredClone(v))};
export const schluessel=async p=>await mitDb()?tx('daten','readonly',s=>s.getAllKeys(bereich(p))):unter(p);
export const entferne=async p=>{if(await mitDb())await tx('daten','readwrite',s=>{s.delete(bereich(p))});else unter(p).forEach(k=>fluechtig.delete(k))};
export const fluechtigLeeren=()=>fluechtig.clear();

/* ---------- Warteliste: Jede Stelle hat einen Eintrag, der jüngste ersetzt den alten ---------- */
export async function vormerken(e){if(await offen)await tx('warten','readwrite',s=>{s.put(e)});else ersatz.set(e.k,e)}
export const wartend=async pid=>(await offen?await tx('warten','readonly',s=>s.getAll()):[...ersatz.values()]).filter(e=>!pid||e.pid===pid);
/* Nur entfernen, was wirklich bestätigt ist: Während des Sendens kann eine neuere Fassung dazugekommen sein. */
async function erledigt(e,neu){
  if(!await offen){if(ersatz.get(e.k)?.daten.zeit===e.daten.zeit)neu?ersatz.set(e.k,neu):ersatz.delete(e.k);return}
  await tx('warten','readwrite',s=>{const a=s.get(e.k);a.onsuccess=()=>{if(a.result?.daten.zeit===e.daten.zeit)neu?s.put(neu):s.delete(e.k)}})}
export const verwerfen=e=>erledigt(e);
/* Schickt alles Wartende. Doppelt schadet nicht, der Server nimmt nur Jüngeres. Liefert den Fehler, der aufgehalten hat, sonst ''. */
let lauf=null;
export function senden(pid){return lauf=(lauf||Promise.resolve()).then(()=>los(pid),()=>los(pid))}
async function los(pid){
  for(const e of await wartend(pid)){
    if(e.art==='lesen'&&!pid)continue;  // Einstellungen nimmt der Server nur entsperrt an
    let r,d;try{r=await fetch(e.art==='lesen'?'/api/ich':`/api/geschichten/${e.gid}/${e.art}`,{method:e.art==='lesen'?'PATCH':'PUT',keepalive:true,signal:AbortSignal.timeout(15000),headers:{'X-TaleVault':'1','Content-Type':'application/json'},
      body:JSON.stringify(e.art==='lesen'?{lesen:e.daten.lesen}:{...e.daten,profil:e.pid})});d=(await r.json())?.detail?.code}catch{return'netz'}
    if(r.ok)await erledigt(e);
    else if(d==='profil')continue;
    else if(['geschichte','stelle','eingabe'].includes(d))await erledigt(e,e.daten.notiz?{...e,fehlt:true}:null);  // Geschriebenes geht nie still verloren
    else return d||'netz'}
  return''}
