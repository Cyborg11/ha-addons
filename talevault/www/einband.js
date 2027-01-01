/* Marmorpapier, Farben und Einband. Alles entsteht aus dem Titel, dieselbe Geschichte sieht immer gleich aus. */
import{$,el,Z,klamm,ruhig}from'./basis.js';
const TV=window.TV;
const PAPIERE=[['#2a2f5c','#d98a9c','#f3e6da','#6b2f58','#e8795a'],['#12403d','#e0a13a','#f4e7cf','#b5432e','#0f2628'],['#b3283a','#f3b8ad','#fdf0dc','#3f7d55','#5a1626'],['#24544f','#f0c9a0','#c8453a','#8fc6b8','#f8efdf'],['#1f3f5b','#7fd0b6','#f1f4e6','#4a2f6b','#e9b45c'],['#5b6f8f','#e9e3ea','#27304f','#c98aa6','#9fb7c9'],['#e2b04a','#7a2436','#fbeed3','#2f4b7c','#c9603a'],['#7c3a22','#f0a86b','#fbe9d6','#2c5a5e','#d9583b'],['#4b2e63','#f2b8c6','#fff0e4','#d6455d','#8c78b8'],['#1e4a44','#b9d6a8','#f5efd9','#0f2a33','#d98e4a']];
export const BAND=['#d4294a','#46c2b0'];
/* Dieselben Farben als Zahlen für das gezeichnete Band. */
export const bandrgb=g=>(g.sichtbarkeit==='privat'?[farbeVon(g.besitzer)]:bandfarben(g)).map(TV.rgb);
const saat=t=>{let h=2166136261;for(const c of t)h=Math.imul(h^c.codePointAt(0),16777619);return(h>>>0)%9973};
export const papierfarben=g=>PAPIERE[saat(g.titel)%PAPIERE.length],hoehe=g=>.86+saat(g.titel)%15/100;
export const hell=h=>{const[r,g,b]=TV.rgb(h);return r*.3+g*.59+b*.11>.55};
const farbeVon=id=>BAND[Z.profile.find(p=>p.id===id)?.farbe||0];
/* Gemeinsame Geschichten tragen beide Bandfarben, private die ihres Besitzers. */
export const bandfarben=g=>g.sichtbarkeit==='privat'?[farbeVon(g.besitzer),`color-mix(in srgb,${farbeVon(g.besitzer)},#fff 25%)`]:[farbeVon(g.besitzer),BAND.find(f=>f!==farbeVon(g.besitzer))];

/* Der Hintergrund steht in Phase 1a still, deshalb immer ruhig. */
let tinte=null;try{tinte=new TV.Tinte($('tinte'),true)}catch(e){console.warn('Kein WebGL2, ruhige Fläche statt Marmorpapier');$('tinte').remove()}
const BLICK={sperre:[1,1.3,1.4,.3],regal:[.9,.3,.47,.6]};let hinter={titel:'TaleVault'};
export function hintergrund(sicht,g){if(g)hinter=g;if(!tinte)return;$('tinte').style.visibility=BLICK[sicht]?'':'hidden';if(!BLICK[sicht])return;
  tinte.masse(innerWidth,innerHeight,devicePixelRatio||1);tinte.setzen(TV.muster(saat(hinter.titel),papierfarben(hinter),innerWidth/innerHeight,.8));tinte.sehen(BLICK[sicht])}
export const hintergrundRegal=(a,b)=>{BLICK.regal=[.9,a,b,.5]};

const fertig=new Map();
function papier(g){if(!tinte)return'';if(!fertig.has(g.titel)){if(fertig.size>60)fertig.clear();try{fertig.set(g.titel,TV.einband(TV.muster(saat(g.titel),papierfarben(g))))}catch{return''}}return fertig.get(g.titel)}
export function einband(g){
  const f=papierfarben(g),p=papier(g),e=el('div',{className:'ein blank'},el('h2',{textContent:g.titel,lang:'de'})),l=Math.max(...g.titel.split(/\s+/).map(w=>w.length));
  if(p)e.style.setProperty('--papierbild',`url(${p})`);else e.style.background=f[0];
  e.style.setProperty('--b0',f[0]);const h=e.firstChild.style;h.fontSize=`calc(var(--bb)*${klamm(Math.min(1.02/l,.098,.62/Math.sqrt(g.titel.length)),.045,.098)})`;h.overflowWrap='anywhere';return e}
export const einbandbild=papier;export{ruhig};
