/* Import: Datei, Einfügen oder Teilen-Menü, danach Vorschau. Nichts verschwindet stillschweigend. */
import{$,el,Z,ruf,zeige,tun,ansicht,knopf,mehrzahl,meldung,zahl}from'./basis.js';
import{hintergrund}from'./einband.js';
import{auswahl}from'./geschichte.js';
let I=null;                                   // angefangener Import, nur im Arbeitsspeicher
export const importLeeren=()=>{I=null;$('v-import').replaceChildren()};
export const importOffen=()=>!!I?.text;
export function importStarten(text){I={text,anfuehrung:Z.einst?.anfuehrung||'»',teile:'kapitel',behalten:new Set,wahl:{},titel:null,status:'offen'}}
const opt=()=>({text:I.text,anfuehrung:I.anfuehrung,teile:I.teile,behalten:[...I.behalten],wahl:I.wahl});

function anfang(){
  const v=$('v-import'),datei=el('input',{type:'file',accept:'.md,.markdown,.txt,text/markdown,text/plain',hidden:true}),feld=el('textarea',{className:'feld',placeholder:'Text hier einfügen',spellcheck:false}),weiter=knopf('Vorschau ansehen','haupt breit',()=>los(feld.value));
  feld.setAttribute('aria-label','Text einfügen');
  const los=t=>{if(!t.trim())return meldung('Da ist noch kein Text.');if(t.length>5e6)return meldung('Die Datei ist zu groß.');importStarten(t);vorschau(weiter)};
  datei.onchange=async()=>{const d=datei.files[0];datei.value='';if(d)los(await d.text())};
  v.replaceChildren(el('div',{className:'bk'},el('h1',{textContent:'Importieren'})),el('p',{textContent:'Nimm den Markdown-Export aus SpicyWriter oder eine andere Textdatei. Du siehst erst eine Vorschau, bevor etwas gespeichert wird.'}),datei,knopf('Datei auswählen','haupt breit',()=>datei.click()),el('h2',{textContent:'Oder einfügen'}),feld,el('p'),weiter);
  v.ondragover=e=>e.preventDefault();v.ondrop=async e=>{e.preventDefault();const d=e.dataTransfer.files[0];if(d)los(await d.text())}}

