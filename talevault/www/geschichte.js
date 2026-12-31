/* Eine Geschichte: Angaben, Teilen, Papierkorb und der Text in schlichter Form. Der Reader kommt in Phase 2. */
import{$,el,Z,ruf,zu,tun,ansicht,knopf,mehrzahl,minuten,meldung,zahl,profile}from'./basis.js';
import{einband,hintergrund}from'./einband.js';
import{name}from'./regal.js';
import{importStarten}from'./einlesen.js';
/* *kursiv* wird zu <em>, alles andere bleibt reiner Text. */
export const satz=s=>s.split(/(\*[^*]+\*)/).map(t=>/^\*[^*]+\*$/.test(t)?el('em',{textContent:t.slice(1,-1)}):t);
const kopf=(titel,k)=>el('div',{className:'bk'},el('h1',{textContent:titel}),k);
export const zurueck=()=>{const b=el('button',{className:'rund',onclick:()=>history.back()});b.setAttribute('aria-label','Zurück');b.innerHTML='<svg viewBox="0 0 24 24"><path d="m14.5 5-7 7 7 7"/></svg>';return b};
export function auswahl(titel,werte,wert,f){const d=el('div',{className:'auswahl'});d.setAttribute('role','group');d.setAttribute('aria-label',titel);
  for(const[w,t]of werte){const b=knopf(t,'',()=>{[...d.children].forEach(x=>x.setAttribute('aria-pressed',x===b));f(w,b)});b.setAttribute('aria-pressed',w===wert);d.append(b)}return d}

const kname=(k,i)=>[k.nummer,k.titel].filter(Boolean).join(': ')||`Kapitel ${i+1}`;

function zeigen(g){
  const v=$('v-geschichte'),darf=g.meine||g.sichtbarkeit==='schreiben',bild=el('div',{className:'kbild'},einband(g)),neu=x=>{zeigen(x)};
  const teilt=g.sichtbarkeit==='privat'?'Nur für dich':g.meine?`${name(Z.profile.find(p=>p.id!==Z.ich)?.id)||'Das andere Profil'} ${g.sichtbarkeit==='lesen'?'liest mit':'schreibt mit'}`:`Von ${name(g.besitzer)} geteilt`;
  v.replaceChildren(el('div',{className:'bk'},zurueck()),
    el('div',{className:'gkopf'},bild,el('div',{},el('h1',{textContent:g.titel}),el('p',{textContent:`${teilt}. ${mehrzahl(g.kapitel,'Kapitel','Kapitel')}, ${zahl(g.worte)} Wörter, ${minuten(g.worte)}.`}),(g.reihe||g.tags.length||g.bewertung)&&el('p',{textContent:[g.reihe&&(g.band?`${g.reihe}, Band ${g.band}`:g.reihe),g.bewertung&&`${g.bewertung} von 5 Sternen`,...g.tags].filter(Boolean).join(', ')}))),
    g.klappentext&&el('p',{textContent:g.klappentext}),
    darf&&el('div',{className:'reihe'},knopf('Angaben ändern','neben',()=>bearbeiten(g)),(g.kapitel>1||g.text.some(k=>k.teile.length>1))&&knopf('Kapitel ordnen','neben',()=>{ordnen(g);v.scrollTop=0}),
      g.original&&knopf('Neu aufbereiten','neben',e=>tun(e.target,async()=>{const o=await ruf('GET',`/geschichten/${g.id}/original`);importStarten(o.text,{zu:g.id});zu('import')}))),
    ...g.text.map((k,i)=>el('details',{open:g.kapitel===1},el('summary',{},kname(k,i),' ',el('span',{textContent:minuten(k.worte)+(k.fassungen>1?`, ${k.fassungen} Fassungen`:'')})),
      el('div',{className:'text',lang:'de'},...k.bloecke.map(b=>b.t==='b'?el('p',{className:'bruch',textContent:'⁂'}):el('p',{},...satz(b.s)))))),
    g.zusammenfassung&&el('details',{},el('summary',{},'Zusammenfassung aus dem Export ',el('span',{textContent:'verrät die Handlung'})),el('p',{className:'text',textContent:g.zusammenfassung})),
    ...(g.meine?[el('h2',{textContent:'Teilen'}),auswahl('Teilen',[['privat','Nur ich'],['lesen','Nur lesen'],['schreiben','Gemeinsam schreiben']],g.sichtbarkeit,(w,b)=>tun(b,async()=>{neu(await ruf('POST',`/geschichten/${g.id}/teilen`,{stand:g.stand,sichtbarkeit:w}));meldung(w==='privat'?'Jetzt nur noch für dich.':'Geteilt.')})),
      el('p',{className:'klein',textContent:'Geteilt heißt: Die andere Person sieht Text, Angaben und Zusammenfassung. Du kannst es jederzeit zurücknehmen.'}),
      el('div',{className:'reihe'},knopf('In den Papierkorb','neben',e=>tun(e.target,async()=>{await ruf('POST',`/geschichten/${g.id}/papierkorb`,{});Z.cur=null;zu('regal');meldung('Liegt im Papierkorb. Du findest ihn in den Einstellungen.')})))]:[]).filter(Boolean));
  for(const x of[...v.childNodes])if(x.nodeType===3)x.remove()}

