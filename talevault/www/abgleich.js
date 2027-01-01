/* Abgleich: Die App liest vom Handy, dieser Teil hält die Kopien im Hintergrund auf dem Stand des Pi. */
import{Z,ruf,netzHaken,meldung}from'./basis.js';
import{DAUER,FORM,lies,setze,schluessel,entferne,vormerken,wartend,senden,verwerfen}from'./lager.js';
export const A={zeit:0,fehlt:0,wartet:0,konflikte:0,pin:false};
const neu=[],anzeige=[];
/* beiNeuem: Die Liste hat sich geändert. beiAnzeige: Netz, Warteliste oder Fortschritt haben sich geändert. */
export const beiNeuem=f=>neu.push(f),beiAnzeige=f=>anzeige.push(f);
const zeigen=()=>anzeige.forEach(f=>f());
const fach=(pid,gid='')=>`${pid}/text/${gid}${gid&&'/'}`,marke=s=>`${FORM}.${s}`;
const sichern=async()=>{const pid=Z.ich;if(!pid)return;await setze(`${pid}/liste`,{zeit:A.zeit,geschichten:Z.liste});await setze('geraet',{profil:pid,profile:Z.profile,einst:Z.einst})};
export const vergessen=async pid=>{await entferne(`${pid}/`);for(const k of['geraet','pin','sperre','versuche'])await entferne(k)};

/* Alles vom Handy. Liefert false, wenn dort noch nichts liegt. */
export async function laden(pid){
  const g=await lies('geraet'),l=await lies(`${pid}/liste`);if(g?.profil!==pid||!l)return false;
  Z.profile=g.profile;Z.einst=g.einst;Z.liste=l.geschichten;A.zeit=l.zeit;await zaehlen(pid,true);return true}
async function zaehlen(pid,still){
  const l=await wartend(pid),n=l.filter(e=>e.konflikt).length;if(n>A.konflikte&&!still)meldung('Eine Stelle wurde auch woanders geändert. Unter Einstellungen wählst du, was gilt.');
  A.konflikte=n;A.wartet=l.length-n;return l}

/* ---------- Eigenes sofort zeigen, auch wenn der Pi es noch nicht hat ---------- */
function anwenden(k,e){
  const d=e.daten;
  if(e.art==='lesestand'){if(!k.lesestand||d.zeit>=k.lesestand.zeit){k.lesestand={block:d.block,zeichen:d.zeichen,ende:d.ende,zeit:d.zeit};k.gelesen=e.gelesen||k.gelesen}}
  else if(e.art==='markierungen'){k.markierungen=k.markierungen.filter(m=>m.block!==d.block||m.art!==d.art);if(!d.weg)k.markierungen.push({block:d.block,art:d.art,zeichen:d.zeichen||0,notiz:d.notiz||'',stelle:e.stelle||'',zeit:d.zeit})}}
/* Geänderte Absätze in den Text einsetzen. Was dort schon anders steht, bleibt unberührt. */
export const BRUCH='***',woerter=s=>s.replaceAll('*','').match(/[\p{L}\p{N}]+/gu)?.length||0;
export function textAnwenden(t,liste){
  const n=l=>l.reduce((s,b)=>s+woerter(b.s||''),0);
  for(const{daten:d}of liste)for(const k of t.text){const i=k.bloecke.findIndex(b=>b.id===d.block),b=k.bloecke[i];if(!b||(b.t==='p'?b.s:BRUCH)!==d.vorher)continue;
    k.bloecke.splice(i,1,...d.neu.map(x=>({...x})));k.worte+=n(d.neu)-n([b]);k.teile[0].anfang=(k.bloecke.find(b=>b.t==='p')?.s||'').slice(0,160);break}
  return t}
