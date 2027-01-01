/* Eine Geschichte: Angaben, Teilen, Papierkorb und der Faden durch die Kapitel. Gelesen wird im Reader. */
import{$,el,Z,ruf,zu,tun,ansicht,knopf,mehrzahl,minuten,meldung,zahl,ruhig,klamm,nurNetz,ohneNetz}from'./basis.js';
import{buch,ablegen}from'./abgleich.js';
import{einband,hintergrund,bandfarben}from'./einband.js';
import{name,fertig}from'./regal.js';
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
    el('div',{className:'gkopf'},bild,el('div',{},el('h1',{textContent:g.titel}),el('p',{textContent:`${teilt}. ${mehrzahl(g.kapitel,'Kapitel','Kapitel')}, ${zahl(g.worte)} Wörter, ${minuten(g.worte)}.`}),knopf(!g.gelesen?'Lesen':fertig(g)?'Noch einmal lesen':'Weiterlesen','haupt',()=>zu('leser',g.id)),(g.reihe||g.tags.length||g.bewertung)&&el('p',{textContent:[g.reihe&&(g.band?`${g.reihe}, Band ${g.band}`:g.reihe),g.bewertung&&`${g.bewertung} von 5 Sternen`,...g.tags].filter(Boolean).join(', ')}))),
    g.klappentext&&el('p',{textContent:g.klappentext}),
    darf&&nurNetz(el('div',{className:'reihe'},knopf('Angaben ändern','neben',()=>bearbeiten(g)),(g.kapitel>1||g.text.some(k=>k.teile.length>1))&&knopf('Kapitel ordnen','neben',()=>{ordnen(g);v.scrollTop=0}),
      g.original&&knopf('Neu aufbereiten','neben',e=>tun(e.target,async()=>{const o=await ruf('GET',`/geschichten/${g.id}/original`);importStarten(o.text,{zu:g.id});zu('import')})))),
    darf&&ohneNetz('Ändern, Teilen und der Papierkorb brauchen eine Verbindung zu TaleVault.'),
    faden(g),
    g.zusammenfassung&&el('details',{},el('summary',{},'Zusammenfassung aus dem Export ',el('span',{textContent:'verrät die Handlung'})),el('p',{className:'text',textContent:g.zusammenfassung})),
    ...(g.meine?[el('h2',{textContent:'Teilen'}),nurNetz(auswahl('Teilen',[['privat','Nur ich'],['lesen','Nur lesen'],['schreiben','Gemeinsam schreiben']],g.sichtbarkeit,(w,b)=>tun(b,async()=>{neu(await ablegen(await ruf('POST',`/geschichten/${g.id}/teilen`,{stand:g.stand,sichtbarkeit:w})));meldung(w==='privat'?'Jetzt nur noch für dich.':'Geteilt.')}))),
      el('p',{className:'klein',textContent:'Geteilt heißt: Die andere Person sieht Text, Angaben und Zusammenfassung. Du kannst es jederzeit zurücknehmen. Das andere Handy löscht seine Kopie dann beim nächsten Kontakt mit TaleVault.'}),
      nurNetz(el('div',{className:'reihe'},knopf('In den Papierkorb','neben',e=>tun(e.target,async()=>{await ruf('POST',`/geschichten/${g.id}/papierkorb`,{});Z.cur=null;zu('regal');meldung('Liegt im Papierkorb. Du findest ihn in den Einstellungen.')}))))]:[]).filter(Boolean));
  for(const x of[...v.childNodes])if(x.nodeType===3)x.remove()}

