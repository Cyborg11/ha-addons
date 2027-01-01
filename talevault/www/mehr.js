/* Einstellungen: Sperre, PIN, Geräte, Papierkorb */
import{$,el,Z,ruf,antwort,zeige,tun,ansicht,knopf,meldung,datum,mehrzahl,nurNetz,ohneNetz}from'./basis.js';
import{hintergrund}from'./einband.js';
import{auswahl}from'./geschichte.js';
import{sperren}from'./sperre.js';
import{neuePinMerken}from'./schloss.js';
import{A,abgleich,entscheiden}from'./abgleich.js';
import{DAUER,wartend,verwerfen}from'./lager.js';
const neu=()=>zeige('mehr');
const zeitpunkt=s=>new Date(s*1000).toLocaleString('de-DE',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
/* Der Zustand der Sicherung. Gewarnt wird nach drei Tagen ohne Erfolg. */
function sicherung(s){
  const text=!s.moeglich?'Ob gesichert wird, weiß TaleVault nur als Add-on in Home Assistant.':s.letzte?`Zuletzt auf dem NAS gesichert: ${zeitpunkt(s.letzte)}.`:'Auf dem NAS liegt noch keine Sicherung mit TaleVault.';
  return[s.uebernommen&&el('div',{className:'kasten'},el('p',{textContent:`Diese Bibliothek stammt aus einer Sicherung vom ${zeitpunkt(s.uebernommen)}. Was danach dazukam, fehlt.`}),knopf('Verstanden','neben',b=>tun(b.target,async()=>{await ruf('POST','/sicherung/gesehen',{});await neu()}))),
    el('p',{className:s.warnung?'warn':'leise',textContent:text+(s.warnung?` Seit ${s.tage} Tagen fehlt eine neue. Prüfe in Home Assistant unter Einstellungen, System, Backups, ob das NAS erreichbar und TaleVault ausgewählt ist.`:'')}),
    s.nur_pi&&el('p',{className:'warn',textContent:'Eine neuere Sicherung liegt nur auf dem Pi selbst. Geht er kaputt, ist sie mit weg.'}),
    s.moeglich&&!s.abfrage&&el('p',{className:'leise',textContent:'Home Assistant antwortet gerade nicht auf die Frage nach Sicherungen.'})].filter(Boolean)}
/* Was auf diesem Gerät liegt und was noch wartet. */
/* Dieselbe Stelle an zwei Orten geändert: beide Fassungen nebeneinander, nichts wird still überschrieben. */
function wahl(e,titel){
  const text=l=>l.length?l.map(t=>el('q',{textContent:t.replaceAll('*','')||'⁂'})):[el('q',{textContent:'Absatz gelöscht'})],nimm=(meine,t)=>b=>tun(b.target,async()=>{await entscheiden(e,meine);await neu();meldung(t)}),weg=e.jetzt===null;
  return el('div',{className:'kasten'},el('p',{},el('b',{textContent:`Zwei Fassungen${titel?` in »${titel}«`:''}`})),el('b',{textContent:'Deine'}),...text(e.daten.neu.map(b=>b.s||'***')),el('b',{textContent:'Jetzt im Buch'}),...text(weg?[]:[e.jetzt]),
    weg&&el('p',{className:'klein',textContent:'Der Absatz wurde inzwischen gelöscht. Kopiere deinen Text, wenn du ihn woanders einfügen willst.'}),
    el('div',{className:'reihe'},knopf(weg?'Meine verwerfen':'So lassen','neben',nimm(false,'Die Fassung im Buch bleibt.')),!weg&&knopf('Meine nehmen','haupt',nimm(true,'Deine Fassung gilt. Die andere bleibt im Verlauf.'))))}
const WAS={text:d=>d.neu.length?'Geänderter Text':'Gelöschter Absatz',lesestand:()=>'Lesestand',lesen:()=>'Schriftbild',markierungen:d=>d.art==='lesezeichen'?'Lesezeichen':d.notiz?'Notiz':'Markierung'};
async function handy(){
  const alle=await wartend(Z.ich),l=alle.filter(e=>!e.konflikt),fest=DAUER&&await navigator.storage?.persisted?.().catch(()=>false),n=Z.liste.length,fehlt=A.fehlt,hat=n-fehlt;
  const titel=e=>Z.liste.find(g=>g.id===e.gid)?.titel,stand=A.zeit?` Abgeglichen ${new Date(A.zeit).toLocaleString('de-DE',{weekday:'long',hour:'2-digit',minute:'2-digit'})}.`:'';
  return[...alle.filter(e=>e.konflikt).map(e=>wahl(e,titel(e))),el('h2',{textContent:Z.netz?'Auf diesem Gerät':'Offline'}),
    !Z.netz&&el('p',{textContent:`${DAUER?'Lesen, Suchen, Notizen und Bearbeiten gehen weiter.':'Ohne Verbindung geht am PC nur weiter, was schon geöffnet ist.'}${navigator.onLine?' Dieses Gerät hat Netz, erreicht TaleVault aber nicht. Ist Tailscale an?':''}`}),
    el('p',{className:'leise',textContent:(DAUER?fehlt?`${hat} von ${n} Geschichten liegen hier, der Rest wird geladen.`:n===1?'Die eine Geschichte liegt vollständig hier.':`Alle ${n} Geschichten liegen vollständig hier.`:'Am PC bleibt nichts gespeichert, außer was noch auf den Abgleich wartet.')+stand}),
    l.length>0&&el('ul',{className:'liste'},...l.map(e=>el('li',{className:'zeile'},el('div',{},el('b',{textContent:WAS[e.art](e.daten)+(titel(e)?` in »${titel(e)}«`:'')}),el('p',{textContent:e.fehlt?`Ließ sich nicht übernehmen. Dein Text: ${e.daten.notiz||e.daten.neu?.map(b=>b.s||'***').join(' ')||''}`:'Wartet auf den Abgleich'})),e.fehlt&&knopf('Verwerfen','neben',b=>tun(b.target,async()=>{await verwerfen(e);await neu()}))))),
    DAUER&&!fest&&el('p',{className:'klein',textContent:'Der Browser hat dauerhaften Speicher noch nicht zugesagt. Wird das Handy sehr voll, könnte er die Kopien löschen. Als installierte App ist das unwahrscheinlicher.'}),
    knopf('Jetzt abgleichen','neben breit',b=>tun(b.target,async()=>{await abgleich();await neu();meldung('Abgeglichen.')}))].filter(Boolean)}
async function exportieren(){
  let r;try{r=await fetch('/api/export')}catch{throw{code:'netz'}}if(!r.ok)return antwort(r);
  const u=URL.createObjectURL(await r.blob()),t=new Date().toLocaleDateString('sv');el('a',{href:u,download:`talevault-${t}.zip`}).click();setTimeout(()=>URL.revokeObjectURL(u),60000);meldung('Der Export liegt in deinen Downloads.')}
function pinForm(){const feld=(n,t,a)=>el('label',{},t,el('input',{className:'feld',name:n,type:'password',inputMode:'numeric',pattern:'[0-9]{4}',maxLength:4,required:true,autocomplete:a})),ok=el('button',{className:'neben',textContent:'PIN ändern'});
  const f=el('form',{},feld('alt','Bisherige PIN','current-password'),feld('neu','Neue PIN, vier Ziffern','new-password'),ok);
  f.onsubmit=e=>{e.preventDefault();tun(ok,async()=>{await ruf('POST','/pin',{alt:f.elements.alt.value,neu:f.elements.neu.value});await neuePinMerken(f.elements.neu.value);f.reset();meldung('Die neue PIN gilt ab jetzt.')})};return f}
ansicht('mehr',async()=>{
  let e=Z.einst,korb=null,s=null;if(Z.netz||navigator.onLine)try{[e,korb,s]=await Promise.all([ruf('GET','/ich',undefined,{frist:8000}),ruf('GET','/papierkorb',undefined,{frist:8000}),ruf('GET','/sicherung',undefined,{frist:8000})]);Z.einst={...e,lesen:Z.einst.lesen}}catch(x){if(x?.code!=='netz')throw x}
  const da=await handy();
  const setze=d=>(w,b)=>tun(b,async()=>{await ruf('PATCH','/ich',d(w));Object.assign(Z.einst,d(w));meldung('Gespeichert.')});
  return()=>{hintergrund('mehr');$('v-mehr').replaceChildren(
    el('div',{className:'bk'},el('h1',{textContent:e.name}),knopf('Jetzt sperren','link',sperren)),
    ...da,...(korb?[el('h2',{textContent:'Sicherung'}),...sicherung(s),
    el('p',{className:'leise',textContent:'Der Export enthält alle deine Geschichten mit Fassungen und Originaltexten, auch die im Papierkorb. Geschichten der anderen Person sind nie dabei. Zurückholen kannst du ihn über Import.'}),
    nurNetz(knopf('Alles als ZIP herunterladen','neben breit',b=>tun(b.target,exportieren)))]:[ohneNetz('Alles Weitere auf dieser Seite braucht eine Verbindung.')]),
    el('h2',{textContent:'Sperre'}),el('p',{className:'leise',textContent:'Nach so vielen Minuten ohne Berührung fragt TaleVault wieder nach der PIN.'}),
    nurNetz(auswahl('Sperre nach',[[2,'2'],[5,'5'],[10,'10'],[30,'30'],[0,'Nie']],e.sperre_min,setze(w=>({sperre_min:w})))),nurNetz(pinForm()),
    el('p',{className:'klein',textContent:'Die PIN schützt vor versehentlichem Hineinschauen. Wer Home Assistant verwaltet oder vollen Zugriff auf ein Gerät oder eine Sicherung hat, kann die Geschichten beider Profile lesen.'}),
    el('h2',{textContent:'Anführungszeichen beim Import'}),nurNetz(auswahl('Anführungszeichen',[['»','»So«'],['„','„So“']],e.anfuehrung,setze(w=>({anfuehrung:w})))),
    el('h2',{textContent:'Angemeldete Geräte'}),el('p',{className:'leise',textContent:'Ein abgemeldetes Gerät löscht seine Kopien, sobald es TaleVault wieder erreicht.'}),el('ul',{className:'liste'},...e.geraete.map(g=>el('li',{className:'zeile'},el('div',{},el('b',{textContent:g.bezeichnung+(g.dieses?' (dieses hier)':'')}),el('p',{textContent:`Zuletzt am ${datum(g.zuletzt_gesehen)}, angemeldet seit ${datum(g.angelegt)}`})),
      nurNetz(knopf('Abmelden','neben',b=>tun(b.target,async()=>{if(g.dieses)await abgleich();await ruf('POST',`/geraete/${g.id}/abmelden`,{});if(g.dieses)return sperren(true);await neu();meldung('Gerät abgemeldet.')})))))),
    ...(korb?[el('h2',{textContent:'Papierkorb'}),korb.length?el('ul',{className:'liste'},...korb.map(g=>{
      const weg=knopf('Endgültig löschen','link warn',()=>{weg.replaceWith(el('div',{className:'kasten'},el('p',{textContent:`»${g.titel}« mit allen Fassungen und dem Originaltext löschen? Das lässt sich nicht rückgängig machen. In älteren Sicherungen von Home Assistant bleibt die Geschichte enthalten.`}),
        el('div',{className:'reihe'},knopf('Behalten','neben',neu),knopf('Löschen','haupt',b=>tun(b.target,async()=>{await ruf('DELETE',`/papierkorb/${g.id}`);await neu();meldung('Gelöscht.')})))))});
      return el('li',{},el('div',{className:'zeile'},el('div',{},el('b',{textContent:g.titel}),el('p',{textContent:`${mehrzahl(g.kapitel,'Kapitel','Kapitel')}, weggelegt am ${datum(g.papierkorb)}`})),knopf('Zurückholen','neben',b=>tun(b.target,async()=>{await ruf('POST',`/papierkorb/${g.id}/zurueckholen`,{});await neu();meldung('Steht wieder im Regal.')}))),weg)})):el('p',{className:'leise',textContent:'Der Papierkorb ist leer. Geleert wird er nur von dir, nie automatisch.'})]:[]))}});
