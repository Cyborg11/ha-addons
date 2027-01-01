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
export const lies=async k=>await mitDb()?tx('daten','readonly',s=>s.get(k)):structuredClone(fluechtig.get(k));
export const setze=async(k,v)=>{if(await mitDb())await tx('daten','readwrite',s=>{s.put(v,k)});else fluechtig.set(k,structuredClone(v))};
export const schluessel=async p=>await mitDb()?tx('daten','readonly',s=>s.getAllKeys(bereich(p))):unter(p);
export const entferne=async p=>{if(await mitDb())await tx('daten','readwrite',s=>{s.delete(bereich(p))});else unter(p).forEach(k=>fluechtig.delete(k))};
export const fluechtigLeeren=()=>fluechtig.clear();

/* ---------- Warteliste: Jede Stelle hat einen Eintrag, der jüngste ersetzt den alten ---------- */
export async function vormerken(e){if(await offen)await tx('warten','readwrite',s=>{s.put(e)});else ersatz.set(e.k,e)}
/* Text zuerst: Eine Notiz kann an einem Absatz hängen, den erst die Änderung davor anlegt. alle: auch Bestätigtes, das noch nicht in der Kopie steht. */
export const wartend=async(pid,alle)=>(await offen?await tx('warten','readonly',s=>s.getAll()):[...ersatz.values()].sort((a,b)=>a.k<b.k?-1:1))
  .filter(e=>(!pid||e.pid===pid)&&(alle||!e.fertig)).sort((a,b)=>(b.art==='text')-(a.art==='text'));
/* Nur entfernen, was wirklich bestätigt ist: Während des Sendens kann eine neuere Fassung dazugekommen sein. */
async function erledigt(e,neu){
  if(!await offen){if(ersatz.get(e.k)?.daten.zeit===e.daten.zeit)neu?ersatz.set(e.k,neu):ersatz.delete(e.k);return}
  await tx('warten','readwrite',s=>{const a=s.get(e.k);a.onsuccess=()=>{if(a.result?.daten.zeit===e.daten.zeit)neu?s.put(neu):s.delete(e.k)}})}
export const verwerfen=e=>erledigt(e);
/* Abgelehnt, weil die Stelle woanders geändert wurde: Was darauf aufbaut, gehört zur selben Entscheidung. */
async function falten(e,weg){
  const ids=new Set([e.daten.block,...e.daten.neu.map(b=>b.id)]);
  for(const f of await wartend(e.pid)){
    if(f.art!=='text'||f.gid!==e.gid||f.k<=e.k||!ids.has(f.daten.block))continue;
    const i=e.daten.neu.findIndex(b=>b.id===f.daten.block);if(i<0)continue;
    e.daten.neu.splice(i,1,...f.daten.neu);f.daten.neu.forEach(b=>ids.add(b.id));weg.add(f.k);await verwerfen(f)}
  return e}
const ZIEL={lesen:['PATCH',()=>'/api/ich',e=>({lesen:e.daten.lesen})],text:['POST',e=>`/api/geschichten/${e.gid}/text`]},geschrieben=e=>e.art==='text'||e.daten.notiz;
/* Schickt alles Wartende. Doppelt schadet nicht, der Server nimmt nur Jüngeres. Liefert den Fehler, der aufgehalten hat, sonst ''. */
let lauf=null;
export function senden(pid){return lauf=(lauf||Promise.resolve()).then(()=>los(pid),()=>los(pid))}
async function los(pid){
  const liste=await wartend(pid),weg=new Set();
  for(const e of liste){
    if(e.konflikt||weg.has(e.k)||ZIEL[e.art]&&!pid)continue;  // Text und Einstellungen nimmt der Server nur entsperrt an
    const[art,pfad,rumpf]=ZIEL[e.art]||['PUT',()=>`/api/geschichten/${e.gid}/${e.art}`];
    let r,d,j;try{const b=JSON.stringify(rumpf?rumpf(e):{...e.daten,profil:e.pid});r=await fetch(pfad(e),{method:art,keepalive:b.length<20000,signal:AbortSignal.timeout(15000),headers:{'X-TaleVault':'1','Content-Type':'application/json'},
      body:b});j=await r.json();d=j?.detail?.code}catch{return'netz'}
    if(r.ok)await erledigt(e,e.art==='text'?{...e,fehlt:false,fertig:j.stand}:null);
    else if(d==='konflikt')await erledigt(e,{...await falten(e,weg),konflikt:true,jetzt:j.detail.jetzt});
    else if(d==='stelle'&&e.art!=='text'&&(await wartend(e.pid)).some(f=>f.art==='text'&&f.gid===e.gid))continue;  // der Absatz ist noch unterwegs
    else if(d==='profil')continue;
    else if(['geschichte','stelle','eingabe','nur_lesen'].includes(d))await erledigt(e,geschrieben(e)?{...e,fehlt:true}:null);  // Geschriebenes geht nie still verloren
    else return d||'netz'}
  return''}
