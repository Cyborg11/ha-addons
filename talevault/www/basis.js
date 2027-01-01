/* Gemeinsames: Zustand, Helfer, Anfragen, Wechsel der Ansichten */
export const $=id=>document.getElementById(id),$$=(s,r=document)=>[...r.querySelectorAll(s)];
export const el=(t,o={},...k)=>{const e=document.createElement(t);for(const[n,v]of Object.entries(o))n in e?e[n]=v:e.setAttribute(n,v);e.append(...k.filter(x=>x!=null&&x!==false));return e};
export const Z={ich:null,profile:[],liste:[],cur:null,sicht:'sperre',einst:null,netz:true};
export const ruhig=matchMedia('(prefers-reduced-motion:reduce)').matches,klamm=(v,a,b)=>Math.min(b,Math.max(a,v));
export const zahl=n=>n.toLocaleString('de-DE'),mehrzahl=(n,e,m)=>`${zahl(n)} ${n===1?e:m}`;
export const minuten=w=>mehrzahl(Math.max(1,Math.round(w/210)),'Minute','Minuten');
export const datum=s=>new Date(s*1000).toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'});
export const knopf=(text,klasse,onclick)=>el('button',{type:'button',className:klasse,textContent:text,onclick});

let mt=0;
export const meldung=t=>{$('meldung').textContent=t;$('meldung').classList.add('da');clearTimeout(mt);mt=setTimeout(()=>$('meldung').classList.remove('da'),3200)};

const TEXTE={netz:'Keine Verbindung zu TaleVault. Ist Tailscale an?',veraltet:'Inzwischen wurde hier etwas geändert. Du siehst jetzt den neuen Stand, deine Änderung ist nicht gespeichert.',
  geschichte:'Diese Geschichte gibt es nicht mehr.',nur_lesen:'Diese Geschichte darfst du nur lesen.',eingabe:'Eine Angabe passt nicht. Bitte prüfe die Felder.',leer:'Darin ist kein Text für ein Buch.',
  zu_gross:'Die Datei ist zu groß.',server:'Da ist auf dem Server etwas schiefgegangen.',code:'Der Code stimmt nicht.',name:'Diesen Namen gibt es schon.',voll:'Es gibt schon zwei Profile.',pin:'Die PIN stimmt nicht.',warten:'Zu viele Versuche. Bitte warte kurz.',datei:'Diese Datei lässt sich nicht lesen.',fragen:'Hier ist noch etwas offen. Bitte prüfe die Geschichte einzeln.',eingang:'Dieser Eintrag ist nicht mehr in der Liste.',vorhanden:'Diese Geschichte gibt es schon.',stelle:'Diesen Absatz gibt es nicht mehr.',fehlt:'Dieser Text liegt noch nicht auf diesem Gerät. Öffne ihn, sobald du wieder Verbindung hast.'};
export const erklaere=e=>TEXTE[e.code]||TEXTE.server;
const beiSperre=[];export const wennGesperrt=f=>beiSperre.push(f);
/* netzHaken hören, ob der Pi erreichbar ist und ob sich dort durch uns etwas geändert hat. H.wieder meldet still neu an, wenn nur der Server gesperrt hat. */
export const netzHaken=[],H={wieder:null};
export function netzIst(da){if(Z.netz===da)return;Z.netz=da;netzMalen();netzHaken.forEach(f=>f('netz'))}
export async function ruf(art,pfad,daten,o={}){
  let r;try{r=await fetch('/api'+pfad,{method:art,signal:AbortSignal.timeout(o.frist||(art==='GET'?30000:120000)),headers:{'X-TaleVault':'1',...(daten?{'Content-Type':'application/json'}:{})},body:daten&&JSON.stringify(daten)})}catch{netzIst(false);throw{code:'netz'}}
  if(r.status===423&&!o.zweit&&await H.wieder?.())return ruf(art,pfad,daten,{...o,zweit:true});
  const j=await antwort(r);if(art!=='GET'&&/^\/(geschichten|import|eingang|papierkorb)/.test(pfad))netzHaken.forEach(f=>f('geaendert'));return j}
