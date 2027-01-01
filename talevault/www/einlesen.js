/* Import: Dateien, ZIP, Einfügen oder Teilen-Menü, danach Vorschau. Nichts verschwindet stillschweigend. */
import{$,el,Z,ruf,hoch,zeige,tun,ansicht,knopf,mehrzahl,meldung,zahl,datum}from'./basis.js';
import{hintergrund}from'./einband.js';
import{auswahl}from'./geschichte.js';
let I=null,laeuft=false;                      // angefangener Import, nur im Arbeitsspeicher
export const importLeeren=()=>{I=null;$('v-import').replaceChildren()};
export const importOffen=()=>!!I?.text;
export function importStarten(text,mehr={}){I={text,anfuehrung:Z.einst?.anfuehrung||'»',teile:'kapitel',behalten:new Set,wahl:{},titel:null,status:'offen',eingang:'',dazu:true,kapitel:new Map,zu:'',...mehr}}
const opt=()=>({text:I.text,anfuehrung:I.anfuehrung,teile:I.teile,behalten:[...I.behalten],wahl:I.wahl});

/* Mehrere Dateien oder ZIP: eine nach der anderen in den Eingang. Bricht es ab, wählt man dieselben Dateien einfach noch einmal. */
export async function hochladen(dateien,stand=()=>{}){
  const n={neu:0,da:0,unlesbar:0,uebersprungen:0};let i=0;
  for(const d of dateien){stand(++i,dateien.length);
    try{const r=await hoch('/eingang',d);for(const k in n)n[k]+=r[k]}catch(e){if(['datei','zu_gross','eingabe'].includes(e.code))n.unlesbar++;else throw Object.assign(e,{bisher:n})}}
  return n}
export const bericht=n=>[mehrzahl(n.neu,'Geschichte','Geschichten')+' eingelesen',n.da&&`${zahl(n.da)} schon da`,n.unlesbar&&`${zahl(n.unlesbar)} nicht lesbar`,n.uebersprungen&&`${zahl(n.uebersprungen)} andere Dateien ausgelassen`].filter(Boolean).join(', ')+'.';

const FRAGE={titel:'Der Titel ist automatisch vergeben',umgeschrieben:'Umgeschriebene Stellen',kommentar:'Am Anfang steht vielleicht ein Kommentar der KI',gespraech:'Ein Gespräch wurde aussortiert',leer:'Kein erzählender Text gefunden',stand:'Neuer Stand einer Geschichte, die du schon hast',gleich:'Genau diesen Text hast du schon',papierkorb_stand:'Ein anderer Stand liegt im Papierkorb',papierkorb:'Lag beim Export im Papierkorb',doppelt:'Diese Geschichte hast du schon. Es entsteht eine zweite'};
const absatz=(t,k='')=>el('p',{className:k,textContent:t});
async function anfang(){
  let liste,bestand;try{[liste,bestand]=await Promise.all([ruf('GET','/eingang'),ruf('GET','/import/bestand')])}catch(e){if(e?.code!=='netz')throw e;return ohne}
  return()=>anfangZeigen(liste,bestand)}