/* Der Faden durch die Kapitel: farbig, was gelesen ist, und die Nadel dort, wo man steht. */
function faden(g){
  const l=g.gelesen,hier=l&&!fertig(g)?l.kapitel+(l.anteil>=1):-1,stand=l?l.kapitel+l.anteil:0;
  const liste=el('ol',{id:'kapitel'},...g.text.map((k,i)=>{
    const lage=stand>=i+1?'Gelesen':i===hier&&stand>i?`Hier bist du, noch ${minuten(k.worte*(1-stand+i))}`:minuten(k.worte);
    const d=el('details',{open:i===hier||g.kapitel===1},el('summary',{},el('h2',{textContent:kname(k,i)}),el('p',{textContent:lage+(k.fassungen>1?`, ${k.fassungen} Fassungen`:'')})),
      el('div',{className:'kakt'},el('p',{textContent:k.teile[0].anfang.replaceAll('*','')+(k.teile[0].anfang.length>=160?' …':'')}),el('div',{className:'reihe'},knopf('Lesen','neben',()=>zu('leser',`${g.id}/${k.id}`)),k.fassungen>1&&nurNetz(knopf('Fassungen','neben',e=>tun(e.target,()=>verlauf(g,k,i)))))));d.name='kapitel';return el('li',{},d)}),
    el('li',{className:'ende'},el('p',{textContent:g.status==='fertig'?'Hier endet die Geschichte.':'Hier hört die Geschichte bisher auf.'})));
  const bild=document.createElementNS('http://www.w3.org/2000/svg','svg');bild.id='fadenbild';bild.setAttribute('aria-hidden','true');const f=el('div',{className:'faden'},bild,liste);let erst=true;
  new ResizeObserver(()=>{if(f.isConnected&&f.offsetWidth){zeichneFaden(f,bild,liste,g,stand,erst);erst=false}}).observe(liste);return f}
/* Nur Zahlen und feste Farben kommen in das SVG, nie Text aus der Geschichte. */
function zeichneFaden(f,v,liste,g,stand,zuerst){
  const r=f.getBoundingClientRect(),x=30,y=[...liste.children].map(l=>l.getBoundingClientRect().top-r.top+(l.className==='ende'?34:42)),n=y.length-1,y0=-8,[c1,c2]=bandfarben(g),k=Math.min(n-1,Math.floor(stand)),teil=stand>=n?1:stand-k;
  let d=`M${x} ${y0}C${x-9} ${y0+(y[0]-y0)*.4} ${x+10} ${y[0]-(y[0]-y0)*.3} ${x} ${y[0]}`;for(let i=1;i<=n;i++){const h=y[i]-y[i-1],s=i%2?1:-1;d+=`C${x+13*s} ${y[i-1]+h*.33} ${x-11*s} ${y[i]-h*.33} ${x} ${y[i]}`}
  const bis=stand?y[k]+(y[k+1]-y[k])*klamm(teil,.12,1)*.86:0,K='M-1-13C-3-7 9-8 9 0S-3 8-7 3-5-8 2-6 6 7 1 13',m=i=>`<path transform="translate(${x} ${y[i]})" d="${K}"`;
  let s=`<path d="${d}" stroke="#8d7188" stroke-width="2.5"/>`+[-9,-3,4,10].map((q,i)=>`<path d="M${x} ${y[n]-3}q${q*.2} 12 ${q} ${22+i%2*7}" stroke="#8d7188" stroke-width="1.8"/>`).join('');
  g.text.forEach((c,i)=>{if(c.fassungen>1)s+=`<path d="M${x} ${y[i]+12}C${x-22} ${y[i]+30} ${x-22} ${y[i+1]-44} ${x} ${y[i+1]-22}" stroke="#8d7188" stroke-width="2.5" stroke-dasharray="1 6"/>`;if(stand<=i)s+=m(i)+' stroke="#8d7188" stroke-width="3"/>'});
  if(bis){const w=i=>m(i)+` style="stroke:${c1}" stroke-width="6.5"/>`+m(i)+` style="stroke:${c2}" stroke-width="6.5" stroke-dasharray="3 5" stroke-linecap="butt" opacity=".8"/>`;
    s+=`<clipPath id="bis"><rect x="-20" y="${y0-6}" width="100" height="${bis-y0+6}"/></clipPath><g clip-path="url(#bis)"><path d="${d}" stroke="#160a14" stroke-width="9" opacity=".45" transform="translate(2 3)"/><path d="${d}" style="stroke:${c1}" stroke-width="6.5"/><path d="${d}" style="stroke:${c2}" stroke-width="6.5" stroke-dasharray="4 6" stroke-linecap="butt" opacity=".8"/>${g.text.map((c,i)=>stand>i?w(i):'').join('')}</g>`;
    if(teil<1)s+=`<g transform="translate(${x} ${bis}) rotate(8)"><path d="M0-6C4 6 3 26 0 40-3 26-4 6 0-6z" fill="#f2ecf0" stroke="#8d7d8a" stroke-width=".8"/><path d="M0 1v8" stroke="#6d5a69" stroke-width="1.6"/></g>`}
  v.innerHTML=s;const b=v.querySelector('#bis rect');if(zuerst&&b&&!ruhig)b.animate([{height:'0px'},{height:bis-y0+6+'px'}],{duration:900,easing:'cubic-bezier(.3,.1,.2,1)'})}

