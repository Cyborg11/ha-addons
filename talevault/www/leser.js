/* Der Reader: Text als echtes HTML in Spalten, eine Spalte ist eine Seite. Vorlage ist referenz/lesemodus.html.
   Nur während des Umblätterns zeigt blatt.js ein Abbild der Seite. */
import{$,$$,el,Z,zu,tun,ansicht,beimGehen,ruhig,klamm,knopf,meldung,minuten}from'./basis.js';
import{bandrgb}from'./einband.js';
import{satz,auswahl}from'./geschichte.js';
import{aendern,absatzAendern,BRUCH,woerter,buch as holen,beiNeuem,schriftbild as schriftbildMerken}from'./abgleich.js';
import{lies,setze as lagern,entferne}from'./lager.js';
import{Blatt}from'./blatt.js';
import{bandOrt,haengen,bandWeg}from'./band.js';

const haus=$('v-leser'),buehne=$('buehne'),buch=$('lBuch'),streifen=$('lStreifen'),fluss=$('lFluss');
const L={W:0,H:0,pw:0,ph:0,ox:0,oy:0,breit:false,cur:0,n:1,max:0,papier:[1,1,1]};
let g=null,bl=[],els=[],frag=[],kap=[],marken=new Map(),rand=0,geladen=null,stelle={b:0,o:0};
const offen=()=>Z.sicht==='leser'&&!haus.hidden;

/* ---------- Schriftbild: gehört zum Profil ---------- */
const SYSTEM=matchMedia('(prefers-color-scheme:dark)');
const S=()=>({papier:'auto',schrift:'Literata',groesse:19,abstand:1.55,rand:1,satz:'block',blaettern:ruhig?'ohne':'papier',...Z.einst?.lesen});
const familie=()=>`"${S().schrift}",Georgia,serif`;
const farbe=v=>getComputedStyle(haus).getPropertyValue(v).trim();
function papier(){const p=S().papier;haus.dataset.papier=p==='auto'?SYSTEM.matches?'dunkel':'hell':p;L.papier=farbe('--paper').match(/[0-9a-f]{2}/gi).map(c=>parseInt(c,16)/255);blatt.leeren()}
const schriften=()=>Promise.race([Promise.all(['','italic ','600 '].map(a=>document.fonts.load(`${a}19px "${S().schrift}"`))).catch(()=>{}),new Promise(r=>setTimeout(r,2500))]).then(()=>grund.clear());
SYSTEM.addEventListener('change',()=>{if(offen()){papier();blatt.vorwaermen()}});

/* ---------- Text aufbauen ---------- */
const kname=k=>[k.nummer,k.titel].filter(Boolean).join(': ')||`Kapitel ${k.i+1}`;
function fuelle(i){
  const b=bl[i],e=els[i],m=marken.get(b.id+'|markierung');e.replaceChildren();let s=b.s,hin=e;
  if(m){hin=el('mark',{className:m.notiz?'notiz':''});e.append(hin)}
  if(b.erster&&/^[A-ZÄÖÜ]/.test(s)&&s.length>90){hin.append(el('span',{className:'cap',textContent:s[0]}));s=s.slice(1)}
  hin.append(...satz(s))}
function bauen(){
  bl=[];els=[];kap=[];
  for(const k of g.text){const x={nummer:k.nummer,titel:k.titel,id:k.id,worte:k.worte,i:kap.length,b:bl.length};kap.push(x);bl.push({t:'h',k:x});let erster=true;
    for(const b of k.bloecke){bl.push({...b,erster:b.t==='p'&&erster,worte:b.t==='p'?b.s.split(/\s+/).length:0});if(b.t==='p')erster=false}}
  bl.forEach((b,i)=>{let e;
    if(b.t==='h')e=el('section',{className:'ch'},b.k.nummer&&b.k.titel&&el('span',{textContent:b.k.nummer}),el('b',{textContent:b.k.titel||b.k.nummer||kname(b.k)}));
    else if(b.t==='b')e=el('p',{className:'br',textContent:'*   *   *'});
    else e=el('p',{className:b.erster||bl[i-1]?.t==='b'?'first':''});
    e.dataset.i=i;els.push(e);if(b.t==='p')fuelle(i)});
  fluss.replaceChildren(...els,el('p',{className:'end',textContent:g.status==='fertig'?'Ende':'Hier hört die Geschichte bisher auf.'}));
  $('lTitel').textContent=g.titel}