const ohne=()=>{hintergrund('import');$('v-import').replaceChildren(el('h1',{textContent:'Import'}),absatz('Der Import braucht eine Verbindung zu TaleVault. Lesen und Notizen gehen weiter.','leise'),knopf('Noch einmal versuchen','neben breit',e=>tun(e.target,async()=>{const f=await anfang();if(Z.sicht==='import')f()})))};
const neuLaden=async()=>{const f=await anfang();if(Z.sicht==='import'&&!I)f()};
function anfangZeigen(liste,bestand){
  const v=$('v-import'),datei=el('input',{type:'file',multiple:true,accept:'.md,.markdown,.txt,.zip,.db,text/markdown,text/plain,application/zip',hidden:true}),feld=el('textarea',{className:'feld',placeholder:'Text hier einfügen',spellcheck:false}),weiter=knopf('Vorschau ansehen','haupt breit',()=>los(feld.value)),wahl=knopf('Dateien auswählen','haupt breit',()=>datei.click()),stand=el('p',{className:'leise',role:'status'});
  feld.setAttribute('aria-label','Text einfügen');
  const los=t=>{if(!t.trim())return meldung('Da ist noch kein Text.');if(t.length>5e6)return meldung('Die Datei ist zu groß.');importStarten(t);vorschau(weiter)};
  const nimm=async d=>{if(!d.length||laeuft)return;if(d.length===1&&/\.(md|markdown|txt)$/i.test(d[0].name))return los(await d[0].text());
    laeuft=true;await tun(wahl,async()=>{try{const n=await hochladen(d,(i,m)=>stand.textContent=`Datei ${i} von ${m} wird eingelesen`);meldung(bericht(n))}catch(e){if(e.bisher)stand.textContent=`Unterbrochen. ${bericht(e.bisher)} Wähle dieselben Dateien noch einmal, dann geht es hier weiter.`;throw e}await neuLaden()});laeuft=false};
  datei.onchange=()=>{const d=[...datei.files];datei.value='';nimm(d)};
  const klar=liste.filter(x=>!x.fragen.length),offen=liste.filter(x=>x.fragen.length);
  const angaben=x=>[x.sw_erstellt&&`vom ${x.sw_erstellt.split(',')[0]}`,mehrzahl(x.kapitel,'Kapitel','Kapitel'),mehrzahl(x.worte,'Wort','Wörter')].filter(Boolean).join(', ');
  const weg=x=>knopf('Aus der Liste nehmen','link',e=>tun(e.target,async()=>{await ruf('DELETE',`/eingang/${x.id}`);await neuLaden()}));
  const alle=knopf(klar.length===1?'Ins Regal stellen':`Alle ${zahl(klar.length)} ins Regal stellen`,'haupt breit',()=>tun(alle,async()=>{let n=0;
    try{for(const x of klar){alle.textContent=`${zahl(n+1)} von ${zahl(klar.length)}`;try{await ruf('POST',`/eingang/${x.id}/uebernehmen`,{});n++}catch(e){if(!['fragen','eingang','vorhanden'].includes(e.code))throw e}}}finally{await neuLaden().catch(()=>{})}
    meldung(`${mehrzahl(n,'Geschichte steht','Geschichten stehen')} im Regal, nur für dich.`)}));
  const pruefen=x=>x.art==='text'?knopf('Prüfen','neben',e=>tun(e.target,async()=>{const d=await ruf('GET',`/eingang/${x.id}`);importStarten(d.text,{eingang:x.id,titel:x.fragen.includes('titel')?null:d.titel});await vorschau(e.target)})):knopf('Zurückholen','neben',e=>tun(e.target,async()=>{await ruf('POST',`/eingang/${x.id}/uebernehmen`,{trotzdem:true});await neuLaden();meldung('Steht im Regal, nur für dich.')}));
  v.replaceChildren(...[el('div',{className:'bk'},el('h1',{textContent:'Importieren'})),absatz('Nimm Exporte aus SpicyWriter oder andere Textdateien, eine oder viele auf einmal, auch als ZIP. Gespeichert wird erst, wenn du zustimmst.'),datei,wahl,stand,
    ...(klar.length?[el('h2',{textContent:'Bereit'}),el('ul',{className:'liste'},...klar.map(x=>el('li',{},el('b',{textContent:x.titel}),absatz(angaben(x)),weg(x)))),alle]:[]),
    ...(offen.length?[el('h2',{textContent:'Zu prüfen'}),absatz('Hier ist noch etwas offen. Die Liste wartet, bis du Zeit hast.','leise'),el('ul',{className:'liste'},...offen.map(x=>el('li',{},el('div',{className:'zeile'},el('div',{},el('b',{textContent:x.titel}),absatz(`${x.fragen.map(f=>FRAGE[f]).join('. ')}.`),absatz(angaben(x))),pruefen(x)),weg(x))))]:[]),
    el('h2',{textContent:'Oder einfügen'}),feld,el('p'),weiter,
    bestand.length&&el('details',{},el('summary',{},'Schon da ',el('span',{textContent:mehrzahl(bestand.length,'Chat','Chats')})),el('ul',{className:'liste'},...bestand.map(b=>el('li',{},el('b',{textContent:b.sw_titel}),absatz(`${b.titel!==b.sw_titel?`Heißt hier »${b.titel}«. `:''}Stand vom ${b.sw_geaendert||b.sw_erstellt}, importiert am ${datum(b.zeit)}`)))))].filter(Boolean));
  v.ondragover=e=>e.preventDefault();v.ondrop=e=>{e.preventDefault();if(!I)nimm([...e.dataTransfer.files])}}

