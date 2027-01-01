/* Regal: ein Buch auf dem Tisch, die Sammlung darunter, Suche in allen Texten */
import{$,$$,el,Z,ruf,zu,klamm,ruhig,ansicht,mehrzahl,minuten,meldung,wechsel,erklaere,zahl}from'./basis.js';
import{einband,einbandbild,papierfarben,hoehe,hell,bandfarben,hintergrund,hintergrundRegal,bandrgb}from'./einband.js';
import{bandOrt,haengen,bandWeg}from'./band.js';
import{vorladen}from'./leser.js';
import{A,auffrischen,suchen,beiNeuem,beiAnzeige}from'./abgleich.js';
const breit=matchMedia('(min-width:900px),(min-width:640px) and (max-height:560px)');
let filter='alle',treffer=null,lauf=0;
const passt=g=>(filter==='alle'||(filter==='wir')===(g.sichtbarkeit!=='privat'))&&(!treffer||treffer.has(g.id));
/* Oben liegt das gewählte Buch, nach dem Start das zuletzt gelesene. */
const jetzt=()=>Z.liste.find(g=>g.id===Z.cur)||Z.liste.reduce((a,g)=>(g.lesestand?.zeit||0)>(a?.lesestand?.zeit||0)?g:a,Z.liste[0]);

function zeigeBuch(){
  const g=jetzt();if(!g)return;Z.cur=g.id;
  const t=$('tisch').getBoundingClientRect(),bh=klamm(Math.min(t.height-26,(t.width-90)*1.5),110,breit.matches?520:400),k=$('buch'),f=papierfarben(g),p=einbandbild(g);
  for(const[n,v]of Object.entries({'--bh':bh+'px','--bb':bh*.667+'px','--d':klamm(13+g.worte/1300,14,48)+'px','--b0':f[0],'--papierbild':p?`url(${p})`:'none'}))k.style.setProperty(n,v);
  $('vorn').replaceChildren(einband(g));k.setAttribute('aria-label',`${g.titel} öffnen`);
  $('uTitel').textContent=fortschritt(g);$('buch').querySelector('.seite b').textContent=g.titel;
  $('uText').textContent=!localStorage.getItem('tv-band')?HINWEIS:[g.sichtbarkeit!=='privat'?g.meine?'Gemeinsam':`Von ${name(g.besitzer)} geteilt`:'Nur für dich',g.status==='offen'&&'unfertig',g.reihe&&(g.band?`${g.reihe}, Band ${g.band}`:g.reihe)].filter(Boolean).join(', ');
  // Der Text steht neben dem Band, nicht darunter
  $('unter').style.paddingLeft=$('buch').querySelector('.anker').getBoundingClientRect().left-$('unter').getBoundingClientRect().left+22+'px';haengen();const u=$('unter').getBoundingClientRect().top/innerHeight;hintergrundRegal(u-.17,u+.005);hintergrund('regal',g)}
const HINWEIS='Zieh am Band, um zu lesen';
/* Wie weit dieses Profil ist. */
export const fertig=g=>!!g.gelesen&&g.gelesen.kapitel>=g.kapitel-1&&g.gelesen.anteil>=1;
export const fortschritt=g=>!g.gelesen?`${mehrzahl(g.kapitel,'Kapitel','Kapitel')}, ${minuten(g.worte)}`:fertig(g)?`Gelesen, ${mehrzahl(g.kapitel,'Kapitel','Kapitel')}`:`Kapitel ${Math.min(g.kapitel,g.gelesen.kapitel+1+(g.gelesen.anteil>=1))} von ${zahl(g.kapitel)}, noch ${minuten(g.gelesen.rest)}`;
export const name=id=>Z.profile.find(p=>p.id===id)?.name||'';

function ruecken(g,rh){
  let w=Math.round(klamm(25+g.worte/900,33,78));const offen=g.status==='offen',hh=hoehe(g),platz=rh*hh-(offen?76:52),n=g.titel.length;
  let fs=Math.min(w*.5,platz/(n*.56),22);const zwei=fs<14.5;
  if(zwei){w=Math.max(w,42);fs=Math.min((w-(offen?6:4))*.4,platz/(Math.max(n*.36,Math.max(...g.titel.split(' ').map(q=>q.length))*.6)),19)}
  if(fs<13)w=Math.max(w,3*13*1.12+(offen?10:6));
  const f=papierfarben(g),[p1,p2]=bandfarben(g),r=el('button',{className:'r'+(offen?' offen':''),title:g.titel},el('b',{textContent:g.titel,lang:'de'}));
  r.setAttribute('aria-label',`${g.titel}, ${g.sichtbarkeit==='privat'?'nur für dich':'gemeinsam'}${offen?', unfertig':''}`);
  for(const[k,v]of Object.entries({'--w':w+'px','--hh':hh,'--c':f[0],'--ct':hell(f[0])?'#2a1726':'#fff4ea','--fs':Math.max(13,fs)+'px','--p1':p1,'--p2':p2}))r.style.setProperty(k,v);
  if(zwei)r.firstChild.style.whiteSpace='normal';r.dataset.id=g.id;r.onclick=()=>g.id===Z.cur?zu('geschichte',g.id):waehle(g.id);return el('li',{},r)}