const eigenes=async(pid,gid)=>(await wartend(pid,true)).filter(e=>e.art==='text'&&e.gid===gid&&!e.konflikt&&!e.fehlt);
const neueId=n=>[...crypto.getRandomValues(new Uint8Array(n))].map(x=>x.toString(16).padStart(2,'0')).join('');
/* Einen Absatz ersetzen, teilen oder (ohne texte) löschen. Die ID behält der Absatz, der dem alten am ähnlichsten ist. */
export async function absatzAendern(g,b,texte){
  const worte=s=>new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu)),alt=worte(b.s||''),p=texte.map((s,i)=>[s===BRUCH?-1:[...worte(s)].filter(w=>alt.has(w)).length,-i]).sort((x,y)=>y[0]-x[0]||y[1]-x[1])[0],erbe=p&&-p[1];
  const d={kennung:neueId(12),block:b.id,vorher:b.t==='p'?b.s:BRUCH,neu:texte.map((s,i)=>({id:i===erbe?b.id:neueId(5),...(s===BRUCH?{t:'b'}:{t:'p',s})})),zeit:Date.now()};
  await aendern(g.id,'text',d);textAnwenden(g,[{daten:d}]);return d.neu.length}
/* Beide Fassungen einer Stelle liegen vor, ein Mensch hat gewählt. */
export async function entscheiden(e,meine){
  if(meine){const d={...e.daten,kennung:neueId(12),vorher:e.jetzt,zeit:Date.now()};await aendern(e.gid,'text',d)}
  await verwerfen(e);await zaehlen(e.pid,true);zeigen()}
export async function aendern(gid,art,daten,mehr={}){
  const pid=Z.ich,e={k:[pid,gid,art,...(art==='markierungen'?[daten.block,daten.art]:art==='text'?[daten.zeit,daten.kennung]:[])].join('|'),pid,gid,art,daten,...mehr};
  await vormerken(e);const k=Z.liste.find(g=>g.id===gid);if(k)anwenden(k,e);await sichern();await zaehlen(pid);zeigen();
  navigator.serviceWorker?.ready.then(r=>r.sync?.register('abgleich')).catch(()=>{});art==='text'?abgleich().catch(()=>{}):nachmelden()}
export const schriftbild=lesen=>aendern('','lesen',{lesen,zeit:Date.now()});
async function nachmelden(){const pid=Z.ich,c=await senden(pid);if(Z.ich!==pid)return c;await zaehlen(pid);if(c)abgleich().catch(()=>{});zeigen();return c}

/* ---------- Abgleich ---------- */
let schmutzig=false,lauf=null,laedt=null;
netzHaken.push(was=>{if(was==='geaendert')schmutzig=true;else zeigen()});
export const abgleich=()=>lauf??=(async()=>{
  const pid=Z.ich;if(!pid)return;const vorher=A.wartet,war=schmutzig;await senden(pid);schmutzig=false;
  let r;try{r=await ruf('GET','/abgleich',undefined,{frist:20000})}catch(e){schmutzig||=war;throw e}
  if(Z.ich!==pid)return;const offen=await wartend(pid),alt=new Map(Z.liste.map(g=>[g.id,g]));
  for(const k of r.geschichten){const a=alt.get(k.id);if(a?.lesestand&&a.lesestand.zeit>(k.lesestand?.zeit||0))Object.assign(k,{lesestand:a.lesestand,gelesen:a.gelesen});offen.filter(e=>e.gid===k.id).forEach(e=>anwenden(k,e))}
  const l=offen.find(e=>e.art==='lesen');if(l)r.ich.lesen=l.daten.lesen;
  const anders=JSON.stringify([Z.liste,Z.profile])!==JSON.stringify([r.geschichten,r.profile]);
  Z.profile=r.profile;Z.einst=r.ich;Z.liste=r.geschichten;A.zeit=Date.now();await zaehlen(pid);A.pin=false;await sichern();if(Z.ich!==pid)return;
  if(vorher>1&&!A.wartet&&!A.konflikte&&Z.sicht!=='leser')meldung(`${vorher} Änderungen abgeglichen.`);
  if(anders)neu.forEach(f=>f());zeigen();texte(pid).catch(()=>{})
})().finally(()=>lauf=null);
/* Nach eigenen Änderungen auf dem Server wartet die Ansicht kurz auf den neuen Stand, sonst nie. */
export async function auffrischen(){
  if(!schmutzig&&A.zeit)return void abgleich().catch(()=>{});
  for(let i=0;i<3&&(schmutzig||!i);i++)await abgleich()}