async function holen(){
  const frage=()=>ruf('POST','/import/vorschau',{...opt(),zu:I.zu});let r=await frage();
  if(I&&!I.da&&r.abgleich){  // derselbe Chat noch einmal: mit denselben Antworten beginnen wie beim letzten Mal
    const o=await ruf('GET',`/geschichten/${r.vorhanden.id}/optionen`);
    if(I&&o.teile){Object.assign(I,{anfuehrung:o.anfuehrung,teile:o.teile,behalten:new Set(o.behalten),wahl:o.wahl});r=await frage()}}
  return r}
async function vorschau(k){const s=$('v-import'),y=s.scrollTop;await tun(k,async()=>{const r=await holen();if(!I)return;I.kapitel.clear();zeigen(r);s.scrollTop=I.da?y:0;I.da=true});if(I&&!I.da)I=null}
const FALL={ersetzt:'Dieses Kapitel wurde neu geschrieben.',stelle:'Eine Stelle wurde geändert.',unklar:'Vielleicht ersetzt die nächste Antwort dieses Kapitel. Am Text allein ist das nicht zu erkennen.'},WAHL={ersetzt:'Kapitel ersetzen',stelle:'Nur die Stelle',eigen:'Eigenes Kapitel'};
const kapitelname=k=>[k.nummer,k.titel].filter(Boolean).join(': ')||`Kapitel ${k.i+1}`;

/* Neuer Stand eines Chats: was dazukommt und was sich geändert hat */
function abgleich(r,ok){
  const a=r.abgleich,nimmt=k=>I.kapitel.get(k.i)??k.vorschlag,neu=a.kapitel.filter(k=>k.art==='neu'),anders=a.kapitel.filter(k=>k.art==='geaendert'),eigen=a.kapitel.filter(k=>k.art==='bearbeitet').length,gleich=a.kapitel.length-neu.length-anders.length-eigen;
  const zaehle=()=>{const n=[...neu,...anders].filter(nimmt).length;ok.textContent=n?`${mehrzahl(n,'Kapitel','Kapitel')} übernehmen`:I.zu?'Nichts ändern':'Nichts übernehmen, Stand merken'},setze=k=>w=>{I.kapitel.set(k.i,w);zaehle()};zaehle();
  const stelle=(s,t)=>s.length?[el('span',{className:'feldname',textContent:t}),...s.map(x=>el('q',{textContent:x==='***'?'⁂':x.replaceAll('*','')}))]:[];
  return[absatz([gleich&&`${mehrzahl(gleich,'Kapitel','Kapitel')} unverändert`,eigen&&`${mehrzahl(eigen,'Kapitel hast','Kapitel hast')} nur du bearbeitet, das bleibt so`,a.nur_hier&&`${mehrzahl(a.nur_hier,'Kapitel gibt','Kapitel gibt')} es nur hier, auch das bleibt`].filter(Boolean).join('. ')+(gleich||eigen||a.nur_hier?'.':''),'leise'),
    ...(neu.length?[el('h2',{textContent:'Neu'}),...neu.map(k=>el('div',{className:'kasten'},el('p',{},el('b',{textContent:kapitelname(k)})),el('q',{textContent:k.anfang.replaceAll('*','')}),auswahl('Was tun?',[[true,'Anhängen'],[false,'Weglassen']],nimmt(k),setze(k))))]:[]),
    ...(anders.length?[el('h2',{textContent:'Geändert'}),...anders.map(k=>el('div',{className:'kasten'},el('p',{},el('b',{textContent:kapitelname(k)})),k.eigen&&absatz('Du hast dieses Kapitel selbst bearbeitet. Vorgeschlagen ist deshalb deine Fassung.','warn'),
      el('details',{open:k.stellen.length<3},el('summary',{},mehrzahl(k.stellen.length,'Unterschied','Unterschiede')),...k.stellen.slice(0,40).flatMap(s=>[...stelle(s.alt,'Bisher'),...stelle(s.neu,I.zu?'Neu':'Im Export')]),k.stellen.length>40&&absatz(`Und ${zahl(k.stellen.length-40)} weitere.`)),
      auswahl('Was tun?',[[false,'Bisherige behalten'],[true,'Neue nehmen']],nimmt(k),setze(k)))),el('p',{className:'klein',textContent:'Nimmst du die neue, bleibt die bisherige Fassung gespeichert.'})]:[])]}