function zeigeRegal(){
  const leer=!Z.liste.length;$('leer').hidden=!leer;$('v-regal').classList.toggle('ohne',leer);for(const e of[$('tisch'),$('unter')])e.hidden=leer;$$('.filter,.bord').forEach(e=>e.hidden=leer);
  if(leer){hintergrundRegal(.05,.36);return hintergrund('regal',{titel:'TaleVault'})}
  const rh=parseFloat(getComputedStyle($('ruecken')).height)-39||190,neu=el('button',{className:'r neu',textContent:'+',onclick:()=>zu('import')});neu.setAttribute('aria-label','Geschichte importieren');neu.style.setProperty('--w','60px');neu.style.setProperty('--hh',.86);
  $('ruecken').replaceChildren(...Z.liste.map(g=>ruecken(g,rh)),el('li',{},neu));zeigeBuch();markieren()}
function markieren(rollen){
  for(const r of $$('#ruecken [data-id]')){const da=passt(Z.liste.find(g=>g.id===r.dataset.id));r.classList.toggle('weg',!da);r.disabled=!da;r.classList.toggle('da',r.dataset.id===Z.cur)}
  if(rollen)$$('#ruecken [data-id]').find(r=>!r.disabled)?.scrollIntoView({inline:'center',block:'nearest',behavior:ruhig?'auto':'smooth'})}
async function waehle(id){
  if(id===Z.cur||!id)return;const n=$$('#ruecken [data-id]').find(r=>r.dataset.id===id),k=$('buch');if(n)n.style.viewTransitionName='buch';
  const v=wechsel(()=>{if(n)n.style.viewTransitionName='';k.style.viewTransitionName='buch';Z.cur=id;zeigeBuch();markieren()});await v.finished.catch(()=>{});k.style.viewTransitionName=''}
const nachbar=d=>{const l=Z.liste.filter(passt),i=l.findIndex(g=>g.id===Z.cur);return l[klamm(i+d,0,l.length-1)]?.id};

{const k=$('buch');let p=null;
 k.addEventListener('pointerdown',e=>{p=e.clientX;k.setPointerCapture(e.pointerId)});
 k.addEventListener('pointerup',e=>{const d=e.clientX-p;p=null;if(Math.abs(d)>50)waehle(nachbar(d<0?1:-1));else if(Math.abs(d)<10)zu('geschichte',Z.cur)});
 k.addEventListener('pointercancel',()=>p=null);
 k.addEventListener('click',e=>{if(e.detail===0)zu('geschichte',Z.cur)});  // Tastatur und Vorleseprogramme
 addEventListener('keydown',e=>{if(Z.sicht==='regal'&&!/INPUT|TEXTAREA/.test(e.target.tagName)&&(e.key==='ArrowRight'||e.key==='ArrowLeft'))waehle(nachbar(e.key==='ArrowRight'?1:-1))})}
$$('.filter button').forEach(b=>b.onclick=()=>{filter=b.dataset.f;$$('.filter button').forEach(x=>x.setAttribute('aria-pressed',x===b));markieren(true);if(!Z.liste.some(passt))meldung('Hier steht noch nichts.')});

/* Titel, Reihe und Tags sofort, danach der Text: auf dem Handy, solange dort alles liegt, sonst auf dem Server. */
let warte=0;
$('suche').oninput=()=>{clearTimeout(warte);const q=$('suche').value.trim(),n=++lauf;if(!q){treffer=null;$('treffer').hidden=true;$('treffer').replaceChildren();haengen();return markieren()}
  const k=q.toLowerCase(),t=Z.liste.filter(g=>[g.titel,g.reihe,...g.tags].some(x=>x.toLowerCase().includes(k))).map(g=>({id:g.id,stelle:''}));zeigeTreffer(t);
  if(q.length>1)warte=setTimeout(async()=>{try{const s=await suchen(q,()=>n===lauf)??await ruf('POST','/suche',{text:q});if(n===lauf)zeigeTreffer([...t,...s],true)}catch(e){if(n===lauf&&e.code==='netz')meldung('Der Text lässt sich gerade nicht durchsuchen.')}},250)};
function zeigeTreffer(l,fertig){treffer=new Set(l.map(t=>t.id));$('treffer').hidden=false;haengen();
  $('treffer').replaceChildren(...l.flatMap(t=>{const g=Z.liste.find(x=>x.id===t.id);return g?[el('li',{},el('button',{onclick:()=>zu('geschichte',g.id)},el('b',{textContent:g.titel}),t.stelle&&el('p',{textContent:`${t.kapitel}: ${t.stelle}`})))]:[]}));
  if(!l.length)$('treffer').append(el('li',{className:'leise',textContent:fertig?'Nichts gefunden.':'Suche läuft'}));markieren(true)}