/* Verlauf eines Kapitels: wer wann was geändert hat, und der Weg zurück. Nur mit Verbindung. */
const WIE={import:'Importiert',hand:'Bearbeitet',sw:'Von SpicyWriter',ollama:'Von Ollama',korrektur:'Korrigiert'};
const stellen=l=>l.slice(0,40).flatMap(s=>[[s.alt,'Vorher'],[s.neu,'Danach']].filter(x=>x[0].length).flatMap(([t,w])=>[el('b',{textContent:w}),...t.map(x=>el('q',{},...satz(x==='***'?'⁂':x)))]));
async function verlauf(g,k,i){
  const v=$('v-geschichte'),darf=g.meine||g.sichtbarkeit==='schreiben',teile=await Promise.all(k.teile.map(t=>ruf('GET',`/geschichten/${g.id}/kapitel/${t.id}/fassungen`)));
  const zeit=s=>new Date(s*1000).toLocaleString('de-DE',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const eine=(t,f)=>{const ganz=el('details',{},el('summary',{textContent:'Ganzer Text'}));ganz.ontoggle=()=>{if(!ganz.open||ganz.childElementCount>1)return;tun(null,async()=>{const x=await ruf('GET',`/geschichten/${g.id}/kapitel/${t.id}/fassungen/${f.nr}`);ganz.append(el('div',{className:'text',lang:'de'},...x.bloecke.map(b=>b.t==='b'?el('p',{className:'bruch',textContent:'⁂'}):el('p',{},...satz(b.s)))))})};
    return el('div',{className:'kasten'},el('p',{},el('b',{textContent:f.aktuell?'Diese Fassung liest du':`Fassung ${f.nr}`})),el('p',{className:'leise',textContent:`${WIE[f.herkunft]||f.herkunft} von ${name(f.von)}, ${zeit(f.zeit)}. ${mehrzahl(f.worte,'Wort','Wörter')}.`}),
      f.stellen.length>0&&el('details',{},el('summary',{textContent:mehrzahl(f.stellen.length,'Stelle geändert','Stellen geändert')}),...stellen(f.stellen)),ganz,
      darf&&!f.aktuell&&nurNetz(knopf('Zurückholen','neben',e=>tun(e.target,async()=>{await ruf('POST',`/geschichten/${g.id}/kapitel/${t.id}/fassungen/${f.nr}/zurueck`,{stand:g.stand});zeigen(await buch(g.id));v.scrollTop=0;meldung('Zurückgeholt. Die andere Fassung bleibt im Verlauf.')}))))};
  v.replaceChildren(kopf(kname(k,i),knopf('Fertig','link',()=>{zeigen(g);v.scrollTop=0})),...k.teile.flatMap((t,j)=>[k.teile.length>1&&el('h2',{textContent:t.titel||`Teil ${j+1}`}),...teile[j].map(f=>eine(t,f))]).filter(Boolean));v.scrollTop=0}

/* Zusammenlegen verbindet ein Kapitel mit dem vorigen, der Text bleibt derselbe und lässt sich jederzeit wieder trennen. */
function ordnen(g){
  const v=$('v-geschichte'),setze=(id,angehaengt,text)=>e=>tun(e.target,async()=>{const n=await ablegen(await ruf('POST',`/geschichten/${g.id}/kapitel/${id}`,{stand:g.stand,angehaengt})),y=v.scrollTop;ordnen(n);v.scrollTop=y;meldung(text)});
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
  form.onsubmit=e=>{e.preventDefault();const d=form.elements;tun(ok,async()=>{zeigen(await ablegen(await ruf('PATCH',`/geschichten/${g.id}`,{stand:g.stand,titel:d.titel.value,reihe:d.reihe.value,band:band.value?+band.value:null,tags:tags.value.split(',').map(t=>t.trim()).filter(Boolean),klappentext:d.klappentext.value,bewertung:stern,status})));$('v-geschichte').scrollTop=0;meldung('Gespeichert.')})};
  v.replaceChildren(kopf('Angaben ändern'),form);v.scrollTop=0}
ansicht('geschichte',async id=>{const g=await buch(id);Z.cur=id;return()=>{zeigen(g);hintergrund('geschichte')}});