/* ---------- Seitenaufteilung ---------- */
const bereich=document.createRange();
function*textknoten(e){const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);while(w.nextNode())yield w.currentNode}
const seiteX=x=>Math.max(0,Math.floor((x+2)/L.pw)),links=()=>streifen.getBoundingClientRect().left;
const rasten=k=>klamm(L.breit?k-k%2:k,0,L.max);
function umbrechen(anker){
  const W=buehne.clientWidth,H=buehne.clientHeight;if(!W||!H)return;const s=S();
  L.W=W;L.H=H;L.breit=W>=820&&W/H>1.05;let pw,ph;
  if(L.breit){ph=Math.min(H-56,960);pw=Math.min((W-72)/2,ph*.7)}else if(W<=560){pw=W;ph=H}else{ph=H-48;pw=Math.min(W-48,ph*.72)}
  L.pw=pw=Math.floor(pw);L.ph=ph=Math.floor(ph);L.oy=Math.round((H-ph)/2);L.ox=L.breit?Math.round(W/2):Math.round((W-pw)/2);
  const zh=Math.round(s.groesse*s.abstand);rand=Math.round(klamm(pw*.088*s.rand,14,pw*.2));const oben=54,sb=pw-2*rand,sh=Math.floor((ph-oben-50)/zh)*zh;
  buch.style.cssText=`left:${L.breit?L.ox-pw:L.ox}px;top:${L.oy}px;width:${pw*(L.breit?2:1)}px;height:${ph}px`;
  fluss.style.cssText=`left:${rand}px;top:${oben}px;width:${sb}px;height:${sh}px;column-width:${sb}px;column-gap:${2*rand}px;font:${s.groesse}px/${zh}px ${familie()};--lh:${zh}px;--top:${Math.round(pw*.13)}px;--hl:${Math.round(s.groesse*1.98)}px`;
  fluss.className=s.satz==='block'?'just':'';haus.style.setProperty('--buchschrift',familie());
  for(const[id,x]of[['pgL',0],['furL',0],['pgR',L.breit?pw:0],['furR',L.breit?pw:0]]){$(id).style.left=x+'px';$(id).style.width=pw+'px'}
  for(const f of $$('.fur')){f.querySelector('.f').style.left=rand+'px';f.querySelector('.n').style.right=rand+'px'}
  const x0=links();
  frag=els.map(e=>{const r=e.getClientRects();let a=null,z=null;for(const q of r)if(q.height){a??=q;z=q}return a?[seiteX(a.left-x0),seiteX(z.left-x0)]:[0,0]});
  L.n=seiteX(fluss.lastChild.getBoundingClientRect().left-x0)+1;L.max=L.breit?(L.n-1)-(L.n-1)%2:L.n-1;
  kap.forEach((k,i)=>{k.seite=frag[k.b][0];k.bis=kap[i+1]?frag[kap[i+1].b][0]-1:L.n-1});
  blatt.leeren();const r=$('lRegler');r.max=L.max;r.step=L.breit?2:1;
  const tafel=$('lTafel');tafel.hidden=pw>=W;tafel.style.cssText=`left:${L.breit?L.ox-pw:L.ox}px;top:${L.oy}px;height:${ph}px;width:${pw*(L.breit?2:1)}px`;
  stelle=anker;gehe(seiteVon(anker),true)}

/* Ein Anker ist ein Absatz und das wievielte Zeichen darin. So übersteht die Stelle jede Schriftgröße. */
function zeichenSeite(e,o){for(const t of textknoten(e)){if(o<t.length){bereich.setStart(t,o);bereich.setEnd(t,o+1);return seiteX(bereich.getBoundingClientRect().left-links())}o-=t.length}return null}
const seiteVon=a=>els[a.b]?(a.o&&zeichenSeite(els[a.b],a.o))||frag[a.b][0]:0;
function ersterAuf(k){let lo=0,hi=frag.length-1;while(lo<hi){const m=lo+hi>>1;frag[m][1]>=k?hi=m:lo=m+1}return lo}
function ankerAuf(k){
  let i=ersterAuf(k);if(frag[i][0]>=k){while(bl[i].t!=='p'&&i<bl.length-1)i++;if(bl[i].t!=='p')while(i&&bl[i].t!=='p')i--;return{b:i,o:0}}
  let lo=0,hi=els[i].textContent.length-1;while(lo<hi){const m=lo+hi>>1;zeichenSeite(els[i],m)>=k?hi=m:lo=m+1}return{b:i,o:lo}}
const hier=()=>ankerAuf(L.cur);
const nachId=id=>bl.findIndex(b=>b.id===id);

/* ---------- Kopf und Fuß ---------- */
const kapitelAuf=k=>kap.findLast(x=>x.seite<=k)||kap[0];
function fuss(k){
  if(k<0||k>=L.n)return['','',''];const c=kapitelAuf(k);
  return[k===c.seite?'':c.titel||c.nummer||kname(c),`noch ${Math.max(1,Math.round(c.worte*(c.bis-k+1)/(c.bis-c.seite+1)/210))} Min. im Kapitel`,String(k+1)]}
