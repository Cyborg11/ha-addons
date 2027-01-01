/* Sperre: Profil wählen, PIN eintippen, Profile anlegen, Sperren nach Ruhe */
import{$,$$,el,Z,H,ruf,zeige,tun,erklaere,wennGesperrt,knopf,meldung}from'./basis.js';
import{A,abgleich,laden,vergessen}from'./abgleich.js';
import{DAUER,lies,setze,fluechtigLeeren}from'./lager.js';
import{neuePinMerken,hatPin,pinPruefen}from'./schloss.js';
import{BAND,hintergrund}from'./einband.js';
import{regalLeeren}from'./regal.js';
import{leeren as leserLeeren,standSenden}from'./leser.js';
import{bandWeg}from'./band.js';
import{importLeeren,importOffen,importStarten,hochladen,bericht}from'./einlesen.js';
/* merkPin: nur im Arbeitsspeicher und nur, solange entsperrt ist. Damit meldet sich die App nach einer Funkpause still wieder an. */
let merkPin='',pin='',wahl=null,warten=0,uhr=0,arbeitet=false,letzter=null;
const hinweis=t=>$('sHinweis').textContent=t;
const knoten=()=>{$$('#knoten i').forEach((k,i)=>k.classList.toggle('an',i<pin.length));$('knoten').setAttribute('aria-label',`${pin.length} von 4 Ziffern`)};
function waehle(id){wahl=id;pin='';knoten();const p=Z.profile.find(x=>x.id===id);$('knoten').style.setProperty('--b',BAND[p?.farbe||0]);$$('#wahl [data-id]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.id===id));clearInterval(uhr);warten=0;hinweis('')}
function zeigeWahl(s){
  $('fProfil').hidden=$('fPin').hidden=true;$('tasten').hidden=false;
  $('wahl').replaceChildren(...s.profile.map(p=>{const b=knopf(p.name,'',()=>waehle(p.id));b.dataset.id=p.id;return b}),...(s.platz?[knopf('Profil anlegen','',()=>formular(s))]:[]),...s.profile.filter(p=>p.neue_pin).map(p=>knopf(`Neue PIN für ${p.name}`,'',()=>neuePin(s,p))));
  waehle(s.profile.find(p=>p.id===(s.ich||letzter))?.id||s.profile[0].id)}
function formular(s){$('tasten').hidden=true;$('wahl').replaceChildren();$('fProfil').hidden=false;$('fProfil').reset();hinweis('');$('bDoch').hidden=!s.profile.length;$('bDoch').onclick=()=>zeigeWahl(s);
  $('pText').textContent=`${s.profile.length?'Das zweite Profil':'Willkommen. Das erste Profil'}: Der Code steht im Protokoll des Add-ons in Home Assistant.`}
function neuePin(s,p){$('tasten').hidden=true;$('wahl').replaceChildren();$('fPin').hidden=false;$('fPin').reset();hinweis('');$('bPinDoch').onclick=()=>zeigeWahl(s);
  $('fPin').onsubmit=e=>{e.preventDefault();const f=$('fPin').elements,k=e.submitter;k.disabled=true;ruf('POST','/pin/neu',{code:f.code.value,profil:p.id,pin:f.pin.value}).then(r=>{const p=f.pin.value;$('fPin').reset();return frisch(r.id,p)}).catch(x=>hinweis(erklaere(x))).finally(()=>k.disabled=false)}}
function countdown(s){clearInterval(uhr);warten=Date.now()+s*1000;const t=()=>{const r=Math.ceil((warten-Date.now())/1000);if(r<=0){clearInterval(uhr);warten=0;return hinweis('')}hinweis(`Zu viele Versuche. Weiter in ${r>90?Math.ceil(r/60)+' Minuten':r+' Sekunden'}.`)};uhr=setInterval(t,1000);t()}
async function ziffer(z){
  if(arbeitet||warten||$('tasten').hidden)return;pin=z==null?pin.slice(0,-1):(pin+z).slice(0,4);navigator.vibrate?.(8);knoten();if(pin.length<4)return hinweis('');
  arbeitet=true;const p=pin,id=wahl;try{
    // Zuerst prüft das Handy selbst, das geht ohne Netz und ohne Warten. Passt es nicht, entscheidet der Server: Die PIN kann woanders geändert worden sein.
    const g=await lies('geraet'),h=g?.profil===id?await pinPruefen(p):null;
    if(h?.warten)throw{code:'warten',...h};
    if(h?.gut){merkPin=p;await hinein(id)}
    else{try{await ruf('POST','/anmelden',{profil:id,pin:p},{frist:8000,zweit:true})}catch(e){if(e?.code==='netz')throw h?{code:'pin',...h}:{code:g?'nur_netz':'netz'};throw e}await frisch(id,p)}}
  catch(e){pin='';knoten();navigator.vibrate?.([30,40,30]);if(e.sekunden)countdown(e.sekunden);else hinweis(e.code==='pin'?`Die PIN stimmt nicht.${e.uebrig<3?` Noch ${e.uebrig} ${e.uebrig===1?'Versuch':'Versuche'} bis zur Wartezeit.`:''}`:e.code==='nur_netz'?'Das geht nur mit Verbindung zu TaleVault.':erklaere(e))}finally{arbeitet=false}}
$('tasten').append(...['1','2','3','4','5','6','7','8','9','','0','⌫'].map(t=>{if(!t)return el('span');const b=knopf(t,'',()=>ziffer(t==='⌫'?null:t));if(t==='⌫')b.setAttribute('aria-label','Letzte Ziffer löschen');return b}));
addEventListener('keydown',e=>{if(Z.sicht==='sperre'&&!$('tasten').hidden){if(/^\d$/.test(e.key))ziffer(e.key);else if(e.key==='Backspace')ziffer(null)}});
$('fProfil').onsubmit=e=>{e.preventDefault();const f=$('fProfil').elements,k=e.submitter;k.disabled=true;ruf('POST','/profil',{code:f.code.value,name:f.name.value,pin:f.pin.value}).then(r=>{const p=f.pin.value;$('fProfil').reset();return frisch(r.id,p)}).catch(x=>hinweis(erklaere(x))).finally(()=>k.disabled=false)};

/* Der Server hat die PIN bestätigt. Ein Handy gehört immer nur zu einem Profil, Kopien eines anderen verschwinden. */
async function frisch(id,p){const g=await lies('geraet');if(g&&g.profil!==id)await vergessen(g.profil);merkPin=p;await neuePinMerken(p);await hinein(id)}
let wieder=null;
H.wieder=()=>wieder??=(async()=>{
  if(!merkPin||!Z.ich||Z.sicht==='sperre'||abgelaufen())return false;const p=merkPin;
  try{await ruf('POST','/anmelden',{profil:Z.ich,pin:p},{zweit:true,frist:8000});return true}catch(e){if(e?.code==='pin')merkPin='';return false}})().finally(()=>wieder=null);
const merkeRuhe=zu=>DAUER&&Z.ich&&setze('sperre',{zu,beruehrt}).catch(()=>{});

/* Nach der PIN. Ein angefangener Import gehört dem, der ihn begonnen hat. */
async function hinein(id){
  if(letzter!==null&&letzter!==id)importLeeren();letzter=Z.ich=id;beruehrt=gesendet=Date.now();
  // Erst vom Handy, der Abgleich folgt im Hintergrund. Nur beim allerersten Mal wartet die App auf den Pi.
  try{if(!await laden(id)){A.zeit=0;await abgleich()}}catch(e){Z.ich=null;throw e}
  await merkeRuhe(false);if(DAUER)navigator.storage?.persist?.().catch(()=>{});
  const p=Z.profile.find(x=>x.id===id);$('bWer').textContent=[...p.name][0].toUpperCase();$('bWer').style.background=`color-mix(in srgb,${BAND[p.farbe]},#1a0514 30%)`;$('bWer').setAttribute('aria-label',`${p.name}, Einstellungen`);
  const geteilt=await holeGeteiltes();pin='';
  history.replaceState({sicht:'regal',tiefe:0},'','/');
  if(geteilt||importOffen()){history.pushState({sicht:'import',tiefe:1},'');await tun(null,()=>zeige('import'));if(Z.sicht==='import'&&$('v-import').hidden)await zeige('regal')}else await zeige('regal')}
/* Eine Textdatei geht direkt in die Vorschau, alles andere in den Eingang. Gelöscht wird vom Handy erst, was der Server hat. */
async function holeGeteiltes(){let c,q;try{c=await caches.open('geteilt');q=await c.keys()}catch{return false}if(!q.length)return false;
  try{const d=await Promise.all(q.map(async k=>{const r=await c.match(k);return new File([await r.blob()],decodeURIComponent(r.headers.get('X-Name')||'geteilt.txt'))}));
    if(d.length===1&&!/\.zip$/i.test(d[0].name)&&d[0].size<2e7)importStarten(await d[0].text());else{const n=await hochladen(d);setTimeout(()=>meldung(bericht(n)),600)}
    await caches.delete('geteilt')}catch(e){const netz=e?.code==='netz';setTimeout(()=>meldung(netz?'Das Geteilte liegt bereit und kommt dran, sobald TaleVault wieder erreichbar ist.':erklaere(e)),600);if(netz)return false}return true}

/* Räumt alles Lesbare aus der Seite, bevor die Sperre steht. */
let sperrt=false;
async function zusperren(){
  if(sperrt)return;sperrt=true;try{merkeRuhe(true);merkPin='';A.pin=false;Z.sicht='sperre';Z.ich=null;Z.einst=null;fluechtigLeeren();Z.arg=undefined;$('meldung').classList.remove('da');$('meldung').textContent='';
    for(const s of $$('.v'))s.hidden=s.id!=='v-sperre';$('nav').hidden=true;leserLeeren();bandWeg();regalLeeren();$('v-geschichte').replaceChildren();$('v-mehr').replaceChildren();if(!importOffen())$('v-import').replaceChildren();
    hintergrund('sperre',{titel:'TaleVault'});pin='';knoten();await start(true)}finally{sperrt=false}}
export async function sperren(vergiss){if(Z.sicht==='leser')await standSenden().catch(()=>{});const id=Z.ich;ruf('POST','/sperren',{},{frist:8000,zweit:true}).catch(()=>{});if(vergiss===true)await vergessen(id);await zusperren()}
/* Gesperrt hat nur der Server, etwa nach langer Funkpause: Wer gerade liest, darf weiterlesen und gibt die PIN danach ein.
   Abgemeldet heißt: Die Kopien auf diesem Gerät verschwinden. */
wennGesperrt(async code=>{const id=Z.ich;if(Z.sicht==='sperre')return;if(code==='gesperrt'&&Z.sicht==='leser'&&DAUER){A.pin=true;return}if(code==='anmelden'&&id)await vergessen(id);await zusperren()});
export async function start(nurSperre){
  const da=await lies('geraet').catch(()=>null);
  if(da&&await hatPin()){
    Z.profile=da.profile;const r=await lies('sperre'),min=da.einst.sperre_min;
    if(!nurSperre&&r&&!r.zu&&(!min||Date.now()-r.beruehrt<min*60000))return hinein(da.profil);
    const wie=s=>JSON.stringify([s.profile,s.platz,s.ich]);let s={profile:da.profile,platz:false,ich:da.profil};zeigeWahl(s);
    return void ruf('GET','/start',undefined,{frist:8000}).then(async n=>{if(n.ich!==da.profil)await vergessen(da.profil);if(Z.sicht!=='sperre'||pin||arbeitet||$('tasten').hidden||wie(n)===wie(s))return;Z.profile=n.profile;n.profile.length?zeigeWahl(n):formular(n)}).catch(()=>{})}
  try{const s=await ruf('GET','/start');Z.profile=s.profile;if(!s.profile.length)return formular(s);
    const kennt=await hatPin();if(!s.gesperrt&&!nurSperre&&kennt)return await hinein(s.ich);zeigeWahl(s);if(s.ich&&!kennt)hinweis('Einmal die PIN, dann geht TaleVault hier auch ohne Netz auf.')}
  catch(e){if(e.code==='netz'||!e.code||e.code==='server'){if(!e.code)console.error(e);hinweis(erklaere(e));$('wahl').replaceChildren(knopf('Noch einmal versuchen','',()=>start(nurSperre)));$('tasten').hidden=true}}}

/* Ruhe: Gesperrt wird hier und auf dem Server. Nur echte Berührungen zählen. */
let beruehrt=Date.now(),gesendet=0,geplant=0;
function ruehren(){beruehrt=Date.now();if(geplant||Z.sicht==='sperre')return;geplant=setTimeout(()=>{geplant=0;if(Z.sicht==='sperre')return;gesendet=Date.now();merkeRuhe(false);ruf('POST','/beruehrt',{}).catch(()=>{})},Math.max(0,30000-(Date.now()-gesendet)))}
for(const t of['pointerdown','keydown','input','wheel','touchmove'])addEventListener(t,()=>{if(!abgelaufen())ruehren()},{passive:true,capture:true});
const abgelaufen=()=>Z.sicht!=='sperre'&&Z.einst?.sperre_min>0&&Date.now()-beruehrt>=Z.einst.sperre_min*60000&&(sperren(),true);
setInterval(abgelaufen,5000);
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(Z.sicht!=='sperre')merkeRuhe(false);return document.body.classList.add('fort')}abgelaufen();document.body.classList.remove('fort')});