/* Was nur mit dem Pi geht, ist ohne Verbindung abgeschaltet und sagt es. */
export const nurNetz=e=>{e.dataset.netz='';return e},ohneNetz=t=>el('p',{className:'klein nurnetz',textContent:t,hidden:Z.netz});
export function netzMalen(){document.body.classList.toggle('offline',!Z.netz);$$('.nurnetz').forEach(e=>e.hidden=Z.netz);$$('[data-netz]').forEach(e=>(e.matches('button,input')?[e]:$$('button,input',e)).forEach(b=>b.disabled=!Z.netz))}
/* Eine Datei als roher Rumpf. Ihr Name steht im Kopf, damit er in keiner Adresse auftaucht. */
export async function hoch(pfad,datei){let r;try{r=await fetch('/api'+pfad,{method:'POST',headers:{'X-TaleVault':'1','X-Datei':encodeURIComponent(datei.name)},body:datei})}catch{netzIst(false);throw{code:'netz'}}const j=await antwort(r);netzHaken.forEach(f=>f('geaendert'));return j}
export async function antwort(r){
  // Ohne lesbare Antwort steht nur Tailscale da und der Pi startet gerade, oder die Verbindung riss mittendrin ab.
  const j=await r.json().catch(()=>null);if(j===null&&(r.ok||r.status>=502)){netzIst(false);throw{code:'netz'}}netzIst(true);
  if(r.ok&&j!==null)return j;
  const d=j?.detail||{code:'server'};
  if(d.code==='gesperrt'||d.code==='anmelden')beiSperre.forEach(f=>f(d.code));
  throw d}
/* Für Knöpfe: sperrt den Knopf, solange die Anfrage läuft, und erklärt Fehler. */
export async function tun(k,f){if(k)k.disabled=true;try{return await f()}catch(e){if(!e?.code)console.error(e);if(!['gesperrt','anmelden'].includes(e?.code))meldung(erklaere(e||{}));if(e?.code==='veraltet')netzHaken.forEach(f=>f('geaendert'));if(e?.code==='veraltet')return zeige(Z.sicht,Z.arg)}finally{if(k)k.disabled=!Z.netz&&k.matches('[data-netz],[data-netz] *')}}

const ANSICHT={},GEHEN={};export const ansicht=(n,f)=>ANSICHT[n]=f;
/* vorher: wird abgewartet, bevor die nächste Ansicht lädt. nachher: räumt auf, sobald sie zu sehen ist. */
export const beimGehen=(n,vorher,nachher)=>GEHEN[n]=[vorher,nachher];
export const wechsel=f=>{if(!document.startViewTransition||ruhig||document.hidden){f();return{finished:Promise.resolve()}}const t=document.startViewTransition(f);laeuft=t;t.ready.catch(()=>{});t.finished.catch(()=>{}).then(()=>{if(laeuft===t)laeuft=null});return t};
/* Während eines Übergangs trifft ein Tipp nur die Seite selbst. Er beendet ihn dann und gilt dem, was darunter liegt. */
let laeuft=null;
addEventListener('click',e=>{if(!laeuft||e.target!==document.documentElement)return;const t=laeuft;t.updateCallbackDone.catch(()=>{}).then(()=>{t.skipTransition();return t.finished}).catch(()=>{}).then(()=>{const z=document.elementFromPoint(e.clientX,e.clientY)?.closest('button,summary,input,textarea');z?.focus({preventScroll:true});z?.click()})});
export const nachWechsel=[netzMalen];
/* Zeigt eine Ansicht. Der Verlauf des Browsers führt mit „Zurück“ immer eine Ebene zurück. */
export async function zeige(n,arg){
  const alt=Z.sicht;Z.vorher=alt;Z.sicht=n;Z.arg=arg;if(alt!==n)await GEHEN[alt]?.[0]();
  const fertig=await ANSICHT[n]?.(arg);if(Z.sicht!==n||Z.arg!==arg)return;
  await wechsel(()=>{for(const s of $$('.v'))s.hidden=s.id!=='v-'+n;$('nav').hidden=n==='sperre'||n==='leser';
    $$('#nav [data-zu]').forEach(b=>b.dataset.zu===n||n==='geschichte'&&b.dataset.zu==='regal'?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
    if(n!=='regal')$('v-'+n).scrollTop=0;fertig?.();if(alt!==n)GEHEN[alt]?.[1]();nachWechsel.forEach(f=>f())}).finished.catch(()=>{})}
export const zu=(n,arg)=>{if(n===Z.sicht&&arg===Z.arg)return;
  return n==='regal'&&Z.sicht!=='sperre'?history.state?.tiefe?history.go(-history.state.tiefe):tun(null,()=>zeige('regal')):(history.pushState({sicht:n,arg,tiefe:(history.state?.tiefe||0)+1},''),tun(null,()=>zeige(n,arg)))};
addEventListener('popstate',e=>{if(Z.sicht!=='sperre')tun(null,()=>zeige(e.state?.sicht||'regal',e.state?.arg))});