function zeigen(){
  const k=L.cur;streifen.style.transform=`translateX(${-k*L.pw}px)`;$('furL').hidden=!L.breit;
  for(const[id,q]of L.breit?[['furL',k],['furR',k+1]]:[['furR',k]])fuss(q).forEach((t,i)=>$(id).children[i].textContent=t);
  $('pgR').style.boxShadow=L.breit?'inset 22px 0 22px -22px #0006':'none';$('pgL').style.boxShadow=L.breit?'inset -22px 0 22px -22px #0006':'none';
  const letzte=Math.min(k+(L.breit?2:1),L.n);$('lWo').textContent=kname(kapitelAuf(letzte-1));$('lSeite').textContent=`Seite ${letzte} von ${L.n}`;
  $('lRegler').value=k;$('lRegler').setAttribute('aria-valuetext',$('lSeite').textContent);$('lMerken').setAttribute('aria-pressed',!!zeichenHier())}
/* stelle wandert nur durch Blättern. Ein Umbruch in anderer Größe geht von ihr aus, sonst rutschte man jedes Mal ein Stück zurück. */
function gehe(k,still){L.cur=rasten(k);zeigen();if(!still){stelle=hier();geblaettert=true;merkeStand()}blatt.vorwaermen()}

/* ---------- Lesestand: kurz nach dem Blättern, spätestens beim Weggehen ---------- */
let warte=0,ungesendet=null,geblaettert=false;
/* Fortschritt wie auf dem Server (stand.py), damit Regal und Faden auch ohne Netz stimmen. */
function fortschrittBei(s){const i=g.text.findIndex(k=>k.bloecke.some(b=>b.id===s.block)),k=g.text[i];if(!k)return null;let hier=k.worte;
  if(!s.ende){hier=0;for(const b of k.bloecke){if(b.id===s.block){hier+=woerter(b.s.replaceAll('*','').slice(0,s.zeichen));break}hier+=woerter(b.s||'')}}
  return{kapitel:i,anteil:+(hier/(k.worte||1)).toFixed(4),rest:g.text.slice(i).reduce((n,x)=>n+x.worte,0)-hier}}
function merkeStand(){const a=stelle,b=bl[a.b];if(b?.t!=='p')return;ungesendet={block:b.id,zeichen:a.o,ende:L.cur>=L.max,zeit:Date.now()};clearTimeout(warte);warte=setTimeout(()=>standSenden(),1500)}
export async function standSenden(){if(entwurf.size)entwurfMerken();clearTimeout(warte);const s=ungesendet,id=g?.id;if(!s||!id)return;ungesendet=null;g.lesestand=s;await aendern(id,'lesestand',s,{gelesen:fortschrittBei(s)})}
/* Auf einem anderen Gerät weitergelesen: Solange hier noch niemand geblättert hat, springt das Buch dorthin. */
beiNeuem(()=>{const s=offen()&&!geblaettert&&Z.liste.find(x=>x.id===g?.id)?.lesestand;if(!s||s.zeit<=(g.lesestand?.zeit||0))return;const b=nachId(s.block);if(b<0)return;g.lesestand=s;stelle={b,o:s.zeichen};gehe(seiteVon(stelle),true)});
document.addEventListener('visibilitychange',()=>{if(document.hidden)standSenden();else if(offen()){geblaettert=false;wach()}});
let sperre=null;async function wach(){try{sperre=await navigator.wakeLock?.request('screen');if(!offen())schlaf()}catch{}}
const schlaf=()=>{sperre?.release().catch(()=>{});sperre=null};

