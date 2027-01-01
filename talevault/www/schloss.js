/* Die PIN ohne Netz: ein Prüfwert auf dem Handy. Er hält neugierige Blicke ab, aber niemanden, der die Browserdaten ausliest (KONZEPT 3.3). */
import{DAUER,lies,setze}from'./lager.js';
const RUNDEN=310000,FREI=5,hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
async function rechnen(pin,salz,runden){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:salz,iterations:runden},k,256))}
export async function neuePinMerken(pin){
  if(!DAUER||!globalThis.crypto?.subtle)return;const salz=crypto.getRandomValues(new Uint8Array(16));
  await setze('pin',{salz,runden:RUNDEN,wert:await rechnen(pin,salz,RUNDEN)});await setze('versuche',{n:0,bis:0})}
export const hatPin=async()=>!DAUER||!globalThis.crypto?.subtle||!!await lies('pin');
/* null: kein Prüfwert da. Sonst {gut} oder {sekunden,uebrig}. Gezählt wird vor dem Rechnen, wie auf dem Server. */
export async function pinPruefen(pin){
  const p=await lies('pin');if(!p)return null;const v=await lies('versuche')||{n:0,bis:0},jetzt=Date.now();
  if(v.bis>jetzt)return{gut:false,sekunden:Math.ceil((v.bis-jetzt)/1000),uebrig:0,warten:true};
  const n=v.n+1,bis=n>=FREI?jetzt+Math.min(3600,30*2**Math.min(n-FREI,10))*1000:0;await setze('versuche',{n,bis});
  if(await rechnen(pin,p.salz,p.runden)!==p.wert)return{gut:false,sekunden:bis?Math.ceil((bis-jetzt)/1000):0,uebrig:Math.max(0,FREI-n)};
  await setze('versuche',{n:0,bis:0});return{gut:true}}