export function regalLeeren(){lauf++;clearTimeout(warte);Z.liste=[];treffer=null;$('suche').value='';$('treffer').hidden=true;$('treffer').replaceChildren();$('ruecken').replaceChildren();$('vorn').replaceChildren();$('uTitel').textContent=$('uText').textContent='';$('buch').removeAttribute('aria-label')}
/* Still, solange alles gut ist. Die Abfrage hält das Regal nicht auf. */
/* Neues vom Pi erscheint von selbst, aber nicht mitten in einer Bewegung oder Suche. */
beiNeuem(()=>{if(Z.sicht==='regal'&&!$('v-regal').hidden&&!document.body.classList.contains('belegt')&&$('treffer').hidden&&!$('buch').classList.contains('zieht'))zeigeRegal()});
beiAnzeige(()=>{const t=A.pin?'PIN für den Abgleich':A.konflikte?'Zwei Fassungen':Z.netz?'':'Offline';$('bNetz').hidden=!t;$('bNetz').lastElementChild.textContent=t;if(t)$('bWarn').hidden=true});
async function warnen(){if(!Z.netz)return;try{const s=await ruf('GET','/sicherung'),t=s.uebernommen?'Aus Sicherung zurückgeholt':s.warnung?s.letzte?`Seit ${s.tage} Tagen nicht gesichert`:'Noch nie gesichert':'';$('bWarn').textContent=t;$('bWarn').hidden=!t}catch{}}
ansicht('regal',async()=>{warnen();try{await auffrischen()}catch(e){if(e?.code!=='netz')throw e}
  const zurueck=Z.vorher==='leser';return()=>{zeigeRegal();if(zurueck)zuklappen()}});

/* ---------- Aufschlagen: Das Band zieht den Deckel auf, das Buch wächst bis an den Rand ---------- */
const setzeZug=z=>$('buch').style.setProperty('--zug',z);
const flugbahn=()=>{const r=$('buch').getBoundingClientRect(),g=Math.max(innerWidth/r.width,innerHeight/r.height)*1.12;return[{transform:'none'},{transform:`translate(${innerWidth/2-r.left-r.width/2}px,${innerHeight/2-r.top-r.height/2}px) scale(${g})`}]};
const FLUG={duration:ruhig?0:680,easing:'cubic-bezier(.6,0,.25,1)',fill:'both'};
async function aufschlagen(){
  const id=Z.cur,b=document.body,k=$('buch');if(!id||b.classList.contains('belegt'))return;b.classList.add('belegt');$('v-regal').classList.add('auf');localStorage.setItem('tv-band','1');bandWeg();
  const text=vorladen(id);setzeZug(2.9);const f=k.animate(flugbahn(),FLUG);
  try{await Promise.all([text,f.finished]);if(Z.sicht==='regal')await zu('leser',id)}
  catch(e){if(!['gesperrt','anmelden'].includes(e?.code))meldung(erklaere(e||{}));f.reverse();await f.finished.catch(()=>{})}
  f.cancel();setzeZug(0);$('v-regal').classList.remove('auf');b.classList.remove('belegt');if(Z.sicht==='regal')haengen()}
async function zuklappen(){const k=$('buch'),b=document.body;if(ruhig||!Z.liste.length)return;b.classList.add('belegt');$('v-regal').classList.add('auf');k.classList.add('zieht');setzeZug(2.9);const f=k.animate(flugbahn(),{...FLUG,direction:'reverse'});
  setTimeout(()=>{k.classList.remove('zieht');setzeZug(0)},250);await f.finished.catch(()=>{});f.cancel();$('v-regal').classList.remove('auf');b.classList.remove('belegt');haengen()}
bandOrt('regal',{wo:()=>{const g=jetzt();if(!g||!$('treffer').hidden||$('v-regal').hidden)return null;const a=$('buch').querySelector('.anker').getBoundingClientRect();return{x:a.left,y:a.top-6,laenge:breit.matches?110:74,farben:bandrgb(g),name:`${g.titel} lesen`}},
  fasst:()=>$('buch').classList.add('zieht'),zieht:(g,satt)=>{setzeZug(klamm(g/105,0,1.15));if(g>8)$('uText').textContent=satt?'Loslassen und lesen':'Weiter ziehen'},
  los:satt=>{$('buch').classList.remove('zieht');if(satt)return aufschlagen();setzeZug(0);zeigeBuch()}});
$('bErste').onclick=()=>zu('import');
let mt=0;addEventListener('resize',()=>{clearTimeout(mt);mt=setTimeout(()=>{if(Z.sicht==='regal')zeigeRegal();else hintergrund(Z.sicht)},120)});