/* ---------- Abbild einer Seite für das gebogene Blatt ---------- */
const grund=new Map();
function zeichne(k){
  const{pw,ph}=L,d=Math.min(devicePixelRatio||1,Math.sqrt(7e6/(pw*ph))),c=el('canvas',{width:Math.round(pw*d),height:Math.round(ph*d)}),x=c.getContext('2d',{alpha:false});
  x.scale(c.width/pw,c.height/ph);x.fillStyle=farbe('--paper');x.fillRect(0,0,pw,ph);
  // Grundlinie im echten Layout messen, damit Blatt und ruhende Seite deckungsgleich sind
  const basis=f=>{if(!grund.has(f)){const t=el('div'),i=el('i');t.style.cssText='position:absolute;left:0;top:0;visibility:hidden;font:'+f;t.style.lineHeight='18px';i.style.cssText='display:inline-block;width:1px;height:0';t.append('x',i);document.body.append(t);
    const b=i.getBoundingClientRect().bottom;bereich.setStart(t.firstChild,0);bereich.setEnd(t.firstChild,1);grund.set(f,[b-bereich.getBoundingClientRect().top,b-t.getBoundingClientRect().top]);t.remove()}return grund.get(f)};
  const px=v=>Math.floor(v*d+.05)/d,o=streifen.getBoundingClientRect(),X=o.left+k*pw,Y=o.top;
  const worte=e=>{for(const t of textknoten(e)){const s=getComputedStyle(t.parentElement),f=`${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`,a=basis(f)[0];x.font=f;x.fillStyle=s.color;
    const setze=(w,q)=>{const l=q.left-X;if(l>-4&&l<pw)x.fillText(w,l,px(q.top-Y+a))};
    for(const m of t.data.matchAll(/\S+/g)){bereich.setStart(t,m.index);bereich.setEnd(t,m.index+m[0].length);const r=bereich.getClientRects();
      if(r.length===1){setze(m[0],r[0]);continue}
      let teil='',q0=null;for(let i=0;i<m[0].length;i++){bereich.setStart(t,m.index+i);bereich.setEnd(t,m.index+i+1);const q=[...bereich.getClientRects()].filter(r=>r.width>.05).at(-1)||bereich.getBoundingClientRect();
        if(q0&&(Math.abs(q.top-q0.top)>4||q.left<q0.left-1)){setze(/[-–]$/.test(teil)?teil:teil+'-',q0);teil='';q0=null}q0??=q;teil+=m[0][i]}
      if(q0)setze(teil,q0)}}};
  if(k<L.n){
    for(let i=ersterAuf(k);i<els.length&&frag[i][0]<=k;i++){
      for(const m of els[i].querySelectorAll('mark'))for(const r of m.getClientRects()){x.fillStyle=farbe('--mark');x.fillRect(r.left-X,r.top-Y,r.width,r.height);if(m.className){x.fillStyle=farbe('--acc');x.fillRect(r.left-X,r.bottom-Y-2,r.width,2)}}
      worte(els[i])}
    if(k===L.n-1)worte(fluss.lastChild);
    const f=`normal 400 13px ${familie()}`,b=basis(f)[1],[h,l,nr]=fuss(k);x.font=f;x.fillStyle=farbe('--mute');x.fillText(l,rand,ph-34+b);x.textAlign='center';x.fillText(h,pw/2,18+b);x.textAlign='right';x.fillText(nr,pw-rand,ph-34+b)}
  if(L.breit){const l=k%2===0,v=x.createLinearGradient(l?pw:0,0,l?pw-22:22,0);v.addColorStop(0,'#0005');v.addColorStop(1,'#0000');x.fillStyle=v;x.fillRect(l?pw-22:0,0,22,ph)}
  return c}
const blatt=new Blatt($('lBlatt'),L,{zeichne,zeige:an=>buch.style.visibility=an?'':'hidden',fertig:ziel=>ziel===null?zeigen():gehe(ziel)});
function blaettern(d,phi=.27){
  blatt.ende(blatt.F?.ja);const ziel=L.cur+d*(L.breit?2:1);if(ziel<0||ziel>L.max)return;
  const a=S().blaettern;if(a==='papier'&&blatt.beginnen(d,phi))return blatt.legen(true,true);
  if(a==='schieben'){streifen.classList.add('schiebt');streifen.offsetWidth;setTimeout(()=>streifen.classList.remove('schiebt'),320)}
  gehe(ziel)}

/* ---------- Finger, Maus, Tastatur ---------- */
let P=null;const leiste=an=>{haus.classList.toggle('menue',an);$('lOben').inert=$('lUnten').inert=!an};leiste(false);
buehne.addEventListener('pointerdown',e=>{if(e.button||P)return;blatt.ende(blatt.F?.ja);
  P={id:e.pointerId,x:e.clientX,y:e.clientY,h:[],e:e.target.closest?.('[data-i]')};try{buehne.setPointerCapture(e.pointerId)}catch{}
  P.lang=setTimeout(()=>{if(P&&!P.d&&P.e&&(bl[P.e.dataset.i]?.t==='p'||darf()&&bl[P.e.dataset.i]?.t==='b')){const i=+P.e.dataset.i;P=null;navigator.vibrate?.(12);absatz(i)}},480)});
