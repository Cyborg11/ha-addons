/* Sperre: Profil wählen, PIN eintippen, Profile anlegen, Sperren nach Ruhe */
import{$,$$,el,Z,ruf,zeige,tun,erklaere,wennGesperrt,knopf,meldung}from'./basis.js';
import{BAND,hintergrund}from'./einband.js';
import{regalLeeren}from'./regal.js';
import{leeren as leserLeeren,standSenden}from'./leser.js';
import{bandWeg}from'./band.js';
import{importLeeren,importOffen,importStarten,hochladen,bericht}from'./einlesen.js';
let pin='',wahl=null,warten=0,uhr=0,arbeitet=false,letzter=null;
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
  $('fPin').onsubmit=e=>{e.preventDefault();const f=$('fPin').elements,k=e.submitter;k.disabled=true;ruf('POST','/pin/neu',{code:f.code.value,profil:p.id,pin:f.pin.value}).then(r=>{$('fPin').reset();return hinein(r.id)}).catch(x=>hinweis(erklaere(x))).finally(()=>k.disabled=false)}}
function countdown(s){clearInterval(uhr);warten=Date.now()+s*1000;const t=()=>{const r=Math.ceil((warten-Date.now())/1000);if(r<=0){clearInterval(uhr);warten=0;return hinweis('')}hinweis(`Zu viele Versuche. Weiter in ${r>90?Math.ceil(r/60)+' Minuten':r+' Sekunden'}.`)};uhr=setInterval(t,1000);t()}
async function ziffer(z){
  if(arbeitet||warten||$('tasten').hidden)return;pin=z==null?pin.slice(0,-1):(pin+z).slice(0,4);navigator.vibrate?.(8);knoten();if(pin.length<4)return hinweis('');
  arbeitet=true;const p=pin,id=wahl;try{await ruf('POST','/anmelden',{profil:id,pin:p});await hinein(id)}
  catch(e){pin='';knoten();navigator.vibrate?.([30,40,30]);if(e.sekunden)countdown(e.sekunden);else hinweis(e.code==='pin'?`Die PIN stimmt nicht.${e.uebrig<3?` Noch ${e.uebrig} ${e.uebrig===1?'Versuch':'Versuche'} bis zur Wartezeit.`:''}`:erklaere(e))}finally{arbeitet=false}}
$('tasten').append(...['1','2','3','4','5','6','7','8','9','','0','⌫'].map(t=>{if(!t)return el('span');const b=knopf(t,'',()=>ziffer(t==='⌫'?null:t));if(t==='⌫')b.setAttribute('aria-label','Letzte Ziffer löschen');return b}));
addEventListener('keydown',e=>{if(Z.sicht==='sperre'&&!$('tasten').hidden){if(/^\d$/.test(e.key))ziffer(e.key);else if(e.key==='Backspace')ziffer(null)}});
$('fProfil').onsubmit=e=>{e.preventDefault();const f=$('fProfil').elements,k=e.submitter;k.disabled=true;ruf('POST','/profil',{code:f.code.value,name:f.name.value,pin:f.pin.value}).then(r=>{$('fProfil').reset();return hinein(r.id)}).catch(x=>hinweis(erklaere(x))).finally(()=>k.disabled=false)};

/* Nach der PIN. Ein angefangener Import gehört dem, der ihn begonnen hat. */
async function hinein(id){
  if(letzter!==null&&letzter!==id)importLeeren();letzter=Z.ich=id;beruehrt=gesendet=Date.now();
  const s=await ruf('GET','/start');Z.profile=s.profile;Z.einst=await ruf('GET','/ich');
  const p=Z.profile.find(x=>x.id===id);$('bWer').textContent=[...p.name][0].toUpperCase();$('bWer').style.background=`color-mix(in srgb,${BAND[p.farbe]},#1a0514 30%)`;$('bWer').setAttribute('aria-label',`${p.name}, Einstellungen`);
  const geteilt=await holeGeteiltes();pin='';
  history.replaceState({sicht:'regal',tiefe:0},'','/');
  if(geteilt||importOffen()){history.pushState({sicht:'import',tiefe:1},'');await tun(null,()=>zeige('import'));if(Z.sicht==='import'&&$('v-import').hidden)await zeige('regal')}else await zeige('regal')}
/* Eine Textdatei geht direkt in die Vorschau, alles andere in den Eingang. Gelöscht wird vom Handy erst, was der Server hat. */
async function holeGeteiltes(){let c,q;try{c=await caches.open('geteilt');q=await c.keys()}catch{return false}if(!q.length)return false;
  try{const d=await Promise.all(q.map(async k=>{const r=await c.match(k);return new File([await r.blob()],decodeURIComponent(r.headers.get('X-Name')||'geteilt.txt'))}));
    if(d.length===1&&!/\.zip$/i.test(d[0].name)&&d[0].size<2e7)importStarten(await d[0].text());else{const n=await hochladen(d);setTimeout(()=>meldung(bericht(n)),600)}
    await caches.delete('geteilt')}catch(e){setTimeout(()=>meldung(erklaere(e)),600)}return true}

/* Räumt alles Lesbare aus der Seite, bevor die Sperre steht. */
let sperrt=false;
async function zusperren(){
  if(sperrt)return;sperrt=true;try{Z.sicht='sperre';Z.ich=null;Z.arg=undefined;$('meldung').classList.remove('da');$('meldung').textContent='';
    for(const s of $$('.v'))s.hidden=s.id!=='v-sperre';$('nav').hidden=true;leserLeeren();bandWeg();regalLeeren();$('v-geschichte').replaceChildren();$('v-mehr').replaceChildren();if(!importOffen())$('v-import').replaceChildren();
    hintergrund('sperre',{titel:'TaleVault'});pin='';knoten();await start(true)}finally{sperrt=false}}
export async function sperren(){if(Z.sicht==='leser')await standSenden();try{await ruf('POST','/sperren',{})}catch{}await zusperren()}
wennGesperrt(()=>{if(Z.sicht!=='sperre')zusperren()});
export async function start(nurSperre){
  try{const s=await ruf('GET','/start');Z.profile=s.profile;if(!s.profile.length)return formular(s);
    if(!s.gesperrt&&!nurSperre)return await hinein(s.ich);zeigeWahl(s)}
  catch(e){if(e.code==='netz'||!e.code||e.code==='server'){if(!e.code)console.error(e);hinweis(erklaere(e));$('wahl').replaceChildren(knopf('Noch einmal versuchen','',()=>start(nurSperre)));$('tasten').hidden=true}}}

/* Ruhe: Gesperrt wird hier und auf dem Server. Nur echte Berührungen zählen. */
let beruehrt=Date.now(),gesendet=0,geplant=0;
function ruehren(){beruehrt=Date.now();if(geplant||Z.sicht==='sperre')return;geplant=setTimeout(()=>{geplant=0;if(Z.sicht==='sperre')return;gesendet=Date.now();ruf('POST','/beruehrt',{}).catch(()=>{})},Math.max(0,30000-(Date.now()-gesendet)))}
for(const t of['pointerdown','keydown','input','wheel','touchmove'])addEventListener(t,()=>{if(!abgelaufen())ruehren()},{passive:true,capture:true});
const abgelaufen=()=>Z.sicht!=='sperre'&&Z.einst?.sperre_min>0&&Date.now()-beruehrt>=Z.einst.sperre_min*60000&&(sperren(),true);
setInterval(abgelaufen,5000);
document.addEventListener('visibilitychange',()=>{if(document.hidden)return document.body.classList.add('fort');abgelaufen();document.body.classList.remove('fort')});