async function vorschau(k){const s=$('v-import'),y=s.scrollTop;await tun(k,async()=>{const r=await ruf('POST','/import/vorschau',opt());if(!I)return;zeigen(r);s.scrollTop=I.da?y:0;I.da=true});if(I&&!I.da)I=null}
const FALL={ersetzt:'Dieses Kapitel wurde neu geschrieben.',stelle:'Eine Stelle wurde geändert.',unklar:'Hier wurde vielleicht etwas umgeschrieben, aber der Text passt zu keinem früheren.'},WAHL={ersetzt:'Kapitel ersetzen',stelle:'Nur die Stelle',eigen:'Eigenes Kapitel'};
function zeigen(r){
  const v=$('v-import'),titel=el('input',{className:'feld',value:I.titel??(r.auto?'':r.titel),maxLength:200,placeholder:r.auto?r.titel:'Titel der Geschichte',oninput:()=>I.titel=titel.value}),ok=knopf('Ins Regal stellen','haupt breit',()=>speichern(false));
  const z=r.zaehler,arbeit=[[z.q,'Anführungszeichen'],[z.d,'Gedankenstriche'],[z.e,'Auslassungen'],[z.s,'Leerzeichen'],[z.t,'Denkprozesse entfernt'],[z.u,'Anweisungen herausgenommen']].filter(x=>x[0]).map(([n,t])=>`${zahl(n)} ${t}`);
  async function speichern(trotzdem){if(!titel.value.trim()){titel.focus();return meldung('Die Geschichte braucht noch einen Titel.')}
    await tun(ok,async()=>{try{const x=await ruf('POST','/import',{...opt(),titel:titel.value,status:I.status,trotzdem});importLeeren();Z.cur=x.id;history.state?.tiefe?history.go(-history.state.tiefe):await zeige('regal');meldung('Steht im Regal, nur für dich.')}
      catch(e){if(e.code!=='vorhanden')throw e;doppelt.hidden=false;doppelt.scrollIntoView({block:'center'})}})}
  const da=r.vorhanden,doppelt=el('div',{className:'kasten',hidden:!da},el('p',{textContent:da?.gleich?`Genau diesen Text gibt es schon: »${da.titel}«${da.papierkorb?', im Papierkorb':''}.`:da?`Ein anderer Stand dieses Chats ist schon da: »${da.titel}«${da.papierkorb?', im Papierkorb':''}. Der Import legt eine zweite Geschichte an. Neue Kapitel anhängen kommt in Phase 1b.`:''}),da?.gleich&&knopf('Trotzdem ein zweites Mal importieren','neben',()=>speichern(true)));
  v.replaceChildren(...[el('div',{className:'bk'},el('h1',{textContent:'Vorschau'}),knopf('Verwerfen','link',()=>{importLeeren();anfang()})),doppelt,
    el('label',{},r.auto?'Titel (der aus dem Export ist automatisch vergeben)':'Titel',titel),
    r.sw&&auswahl('Aufteilung',[['kapitel','Jede Antwort ein Kapitel'],['szene','Alles ein Kapitel']],I.teile,(w,b)=>{I.teile=w;vorschau(b)}),
    auswahl('Anführungszeichen',[['»','»So«'],['„','„So“']],I.anfuehrung,(w,b)=>{I.anfuehrung=w;vorschau(b)}),
    auswahl('Stand',[['offen','Unfertig'],['fertig','Fertig']],I.status,w=>I.status=w),
    ...(r.neu.length?[el('h2',{textContent:'Umgeschriebene Stellen'}),...r.neu.map(n=>el('div',{className:'kasten'},el('p',{textContent:`Zu Kapitel ${n.kapitel}: ${FALL[n.art]}`}),n.anweisung&&el('q',{textContent:`Deine Anweisung: ${n.anweisung.slice(0,300)}`}),n.vorher&&el('q',{textContent:`Vorher: ${n.vorher}`}),n.nachher&&el('q',{textContent:`Nachher: ${n.nachher}`}),auswahl('Was tun?',n.moeglich.map(m=>[m,WAHL[m]]),n.wahl,(w,b)=>{I.wahl[n.id]=w;vorschau(b)}))),el('p',{className:'klein',textContent:'Die ältere Fassung bleibt gespeichert.'})]:[]),
    el('h2',{textContent:mehrzahl(r.kapitel.length,'Kapitel','Kapitel')}),el('ul',{className:'liste'},...r.kapitel.map(k=>el('li',{},el('b',{textContent:[k.nummer,k.titel].filter(Boolean).join(': ')}),el('p',{textContent:`${mehrzahl(k.worte,'Wort','Wörter')}. ${k.anfang.replaceAll('*','')}`})))),
    ...(r.weg.length||I.behalten.size?[el('h2',{textContent:'Weggelassen'}),el('ul',{className:'liste'},...r.weg.map(g=>el('li',{className:'zeile'},el('div',{},el('b',{textContent:g.w}),el('p',{textContent:g.p})),knopf('Behalten','neben',e=>{I.behalten.add(g.id);vorschau(e.target)})))),I.behalten.size?knopf(`${mehrzahl(I.behalten.size,'behaltene Stelle','behaltene Stellen')} wieder weglassen`,'link',e=>{I.behalten.clear();vorschau(e.target)}):null]:[]),
    ...(r.hinweise.length?[el('h2',{textContent:'Fremde Schriftzeichen'}),el('p',{textContent:'Sie bleiben im Text. Schau nach, ob sie dort hingehören.'}),el('ul',{className:'liste'},...r.hinweise.map(h=>el('li',{textContent:h})))]:[]),
    el('p',{className:'klein',textContent:[arbeit.length&&`Bearbeitet: ${arbeit.join(', ')}.`,r.zusammenfassung&&'Die Zusammenfassung wird mitgespeichert.','Der Originaltext bleibt unverändert erhalten.'].filter(Boolean).join(' ')}),ok].filter(Boolean))}
ansicht('import',async()=>{if(I?.text&&!I.da){const r=await ruf('POST','/import/vorschau',opt()).catch(e=>{if(e.code==='leer')I=null;throw e});I.da=true;return()=>{zeigen(r);hintergrund('import')}}
  return()=>{if(!I)anfang();hintergrund('import')}});