buehne.addEventListener('pointermove',e=>{if(!P||e.pointerId!==P.id)return;const dx=e.clientX-P.x,dy=e.clientY-P.y;P.h.push([e.clientX,e.timeStamp]);if(P.h.length>6)P.h.shift();
  if(!P.d&&Math.hypot(dx,dy)>9){clearTimeout(P.lang);leiste(false);if(Math.abs(dx)<Math.abs(dy)*.8){P.d=9;return}
    P.d=dx<0?1:-1;P.s=(P.y-L.oy)/L.ph>.42?1:-1;P.x0=P.x+(dx<0?-9:9);if(S().blaettern!=='papier'||!blatt.beginnen(P.d,.12*P.s))P.flach=true}
  const F=blatt.F;if(P.d&&P.d!==9&&!P.flach&&F){const d=e.clientX-P.x0,w=Math.atan2(P.y-e.clientY,Math.max(60,Math.abs(d)))*.55+.16*P.s,soll=P.s>0?klamm(w,.03,.5):klamm(w,-.5,-.03);
    F.phi+=(soll-F.phi)*.25;const z=klamm(-d/L.pw/.4,0,1);F.q=P.d>0?klamm(-d/(2*L.pw)+(L.breit?.18:.21)*z*z*(3-2*z),0,1):klamm(1-d/(L.breit?2*L.pw:L.pw)*.97,0,1);blatt.ziehen()}});
function los(e){
  if(!P||e.pointerId!==P.id)return;clearTimeout(P.lang);const p=P;P=null;if(p.d===9)return;
  if(!p.d){if(e.type==='pointercancel')return;if(haus.classList.contains('menue'))return leiste(false);
    const r=e.clientX/L.W;return r<.25?blaettern(-1,0):r>.6?blaettern(1,(e.clientY-L.oy)/L.ph>.42?.27:-.22):leiste(true)}
  const a=p.h[0],b=p.h.at(-1),v=a&&b&&b[1]>a[1]?(b[0]-a[0])/(b[1]-a[1]):0,ab=e.type==='pointercancel';
  if(p.flach){if(Math.abs(e.clientX-p.x)>30&&!blatt.F&&!ab)blaettern(p.d);return}
  const F=blatt.F;if(F)blatt.legen(!ab&&(p.d>0?v<-.3||F.q>.3&&v<.3:v>.3||F.q<.72&&v>-.3))}
