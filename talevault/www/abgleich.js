/* Abgleich: Die App liest vom Handy, dieser Teil hält die Kopien im Hintergrund auf dem Stand des Pi. */
import{Z,ruf,netzHaken,meldung}from'./basis.js';
import{DAUER,FORM,lies,setze,schluessel,entferne,vormerken,wartend,senden}from'./lager.js';
export const A={zeit:0,fehlt:0,wartet:0,pin:false};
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
  Z.profile=g.profile;Z.einst=g.einst;Z.liste=l.geschichten;A.zeit=l.zeit;A.wartet=(await wartend(pid)).length;return true}

/* ---------- Eigenes sofort zeigen, auch wenn der Pi es noch nicht hat ---------- */
function anwenden(k,e){
  const d=e.daten;
  if(e.art==='lesestand'){if(!k.lesestand||d.zeit>=k.lesestand.zeit){k.lesestand={block:d.block,zeichen:d.zeichen,ende:d.ende,zeit:d.zeit};k.gelesen=e.gelesen||k.gelesen}}
  else if(e.art==='markierungen'){k.markierungen=k.markierungen.filter(m=>m.block!==d.block||m.art!==d.art);if(!d.weg)k.markierungen.push({block:d.block,art:d.art,zeichen:d.zeichen||0,notiz:d.notiz||'',stelle:e.stelle||'',zeit:d.zeit})}}
export async function aendern(gid,art,daten,mehr={}){
  const pid=Z.ich,e={k:[pid,gid,art,...(art==='markierungen'?[daten.block,daten.art]:[])].join('|'),pid,gid,art,daten,...mehr};
  await vormerken(e);const k=Z.liste.find(g=>g.id===gid);if(k)anwenden(k,e);await sichern();A.wartet=(await wartend(pid)).length;zeigen();
  navigator.serviceWorker?.ready.then(r=>r.sync?.register('abgleich')).catch(()=>{});nachmelden()}
export const schriftbild=lesen=>aendern('','lesen',{lesen,zeit:Date.now()});
async function nachmelden(){const pid=Z.ich,c=await senden(pid);if(Z.ich!==pid)return c;A.wartet=(await wartend(pid)).length;if(c)abgleich().catch(()=>{});zeigen();return c}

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
  Z.profile=r.profile;Z.einst=r.ich;Z.liste=r.geschichten;A.zeit=Date.now();A.wartet=offen.length;A.pin=false;await sichern();if(Z.ich!==pid)return;
  if(vorher>1&&!offen.length&&Z.sicht!=='leser')meldung(`${vorher} Änderungen abgeglichen.`);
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
  await setze(k,{stand,kapitel,worte,zusammenfassung,original,text});for(const x of alt)await entferne(x)}
/* Eine Antwort des Servers mit ganzer Geschichte übernehmen. */
export async function ablegen(s){
  const pid=Z.ich,{text,zusammenfassung,original,...karte}=s;(await wartend(pid)).filter(e=>e.gid===s.id).forEach(e=>anwenden(karte,e));
  await textAblegen(pid,s);const i=Z.liste.findIndex(g=>g.id===s.id);if(i<0)Z.liste.unshift(karte);else Z.liste[i]=karte;await sichern();return{...karte,zusammenfassung,original,text}}

/* Eine ganze Geschichte: vom Handy. Den Pi fragt die App nur, wenn die Kopie fehlt oder als veraltet bekannt ist. */
const kopie=async id=>{const k=(await schluessel(fach(Z.ich,id)))[0];return k&&k.split('/').pop().startsWith(FORM+'.')?lies(k):null};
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
