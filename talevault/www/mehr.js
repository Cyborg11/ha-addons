/* Einstellungen: Sperre, PIN, Geräte, Papierkorb */
import{$,el,Z,ruf,antwort,zeige,tun,ansicht,knopf,meldung,datum,mehrzahl}from'./basis.js';
import{hintergrund}from'./einband.js';
import{auswahl}from'./geschichte.js';
import{sperren}from'./sperre.js';
const neu=()=>zeige('mehr');
const zeitpunkt=s=>new Date(s*1000).toLocaleString('de-DE',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
/* Der Zustand der Sicherung. Gewarnt wird nach drei Tagen ohne Erfolg. */
function sicherung(s){
  const text=!s.moeglich?'Ob gesichert wird, weiß TaleVault nur als Add-on in Home Assistant.':s.letzte?`Zuletzt auf dem NAS gesichert: ${zeitpunkt(s.letzte)}.`:'Auf dem NAS liegt noch keine Sicherung mit TaleVault.';
  return[s.uebernommen&&el('div',{className:'kasten'},el('p',{textContent:`Diese Bibliothek stammt aus einer Sicherung vom ${zeitpunkt(s.uebernommen)}. Was danach dazukam, fehlt.`}),knopf('Verstanden','neben',b=>tun(b.target,async()=>{await ruf('POST','/sicherung/gesehen',{});await neu()}))),
    el('p',{className:s.warnung?'warn':'leise',textContent:text+(s.warnung?` Seit ${s.tage} Tagen fehlt eine neue. Prüfe in Home Assistant unter Einstellungen, System, Backups, ob das NAS erreichbar und TaleVault ausgewählt ist.`:'')}),
    s.nur_pi&&el('p',{className:'warn',textContent:'Eine neuere Sicherung liegt nur auf dem Pi selbst. Geht er kaputt, ist sie mit weg.'}),
    s.moeglich&&!s.abfrage&&el('p',{className:'leise',textContent:'Home Assistant antwortet gerade nicht auf die Frage nach Sicherungen.'})].filter(Boolean)}
async function exportieren(){
  let r;try{r=await fetch('/api/export')}catch{throw{code:'netz'}}if(!r.ok)return antwort(r);
  const u=URL.createObjectURL(await r.blob()),t=new Date().toLocaleDateString('sv');el('a',{href:u,download:`talevault-${t}.zip`}).click();setTimeout(()=>URL.revokeObjectURL(u),60000);meldung('Der Export liegt in deinen Downloads.')}
function pinForm(){const feld=(n,t,a)=>el('label',{},t,el('input',{className:'feld',name:n,type:'password',inputMode:'numeric',pattern:'[0-9]{4}',maxLength:4,required:true,autocomplete:a})),ok=el('button',{className:'neben',textContent:'PIN ändern'});
  const f=el('form',{},feld('alt','Bisherige PIN','current-password'),feld('neu','Neue PIN, vier Ziffern','new-password'),ok);
  f.onsubmit=e=>{e.preventDefault();tun(ok,async()=>{await ruf('POST','/pin',{alt:f.elements.alt.value,neu:f.elements.neu.value});f.reset();meldung('Die neue PIN gilt ab jetzt.')})};return f}
ansicht('mehr',async()=>{
  const[e,korb,s]=await Promise.all([ruf('GET','/ich'),ruf('GET','/papierkorb'),ruf('GET','/sicherung')]);Z.einst=e;
  const setze=d=>(w,b)=>tun(b,async()=>{await ruf('PATCH','/ich',d(w));Object.assign(Z.einst,d(w));meldung('Gespeichert.')});
  return()=>{hintergrund('mehr');$('v-mehr').replaceChildren(
    el('div',{className:'bk'},el('h1',{textContent:e.name}),knopf('Jetzt sperren','link',sperren)),
    el('h2',{textContent:'Sicherung'}),...sicherung(s),
    el('p',{className:'leise',textContent:'Der Export enthält alle deine Geschichten mit Fassungen und Originaltexten, auch die im Papierkorb. Geschichten der anderen Person sind nie dabei. Zurückholen kannst du ihn über Import.'}),
    knopf('Alles als ZIP herunterladen','neben breit',b=>tun(b.target,exportieren)),
    el('h2',{textContent:'Sperre'}),el('p',{className:'leise',textContent:'Nach so vielen Minuten ohne Berührung fragt TaleVault wieder nach der PIN.'}),
    auswahl('Sperre nach',[[2,'2'],[5,'5'],[10,'10'],[30,'30'],[0,'Nie']],e.sperre_min,setze(w=>({sperre_min:w}))),pinForm(),
    el('p',{className:'klein',textContent:'Die PIN schützt vor versehentlichem Hineinschauen. Wer Home Assistant verwaltet oder vollen Zugriff auf ein Gerät oder eine Sicherung hat, kann die Geschichten beider Profile lesen.'}),
    el('h2',{textContent:'Anführungszeichen beim Import'}),auswahl('Anführungszeichen',[['»','»So«'],['„','„So“']],e.anfuehrung,setze(w=>({anfuehrung:w}))),
    el('h2',{textContent:'Angemeldete Geräte'}),el('ul',{className:'liste'},...e.geraete.map(g=>el('li',{className:'zeile'},el('div',{},el('b',{textContent:g.bezeichnung+(g.dieses?' (dieses hier)':'')}),el('p',{textContent:`Zuletzt am ${datum(g.zuletzt_gesehen)}, angemeldet seit ${datum(g.angelegt)}`})),
      knopf('Abmelden','neben',b=>tun(b.target,async()=>{await ruf('POST',`/geraete/${g.id}/abmelden`,{});if(g.dieses)return sperren();await neu();meldung('Gerät abgemeldet.')}))))),
    el('h2',{textContent:'Papierkorb'}),korb.length?el('ul',{className:'liste'},...korb.map(g=>{
      const weg=knopf('Endgültig löschen','link warn',()=>{weg.replaceWith(el('div',{className:'kasten'},el('p',{textContent:`»${g.titel}« mit allen Fassungen und dem Originaltext löschen? Das lässt sich nicht rückgängig machen. In älteren Sicherungen von Home Assistant bleibt die Geschichte enthalten.`}),
        el('div',{className:'reihe'},knopf('Behalten','neben',neu),knopf('Löschen','haupt',b=>tun(b.target,async()=>{await ruf('DELETE',`/papierkorb/${g.id}`);await neu();meldung('Gelöscht.')})))))});
      return el('li',{},el('div',{className:'zeile'},el('div',{},el('b',{textContent:g.titel}),el('p',{textContent:`${mehrzahl(g.kapitel,'Kapitel','Kapitel')}, weggelegt am ${datum(g.papierkorb)}`})),knopf('Zurückholen','neben',b=>tun(b.target,async()=>{await ruf('POST',`/papierkorb/${g.id}/zurueckholen`,{});await neu();meldung('Steht wieder im Regal.')}))),weg)})):el('p',{className:'leise',textContent:'Der Papierkorb ist leer. Geleert wird er nur von dir, nie automatisch.'}))}});