buehne.addEventListener('pointerup',los);buehne.addEventListener('pointercancel',los);buehne.addEventListener('contextmenu',e=>e.preventDefault());
addEventListener('keydown',e=>{if(!offen())return;const zettel=!$('lSchatten').hidden;
  if(e.key==='Escape')return zettel?zettelZu():haus.classList.contains('menue')?leiste(false):undefined;
  if(zettel||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  if(['ArrowRight','PageDown'].includes(e.key)||e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();blaettern(1)}
  else if(['ArrowLeft','PageUp'].includes(e.key)){e.preventDefault();blaettern(-1)}
  else if(e.key==='Enter'&&e.target.tagName!=='BUTTON')leiste(!haus.classList.contains('menue'))});

/* ---------- Zettel von unten ---------- */
let waechter=null;
function zettel(titel,...inhalt){
  $('lZettel').replaceChildren(el('h2',{},titel,knopf('Fertig','x',zettelZu)),...inhalt);$('lZettel').setAttribute('aria-label',titel);$('lZettel').hidden=$('lSchatten').hidden=false;$('lZettel').scrollTop=0;leiste(false);bandWeg();
  if(!waechter&&window.CloseWatcher){waechter=new CloseWatcher();waechter.onclose=()=>{waechter=null;zettelZu()}}}  // „Zurück“ schließt zuerst den Zettel
export function zettelZu(){if($('lZettel').hidden)return;$('lZettel').hidden=$('lSchatten').hidden=true;$('lZettel').replaceChildren();const w=waechter;waechter=null;w?.destroy();if(offen())haengen()}
$('lSchatten').onclick=zettelZu;
const reihe=(a,b,f)=>el('li',{},el('button',{type:'button',className:'zeil',onclick:f},el('span',{},a),b!=null&&el('span',{textContent:b})));
const springe=k=>()=>{zettelZu();gehe(k)},kurz=(t,n=60)=>t.length>n?t.slice(0,n).trim()+' …':t;

function inhalt(){
  const da=[...marken.values()].map(m=>({...m,b:nachId(m.block)})),ort=m=>seiteVon({b:m.b,o:m.zeichen}),nach=(a,b)=>a.b-b.b||a.zeichen-b.zeichen;
  const liste=(t,l)=>l.length?[el('h3',{textContent:t}),el('ul',{},...l)]:[];
  const text=m=>m.notiz?[el('b',{textContent:m.notiz}),el('i',{textContent:kurz(m.stelle)})]:[kurz(els[m.b].textContent.slice(m.zeichen))],eintrag=(a,b,f)=>{const r=reihe('',b,f);r.querySelector('span').replaceChildren(...a);return r};
  zettel('Inhalt',el('ul',{},...kap.map(k=>{const r=reihe(kname(k),k.seite+1,springe(k.seite));if(k===kapitelAuf(L.cur))r.firstChild.setAttribute('aria-current','true');return r})),
    ...liste('Lesezeichen',da.filter(m=>m.art==='lesezeichen'&&m.b>=0).sort(nach).map(m=>eintrag(text(m),ort(m)+1,springe(ort(m))))),
    ...liste('Markierungen und Notizen',da.filter(m=>m.art==='markierung'&&m.b>=0).sort(nach).map(m=>eintrag(text(m),ort(m)+1,springe(ort(m))))),
    ...liste('Zu Absätzen, die es nicht mehr gibt',da.filter(m=>m.b<0&&m.notiz).map(m=>el('li',{className:'waise'},el('b',{textContent:m.notiz}),el('i',{textContent:kurz(m.stelle,120)}),knopf('Notiz löschen','btn',e=>tun(e.target,async()=>{await marke(m.block,'markierung',null);inhalt()}))))))}

function suche(){
  const ul=el('ul'),q=el('input',{type:'search',className:'feld',placeholder:'Wort oder Satzteil',maxLength:100,autocomplete:'off'});q.setAttribute('aria-label','In dieser Geschichte suchen');
  q.oninput=()=>{const s=q.value.trim().toLowerCase(),l=[];
    if(s.length>1)for(let i=0;i<els.length&&l.length<60;i++){if(bl[i].t!=='p')continue;const t=els[i].textContent,p=t.toLowerCase().indexOf(s);if(p<0)continue;
      const r=reihe('',frag[i][0]+1,()=>springe(seiteVon({b:i,o:p}))());r.querySelector('span').replaceChildren((p>28?'… ':'')+t.slice(Math.max(0,p-28),p),el('em',{textContent:t.slice(p,p+s.length)}),t.slice(p+s.length,p+s.length+40)+' …');l.push(r)}
    ul.replaceChildren(...l,...(s.length>1&&!l.length?[el('li',{className:'leise',textContent:'Nichts gefunden.'})]:[]))};
  zettel('Suchen',q,ul);q.focus()}

let malT=0,sendT=0;
function setze(k,w,gleich){const l=Z.einst.lesen={...Z.einst.lesen,[k]:w};clearTimeout(malT);
  malT=setTimeout(async()=>{await schriften();if(!offen())return;papier();umbrechen(stelle)},gleich?0:60);
  clearTimeout(sendT);sendT=setTimeout(()=>Z.einst&&schriftbildMerken(Z.einst.lesen=l).catch(()=>meldung('Das Schriftbild ist noch nicht gespeichert.')),700)}
function schriftbild(){const s=S(),gruppe=(t,k,w)=>[el('h3',{textContent:t}),auswahl(t,w,s[k],x=>setze(k,x,true))],regler=(t,k,min,max,step)=>el('label',{},t,el('input',{type:'range',min,max,step,value:s[k],oninput:e=>setze(k,+e.target.value)}));
  const schrift=gruppe('Schriftart','schrift',[['Literata','Literata'],['Vollkorn','Vollkorn'],['Atkinson','Atkinson']]);[...schrift[1].children].forEach(b=>b.style.fontFamily=`"${b.textContent}"`);
  zettel('Schriftbild',...gruppe('Papier','papier',[['auto','Auto'],['hell','Hell'],['sepia','Sepia'],['dunkel','Dunkel'],['schwarz','Schwarz']]),...schrift,regler('Schriftgröße','groesse',14,32,1),regler('Zeilenabstand','abstand',1.3,2,.05),regler('Seitenrand','rand',.5,1.8,.1),
    ...gruppe('Satz','satz',[['block','Blocksatz'],['flatter','Flattersatz']]),...gruppe('Umblättern','blaettern',[['papier','Wie Papier'],['schieben','Schieben'],['ohne','Ohne']]))}

/* ---------- Markieren, Notiz, Lesezeichen: nur für das eigene Profil ---------- */
const zeichenHier=()=>[...marken.values()].find(m=>m.art==='lesezeichen'&&nachId(m.block)>=0&&rasten(seiteVon({b:nachId(m.block),o:m.zeichen}))===L.cur);
async function marke(block,art,w){
  const k=block+'|'+art,alt=marken.get(k),i=nachId(block),zeit=Date.now(),zeige=()=>{if(art==='markierung'&&i>=0){fuelle(i);blatt.leeren();blatt.vorwaermen()}zeigen()};
  if(w)marken.set(k,{zeichen:0,notiz:'',stelle:i<0?'':els[i].textContent.slice(0,160),...w,block,art,zeit});else marken.delete(k);zeige();
  try{await aendern(g.id,'markierungen',{block,art,zeit,...(w||{weg:true})},{stelle:marken.get(k)?.stelle||''})}
  catch(e){if(offen()){alt?marken.set(k,alt):marken.delete(k);zeige()}throw e}}
$('lMerken').onclick=e=>tun(e.currentTarget,async()=>{const m=zeichenHier();if(m)return marke(m.block,'lesezeichen',null);const a=hier();if(bl[a.b].t==='p')await marke(bl[a.b].id,'lesezeichen',{zeichen:a.o})});
const darf=()=>g.meine||g.sichtbarkeit==='schreiben';
function absatz(i){
  if(bl[i].t==='b')return zettel('Szenenwechsel',el('div',{className:'taten'},knopf('Szenenwechsel entfernen','btn',e=>tun(e.target,()=>ersetze(i,[],'Entfernt.')))));
  const b=bl[i],m=marken.get(b.id+'|markierung'),feld=el('textarea',{className:'feld',rows:4,maxLength:10000,value:m?.notiz||'',placeholder:'Nur du siehst sie.'});
  const sichern=(w,t)=>e=>tun(e.target,async()=>{await marke(b.id,'markierung',w());zettelZu();meldung(t)});
  zettel('Absatz',el('div',{className:'zitat',textContent:els[i].textContent}),el('label',{},'Notiz',feld),
    el('div',{className:'taten'},m?knopf('Markierung entfernen','btn',sichern(()=>null,m.notiz?'Markierung und Notiz entfernt.':'Markierung entfernt.')):knopf('Nur markieren','btn',sichern(()=>({}),'Markiert.')),
      knopf('Notiz speichern','btn main',sichern(()=>({notiz:feld.value.trim()}),'Gespeichert.'))),
    ...(darf()?[el('h3',{textContent:'Text'}),el('div',{className:'taten'},knopf(entwurf.has(b.id)?'Weiter bearbeiten':'Text bearbeiten','btn',()=>schreiben(i)))]:[]))}

/* ---------- Bearbeiten: absatzweise, auch ohne Netz. Jede Änderung ist auf dem Server eine neue Fassung ---------- */
let entwurf=new Map(),entwurfT=0;  // Angefangenes bleibt auf dem Handy liegen, auch wenn das Buch zugeht oder die App sperrt
const entwurfMerken=()=>{clearTimeout(entwurfT);if(!g||!Z.ich)return;const k=`${Z.ich}/entwurf/${g.id}`;(entwurf.size?lagern(k,new Map(entwurf)):entferne(k)).catch(()=>{})};
function schreiben(i){
  const b=bl[i],feld=el('textarea',{className:'feld schreibfeld',rows:10,maxLength:100000,value:entwurf.get(b.id)??b.s,spellcheck:true,lang:'de',oninput:()=>{entwurf.set(b.id,feld.value);clearTimeout(entwurfT);entwurfT=setTimeout(entwurfMerken,400)}});feld.setAttribute('aria-label','Text des Absatzes');
  zettel('Text bearbeiten',feld,el('p',{className:'hilfe',textContent:'Eine neue Zeile beginnt einen neuen Absatz. *Sternchen* machen kursiv, *** allein in einer Zeile ist ein Szenenwechsel. Die bisherige Fassung bleibt im Verlauf.'}),
    el('div',{className:'taten'},knopf('Absatz löschen','btn',e=>tun(e.target,()=>ersetze(i,[],'Absatz gelöscht. Im Verlauf ist er noch da.'))),
      knopf('Speichern','btn main',e=>tun(e.target,()=>ersetze(i,feld.value.split('\n').map(s=>s.split(/\s+/).join(' ').trim()).filter(Boolean).map(s=>/^(\* ?\* ?\*|⁂|---+)$/.test(s)?BRUCH:s),'Gespeichert.')))));
  $('lZettel').querySelector('.x').textContent='Schließen';feld.focus({preventScroll:true})}
/* Im selben Teil des Kapitels muss ein Absatz übrig bleiben. */
function letzter(i,texte){if(texte.some(t=>t!==BRUCH))return false;const k=g.text.find(k=>k.bloecke.some(b=>b.id===bl[i].id)),j=k.bloecke.findIndex(b=>b.id===bl[i].id),naht=b=>b.id.startsWith('naht-');
  const von=k.bloecke.findLastIndex((b,n)=>n<j&&naht(b)),bis=k.bloecke.findIndex((b,n)=>n>j&&naht(b));return!k.bloecke.slice(von+1,bis<0?undefined:bis).some(b=>b.t==='p'&&b.id!==bl[i].id)}
async function ersetze(i,texte,text){
  const b=bl[i];if(b.id.startsWith('naht-'))return meldung('Hier treffen zwei zusammengelegte Kapitel aufeinander. Trennen kannst du sie unter Kapitel ordnen.');
  if(letzter(i,texte))return meldung('Das ist der letzte Absatz in diesem Kapitel. Er muss bleiben.');
  if(texte.length===1&&texte[0]===b.s){entwurf.delete(b.id);entwurfMerken();return zettelZu()}
  const n=await absatzAendern(g,b,texte);entwurf.delete(b.id);entwurfMerken();zettelZu();
  // Wer weiter hinten steht, bleibt beim selben Absatz
  stelle=stelle.b>i?{b:stelle.b+n-1,o:stelle.o}:stelle;bauen();blatt.leeren();stelle.b=klamm(stelle.b,0,bl.length-1);umbrechen(stelle);
  if(g.lesestand&&nachId(g.lesestand.block)<0)merkeStand();meldung(text)}
/* Der sichtbare Weg zum langen Druck: alle Absätze dieser Seite zur Auswahl. */
function absaetze(){const l=[],bis=L.cur+(L.breit?1:0);for(let i=ersterAuf(L.cur);i<els.length&&frag[i][0]<=bis;i++)if(bl[i].t==='p'||bl[i].t==='b'&&darf())l.push(reihe(bl[i].t==='b'?'Szenenwechsel':kurz(els[i].textContent,90),null,()=>absatz(i)));
  zettel('Welcher Absatz?',el('ul',{},...l))}

$('lZurueck').onclick=()=>history.back();
$('lInhalt').onclick=inhalt;$('lSuche').onclick=suche;$('lSchrift').onclick=schriftbild;$('lAbsatz').onclick=absaetze;
$('lRegler').oninput=e=>gehe(+e.target.value);

/* ---------- Öffnen und Schließen ---------- */
/* Holt Text und Schrift vorab, während das Buch noch aufschlägt. */
export function vorladen(id){const p=Promise.all([holen(id),schriften()]).then(([x])=>x);geladen={id,p,t:Date.now()};p.catch(()=>{});return p}
/* Wo es losgeht: am gewünschten Kapitel, sonst am Lesestand. Zu Ende gelesen heißt: weiter mit dem ersten neuen Kapitel oder von vorn. */
function beginn(kid){
  if(kid){const k=kap.find(k=>k.id===kid);if(k)return{b:k.b,o:0}}
  const s=g.lesestand;if(!s)return{b:0,o:0};if(s.ende&&g.gelesen)return{b:kap[g.gelesen.kapitel+1]?.b??0,o:0};
  const b=nachId(s.block);return{b:Math.max(0,b),o:b<0?0:s.zeichen}}
ansicht('leser',async arg=>{
  const[id,kid]=arg.split('/'),v=geladen;geladen=null;const x=await(v?.id===id&&Date.now()-v.t<20000?v.p:vorladen(id));geladen=null;const offenes=await lies(`${Z.ich}/entwurf/${id}`).catch(()=>null);
  return()=>{g=x;entwurf=new Map(offenes||[]);geblaettert=!!kid;Z.cur=id;marken=new Map(g.markierungen.map(m=>[m.block+'|'+m.art,m]));leiste(false);papier();bauen();umbrechen(beginn(kid));haengen(true);wach()}});
beimGehen('leser',standSenden,leeren);
/* Nach dem Schließen und beim Sperren bleibt kein Text in der Seite und keiner in der Grafikkarte. */
export function leeren(){clearTimeout(warte);ungesendet=null;blatt.ende(false);blatt.leeren();zettelZu();schlaf();g=null;geladen=null;bl=[];els=[];kap=[];frag=[];marken.clear();clearTimeout(entwurfT);entwurf=new Map();P=null;fluss.replaceChildren();$('lTitel').textContent=$('lWo').textContent='';for(const s of $$('.fur span'))s.textContent=''}
bandOrt('leser',{wo:()=>({x:innerWidth-34,y:-8,laenge:L.W-L.ox-(L.breit||L.pw<L.W?L.pw:L.W)>64?112:46,farben:bandrgb(g),name:'Buch schließen'}),los:satt=>{if(satt)zu('regal')}});

let rt=0;new ResizeObserver(()=>{if(!offen()||!g)return;const w=buehne.clientWidth,h=buehne.clientHeight;if(w===L.W&&h===L.H)return;
  if(/INPUT|TEXTAREA/.test(document.activeElement?.tagName)&&w===L.W)return;  // nur die Bildschirmtastatur
  blatt.ende(true);clearTimeout(rt);rt=setTimeout(()=>{if(!offen()||!g)return;umbrechen(stelle);haengen()},80)}).observe(buehne);