/* Nach Art gruppiert, denn ein langer Chat hat zu jeder Antwort einen Kommentar. */
const weggelassen=weg=>[...Map.groupBy(weg,g=>g.w)].map(([w,l])=>el('details',{open:l.length<4},el('summary',{},w,' ',el('span',{textContent:zahl(l.length)})),
  el('ul',{className:'liste'},...l.map(g=>el('li',{className:'zeile'},el('p',{textContent:g.p.replaceAll('**','')}),knopf('Behalten','neben',e=>{I.behalten.add(g.id);vorschau(e.target)})))),
  l.length>1&&knopf('Alle behalten','link',e=>{l.forEach(g=>I.behalten.add(g.id));vorschau(e.target)})));

function zeigen(r){
  const da=r.vorhanden,dazu=!!r.abgleich&&I.dazu;
  const v=$('v-import'),titel=el('input',{className:'feld',value:I.titel??(r.auto?'':r.titel),maxLength:200,placeholder:r.auto?r.titel:'Titel der Geschichte',oninput:()=>I.titel=titel.value}),ok=knopf('Ins Regal stellen','haupt breit',()=>dazu?anfuegen():speichern(false));
  const z=r.zaehler,arbeit=[[z.q,'Anführungszeichen'],[z.d,'Gedankenstriche'],[z.e,'Auslassungen'],[z.s,'Leerzeichen'],[z.t,'Denkprozesse entfernt'],[z.u,'Anweisungen herausgenommen']].filter(x=>x[0]).map(([n,t])=>`${zahl(n)} ${t}`);
  const fertig=async(id,text)=>{const liste=I.eingang;importLeeren();Z.cur=id;if(liste)await zeige('import');else if(history.state?.tiefe)history.go(-history.state.tiefe);else await zeige('regal');meldung(text)};
  async function speichern(trotzdem){if(!titel.value.trim()){titel.focus();return meldung('Die Geschichte braucht noch einen Titel.')}
    await tun(ok,async()=>{try{const x=await ruf('POST','/import',{...opt(),titel:titel.value,status:I.status,trotzdem,eingang:I.eingang});await fertig(x.id,'Steht im Regal, nur für dich.')}
      catch(e){if(e.code!=='vorhanden')throw e;doppelt.hidden=false;doppelt.scrollIntoView({block:'center'})}})}
  const anfuegen=()=>tun(ok,async()=>{const kapitel=r.abgleich.kapitel.filter(k=>I.kapitel.get(k.i)??k.vorschlag).map(k=>k.i);
    let x;try{x=await ruf('POST',`/geschichten/${da.id}/nachimport`,{...opt(),stand:da.stand,kapitel,eingang:I.eingang})}catch(e){if(e.code==='veraltet'){vorschau();return meldung('Die Geschichte hat sich gerade geändert. Sieh dir den Vergleich noch einmal an.')}throw e}
    await fertig(da.id,[x.neu&&`${mehrzahl(x.neu,'Kapitel','Kapitel')} angehängt`,x.geaendert&&mehrzahl(x.geaendert,'neue Fassung','neue Fassungen')].filter(Boolean).join(', ')+(x.neu||x.geaendert?'.':'Nichts geändert.'))});
  const doppelt=el('div',{className:'kasten',hidden:!da||!!r.abgleich},absatz(da?.gleich?`Genau diesen Text gibt es schon: »${da.titel}«${da.papierkorb?', im Papierkorb':''}.`:da?`Ein anderer Stand dieses Chats liegt im Papierkorb: »${da.titel}«. Hol ihn in den Einstellungen zurück, wenn du nur die neuen Kapitel anhängen willst. Sonst entsteht eine eigene Geschichte.`:'Genau diesen Text gibt es schon.'),da?.gleich&&!da.papierkorb&&knopf('Neu aufbereiten','neben',e=>{I.zu=da.id;I.da=false;vorschau(e.target)}),' ',(!da||da.gleich)&&knopf('Trotzdem ein zweites Mal importieren','neben',()=>speichern(true)));
  v.replaceChildren(...[el('div',{className:'bk'},el('h1',{textContent:'Vorschau'}),knopf(I.eingang?'Später':'Verwerfen','link',()=>{const zu=I.zu;importLeeren();zu?history.back():tun(null,()=>zeige('import'))})),doppelt,
    r.abgleich&&absatz(I.zu?`»${da.titel}« wird aus dem Originaltext neu aufbereitet. Geändert wird nur, was du hier annimmst.`:`Diesen Chat gibt es schon: »${da.titel}«.`),r.abgleich&&!I.zu&&auswahl('Wohin?',[[true,'Neues übernehmen'],[false,'Eigene Geschichte']],I.dazu,w=>{I.dazu=w;zeigen(r)}),
    !dazu&&el('label',{},r.auto?'Titel (der aus dem Export ist automatisch vergeben)':'Titel',titel),
    r.sw&&auswahl('Aufteilung',[['kapitel','Jede Antwort ein Kapitel'],['szene','Alles ein Kapitel']],I.teile,(w,b)=>{I.teile=w;vorschau(b)}),
    auswahl('Anführungszeichen',[['»','»So«'],['„','„So“']],I.anfuehrung,(w,b)=>{I.anfuehrung=w;vorschau(b)}),
    !dazu&&auswahl('Stand',[['offen','Unfertig'],['fertig','Fertig']],I.status,w=>I.status=w),
    ...(r.fraglich.length?[el('h2',{textContent:'Kommentar oder Geschichte?'}),...r.fraglich.map(f=>el('div',{className:'kasten'},absatz('Vor der ersten Trennlinie steht ein kurzer Text. Gehört er zur Geschichte?'),el('q',{textContent:f.p.replaceAll('*','')}),el('q',{textContent:`Danach: ${f.folgt.replaceAll('*','')} …`}),auswahl('Was ist das?',[['text','Geschichte'],['weg','Kommentar, weglassen']],f.wahl,(w,b)=>{I.wahl[f.id]=w;vorschau(b)})))]:[]),
    ...(dazu?abgleich(r,ok):[]),
    ...(r.neu.length?[el('h2',{textContent:'Umgeschriebene Stellen'}),...r.neu.map(n=>el('div',{className:'kasten'},el('p',{textContent:`Zu »${r.namen[n.id]||`Kapitel ${n.kapitel}`}«: ${FALL[n.art]}`}),n.anweisung&&el('q',{textContent:`Deine Anweisung: ${n.anweisung.slice(0,300)}`}),n.vorher&&el('q',{textContent:`Vorher: ${n.vorher}`}),n.nachher&&el('q',{textContent:`Nachher: ${n.nachher}`}),auswahl('Was tun?',n.moeglich.map(m=>[m,WAHL[m]]),n.wahl,(w,b)=>{I.wahl[n.id]=w;vorschau(b)}))),el('p',{className:'klein',textContent:'Die ältere Fassung bleibt gespeichert.'})]:[]),
    ...(dazu?[]:[el('h2',{textContent:mehrzahl(r.kapitel.length,'Kapitel','Kapitel')}),el('ul',{className:'liste'},...r.kapitel.map(k=>el('li',{},el('b',{textContent:[k.nummer,k.titel].filter(Boolean).join(': ')}),el('p',{textContent:`${mehrzahl(k.worte,'Wort','Wörter')}. ${k.anfang.replaceAll('*','')}`}))))]),
    ...(r.weg.length||I.behalten.size?[el('h2',{textContent:'Weggelassen'}),...weggelassen(r.weg),I.behalten.size?knopf(`${mehrzahl(I.behalten.size,'behaltene Stelle','behaltene Stellen')} wieder weglassen`,'link',e=>{I.behalten.clear();vorschau(e.target)}):null]:[]),
    ...(r.hinweise.length?[el('h2',{textContent:'Fremde Schriftzeichen'}),el('p',{textContent:'Sie bleiben im Text. Schau nach, ob sie dort hingehören.'}),el('ul',{className:'liste'},...r.hinweise.map(h=>el('li',{textContent:h})))]:[]),
    el('p',{className:'klein',textContent:[arbeit.length&&`Bearbeitet: ${arbeit.join(', ')}.`,r.zusammenfassung&&'Die Zusammenfassung wird mitgespeichert.','Der Originaltext bleibt unverändert erhalten.'].filter(Boolean).join(' ')}),ok].filter(Boolean))}
ansicht('import',async()=>{if(I?.text&&!I.da){const r=await holen().catch(e=>{if(e.code==='leer')I=null;throw e});I.da=true;return()=>{zeigen(r);hintergrund('import')}}
  const f=I?null:await anfang();return()=>{f?.();hintergrund('import')}});