/* Zusammenlegen verbindet ein Kapitel mit dem vorigen, der Text bleibt derselbe und lässt sich jederzeit wieder trennen. */
function ordnen(g){
  const v=$('v-geschichte'),setze=(id,angehaengt,text)=>e=>tun(e.target,async()=>{const n=await ruf('POST',`/geschichten/${g.id}/kapitel/${id}`,{stand:g.stand,angehaengt}),y=v.scrollTop;ordnen(n);v.scrollTop=y;meldung(text)});
  v.replaceChildren(kopf('Kapitel ordnen',knopf('Fertig','link',()=>{zeigen(g);v.scrollTop=0})),el('p',{className:'leise',textContent:'Lege Kapitel zusammen, die eigentlich eins sind. Die folgenden rücken in der Zählung auf.'}),
    el('ul',{className:'liste ordnen'},...g.text.flatMap((k,i)=>{const n=g.text[i+1];return[
      el('li',{},el('b',{textContent:kname(k,i)}),...k.teile.flatMap((t,j)=>[j>0&&el('div',{className:'zeile naht'},el('span',{textContent:t.titel||'⁂'}),knopf('Hier trennen','link',setze(t.id,false,'Wieder getrennt.'))),el('p',{textContent:t.anfang.replaceAll('*','')})]).filter(Boolean),
        n&&knopf(`Mit ${n.nummer||'dem nächsten'} zusammenlegen`,'neben',setze(n.id,true,'Zusammengelegt.')))]})))}

function bearbeiten(g){
  const v=$('v-geschichte'),f=(n,o={})=>el(o.lang?'textarea':'input',{className:'feld',name:n,value:g[n]??'',maxLength:o.max||200,...(o.typ?{type:o.typ}:{}),...(o.pflicht?{required:true}:{})});
  let status=g.status,stern=g.bewertung;const sterne=el('div',{className:'sterne'}),malen=()=>sterne.replaceChildren(...[1,2,3,4,5].map(n=>{const b=knopf('★',n<=(stern||0)?'an':'',()=>{stern=stern===n?null:n;malen()});b.setAttribute('aria-label',`${n} von 5 Sternen`);b.setAttribute('aria-pressed',n===stern);return b}));malen();
  const band=el('input',{className:'feld',name:'band',type:'number',min:1,max:999,value:g.band??''}),tags=el('input',{className:'feld',name:'tags',value:g.tags.join(', ')}),ok=el('button',{className:'haupt',textContent:'Speichern'});
  const form=el('form',{autocomplete:'off'},el('label',{},'Titel',f('titel',{pflicht:1})),el('div',{className:'zwei'},el('label',{},'Reihe',f('reihe')),el('label',{},'Band',band)),el('label',{},'Tags, mit Komma getrennt',tags),el('label',{},'Klappentext',f('klappentext',{lang:1,max:4000})),
    el('p',{className:'feldname',textContent:'Bewertung'}),sterne,el('p',{className:'feldname',textContent:'Stand'}),auswahl('Stand',[['offen','Unfertig'],['fertig','Fertig']],status,w=>status=w),el('div',{className:'reihe'},knopf('Abbrechen','neben',()=>zeigen(g)),ok));
  form.onsubmit=e=>{e.preventDefault();const d=form.elements;tun(ok,async()=>{zeigen(await ruf('PATCH',`/geschichten/${g.id}`,{stand:g.stand,titel:d.titel.value,reihe:d.reihe.value,band:band.value?+band.value:null,tags:tags.value.split(',').map(t=>t.trim()).filter(Boolean),klappentext:d.klappentext.value,bewertung:stern,status}));$('v-geschichte').scrollTop=0;meldung('Gespeichert.')})};
  v.replaceChildren(kopf('Angaben ändern'),form);v.scrollTop=0}
ansicht('geschichte',async id=>{await profile();const g=await ruf('GET',`/geschichten/${id}`);Z.cur=id;return()=>{zeigen(g);hintergrund('geschichte')}});
