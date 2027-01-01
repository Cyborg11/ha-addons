import{$,$$,zu,meldung}from'./basis.js';
import{hintergrund}from'./einband.js';
import'./regal.js';import'./geschichte.js';import'./leser.js';import'./einlesen.js';import'./mehr.js';
import{sperren,start}from'./sperre.js';
import{A}from'./abgleich.js';
/* Eine neue Fassung liegt vollständig bereit: jetzt wechseln, vor der PIN, nie mitten im Lesen. */
const sw=navigator.serviceWorker,reg=await sw?.getRegistration().catch(()=>null);
if(reg?.waiting&&!sessionStorage.getItem('tv-neu')){sessionStorage.setItem('tv-neu','1');await new Promise(r=>{sw.addEventListener('controllerchange',()=>{location.reload()},{once:true});reg.waiting.postMessage('los');setTimeout(r,4000)})}
else sessionStorage.removeItem('tv-neu');
$$('#nav [data-zu]').forEach(b=>b.onclick=()=>zu(b.dataset.zu));
$('bWer').onclick=()=>zu('mehr');$('bZu').onclick=sperren;$('bWarn').onclick=()=>zu('mehr');$('bNetz').onclick=()=>A.pin?sperren():zu('mehr');
const teilen=new URLSearchParams(location.search).get('teilen');if(teilen)history.replaceState(null,'','/');
hintergrund('sperre',{titel:'TaleVault'});
await start();
if(teilen==='fehler')meldung('Die geteilte Datei kam nicht an. Öffne sie über Import, Datei auswählen.');
sw?.register('sw.js',{type:'module'}).then(r=>r.update()).catch(()=>{});