/* Prüft bei jedem Abgleich, ob alle Texte vollständig da sind, lädt Fehlendes nach und löscht, was dieses Profil nicht mehr sehen darf. */
const texte=pid=>laedt??=(async()=>{
  if(!DAUER)return;const da=await schluessel(fach(pid)),soll=new Map(Z.liste.map(g=>[g.id,marke(g.stand)]));
  const teile=k=>k.slice(fach(pid).length).split('/');
  for(const k of da)if(!soll.has(teile(k)[0]))await entferne(k);
  const fehlt=[...soll].filter(([id,m])=>!da.includes(fach(pid,id)+m)).map(([id])=>id);A.fehlt=fehlt.length;zeigen();
  await Promise.all([1,2,3].map(async()=>{for(let id;(id=fehlt.shift());){
    try{const s=await ruf('GET',`/geschichten/${id}`);if(Z.ich!==pid)return;await textAblegen(pid,s)}catch(e){if(e?.code!=='geschichte'){fehlt.length=0;return}}A.fehlt--;zeigen()}}))
})().finally(()=>laedt=null);
async function textAblegen(pid,s){
  const{stand,kapitel,worte,zusammenfassung,original,text}=s,k=fach(pid,s.id)+marke(stand),alt=(await schluessel(fach(pid,s.id))).filter(x=>x!==k);
  await setze(k,{stand,kapitel,worte,zusammenfassung,original,text});for(const x of alt)await entferne(x);
  for(const e of await wartend(pid,true))if(e.gid===s.id&&e.fertig&&e.fertig<=stand)await verwerfen(e)}
/* Eine Antwort des Servers mit ganzer Geschichte übernehmen. */
export async function ablegen(s){
  const pid=Z.ich,{text,zusammenfassung,original,...karte}=s;(await wartend(pid)).filter(e=>e.gid===s.id).forEach(e=>anwenden(karte,e));
  await textAblegen(pid,s);const i=Z.liste.findIndex(g=>g.id===s.id);if(i<0)Z.liste.unshift(karte);else Z.liste[i]=karte;await sichern();return textAnwenden({...karte,zusammenfassung,original,text},await eigenes(pid,s.id))}

/* Eine ganze Geschichte: vom Handy. Den Pi fragt die App nur, wenn die Kopie fehlt oder als veraltet bekannt ist. */
const kopie=async id=>{const k=(await schluessel(fach(Z.ich,id)))[0];return k&&k.split('/').pop().startsWith(FORM+'.')?textAnwenden(await lies(k),await eigenes(Z.ich,id)):null};
export async function buch(id){
  const k=Z.liste.find(g=>g.id===id),t=await kopie(id),da=k&&t&&{...k,...t};
  if(da&&!schmutzig&&t.stand===k.stand)return da;
  try{return await ablegen(await ruf('GET',`/geschichten/${id}`,undefined,{frist:da?5000:30000}))}catch(e){if(e?.code==='netz'&&da)return da;if(e?.code==='netz')throw{code:'fehlt'};throw e}}

/* Suche auf dem Handy, wie auf dem Server: ein Treffer je Kapitel. null: Es fehlen noch Texte. */
export async function suchen(q,weiter){
  const klein=q.toLowerCase(),out=[];if(!DAUER)return null;
  for(const g of Z.liste){const t=await kopie(g.id);if(!weiter())return[];if(!t)return null;
    for(const k of t.text){const b=k.bloecke.find(b=>b.s?.replaceAll('*','').toLowerCase().includes(klein));if(!b)continue;const s=b.s.replaceAll('*',''),i=s.toLowerCase().indexOf(klein),von=Math.max(0,i-50),bis=i+q.length+70;
      out.push({id:g.id,kapitel:k.titel||k.nummer,stelle:(von?'… ':'')+s.slice(von,bis).trim()+(bis<s.length?' …':'')});if(out.length>=60)return out}}
  return out}

const faellig=()=>{if(!document.hidden&&Z.ich&&Z.sicht!=='sperre')abgleich().catch(()=>{})};
addEventListener('online',faellig);document.addEventListener('visibilitychange',()=>setTimeout(faellig,50));
addEventListener('offline',()=>{Z.netz=false;zeigen()});
setInterval(()=>{if(!Z.netz||A.wartet||Date.now()-A.zeit>300000)faellig()},30000);
