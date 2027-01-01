/* Das Leseband: eine Kette aus Punkten mit Schwerkraft, gezeichnet als Satinband (Entwurf: referenz/ui/band.js).
   Ein Band = eine Person. Gemeinsame Geschichten haben zwei verdrehte Bänder. Darunter steht, was Ziehen und Tippen auslösen. */
import{$,Z,ruhig,nachWechsel}from'./basis.js';
const N=18,mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t),css=c=>`rgb(${c.map(v=>Math.round(Math.min(1,Math.max(0,v))*255)).join()})`;
class Band{
  constructor(canvas,ruhig){this.c=canvas;this.x=canvas.getContext('2d');this.ruhig=ruhig;this.p=[];this.farben=[[.83,.16,.28]];this.an=false;this.halt=null;this.laenge=100;this.breite=15;this.anker={x:0,y:0};this.extra=null;this.bildEnde=null}
  masse(w,h,d){this.w=w;this.h=h;this.d=Math.min(d,2.5);this.c.width=w*this.d;this.c.height=h*this.d;this.los()}
  haengen(x,y,laenge,sofort){this.ziel={x,y};if(sofort||!this.p.length)this.anker={x,y};this.laenge=laenge;
    if(!this.p.length||sofort){this.p=Array.from({length:N+1},(_,i)=>({x:x+Math.sin(i*.5)*2,y:y+laenge*i/N,ax:x,ay:y+laenge*i/N}));for(const q of this.p){q.ax=q.x;q.ay=q.y}}
    this.an=true;this.los()}
  weg(){this.an=false;this.los()}
  los(){this.wach=performance.now()+3500;if(!this.raf)this.raf=requestAnimationFrame(t=>this.bild(t))}
  get ende(){return this.p[N]||this.anker}
  get zug(){if(!this.halt)return 0;return Math.max(0,this.halt.y-this.anker.y-this.laenge*.82)}
  rechnen(schritte){
    const seg=this.laenge/N,p=this.p;
    for(let s=0;s<schritte;s++){this.anker.x+=(this.ziel.x-this.anker.x)*.07;this.anker.y+=(this.ziel.y-this.anker.y)*.07;
      for(let i=1;i<=N;i++){const q=p[i],vx=(q.x-q.ax)*.985,vy=(q.y-q.ay)*.985;q.ax=q.x;q.ay=q.y;q.x+=vx;q.y+=vy+.075}
      p[0].x=this.anker.x;p[0].y=this.anker.y;
      if(this.halt){p[N].x+=(this.halt.x-p[N].x)*.5;p[N].y+=(this.halt.y-p[N].y)*.5}
      const dehn=this.halt?Math.min(2.4,Math.max(1,Math.hypot(this.halt.x-this.anker.x,this.halt.y-this.anker.y)/this.laenge)):1;
      for(let k=0;k<14;k++)for(let i=0;i<N;i++){const a=p[i],b=p[i+1],dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||.001,u=(d-seg*dehn)/d*.5;
        if(i){a.x+=dx*u;a.y+=dy*u}else{b.x-=dx*u;b.y-=dy*u}if(!(this.halt&&i===N-1)){b.x-=dx*u;b.y-=dy*u}}
    }
  }
  bild(t){
    this.raf=0;const dt=Math.min(50,t-(this.vor||t-16));this.vor=t;const{x,d}=this;x.setTransform(d,0,0,d,0,0);x.clearRect(0,0,this.w,this.h);
    let mehr=false;
    if(this.extra){mehr=this.extra(x,dt/16.7)||mehr}
    if(this.an){this.rest=(this.rest||0)+dt/5.55;const n=Math.min(9,Math.floor(this.rest));this.rest-=n;this.rechnen(this.ruhig?60:n);this.zeichnen(t);let e=0;for(const q of this.p)e+=Math.abs(q.x-q.ax)+Math.abs(q.y-q.ay);if(e>.25||this.halt||Math.hypot(this.ziel.x-this.anker.x,this.ziel.y-this.anker.y)>.5)mehr=true}
    this.bildEnde?.();
    if(mehr||t<this.wach)this.raf=requestAnimationFrame(q=>this.bild(q));
  }
  zeichnen(t){
    const p=this.p,S=64,q=[],zwei=this.farben.length>1;
    for(let i=0;i<=S;i++){const u=i/S*N,k=Math.min(N-1,Math.floor(u)),f=u-k,a=p[Math.max(0,k-1)],b=p[k],c=p[k+1],e=p[Math.min(N,k+2)];
      const cr=(a,b,c,e)=>.5*((2*b)+(-a+c)*f+(2*a-5*b+4*c-e)*f*f+(-a+3*b-3*c+e)*f*f*f);q.push([cr(a.x,b.x,c.x,e.x),cr(a.y,b.y,c.y,e.y)])}
    const schwung=(p[N].x-this.anker.x)*.02+(this.ruhig?0:Math.sin(t/1700)*.12);
    const lage=(farbe,versatz,vorn)=>{for(let i=0;i<S;i++){
      const[a,b]=q[i],[c,e]=q[i+1],l=Math.hypot(c-a,e-b)||1,nx=-(e-b)/l,ny=(c-a)/l,u=i/S,w=u*(zwei?9.5:3.4)+schwung*(1+u*3)+versatz;
      const tief=Math.cos(w);if(zwei&&vorn!==(Math.sin(w)>0))continue;
      const br=this.breite*(zwei?.6:1)*(.42+.58*Math.abs(tief))/2,off=zwei?Math.cos(w)*this.breite*.33:0;
      const glanz=Math.pow(Math.abs(Math.cos(w+.7)),10),grund=tief>0||zwei?farbe:mix(farbe,[.1,0,.05],.38);
      let f=mix(grund,[.12,.02,.08],(1-Math.abs(tief))*.45);f=mix(f,[1,.93,.93],glanz*.42);
      x.fillStyle=css(f);x.beginPath();const o=.7;x.moveTo(a+nx*(br+off),b+ny*(br+off));x.lineTo(c+nx*(br+off)+(c-a)/l*o,e+ny*(br+off)+(e-b)/l*o);x.lineTo(c-nx*(br-off)+(c-a)/l*o,e-ny*(br-off)+(e-b)/l*o);x.lineTo(a-nx*(br-off),b-ny*(br-off));x.fill()}};
    const x=this.x;x.save();x.shadowColor='rgba(12,3,10,.5)';x.shadowBlur=7*this.d/2;x.shadowOffsetY=3*this.d;x.shadowOffsetX=2*this.d;
    x.beginPath();q.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b));x.lineWidth=this.breite*.7;x.strokeStyle=css(this.farben[0]);x.stroke();x.restore();
    if(zwei){lage(this.farben[0],0,false);lage(this.farben[1],Math.PI,false);lage(this.farben[0],0,true);lage(this.farben[1],Math.PI,true)}else lage(this.farben[0],0,true);
    // Schwalbenschwanz am Ende
    const[a,b]=q[S],[c,e]=q[S-3],l=Math.hypot(a-c,b-e)||1,ux=(a-c)/l,uy=(b-e)/l,h=this.breite*.5,nx=-uy,ny=ux,L=this.breite*.95;
    this.farben.forEach((f,i)=>{const s=zwei?(i?-1:1)*h*.55:0,w=zwei?h*.5:h;x.fillStyle=css(f);x.beginPath();x.moveTo(a+nx*(s+w)-ux,b+ny*(s+w)-uy);x.lineTo(a+nx*(s+w)+ux*L,b+ny*(s+w)+uy*L);x.lineTo(a+nx*s+ux*L*.45,b+ny*s+uy*L*.45);x.lineTo(a+nx*(s-w)+ux*L,b+ny*(s-w)+uy*L);x.lineTo(a+nx*(s-w)-ux,b+ny*(s-w)-uy);x.fill()});
  }
}

export const band=new Band($('band'),ruhig);
const masse=()=>band.masse(innerWidth,innerHeight,devicePixelRatio||1);masse();addEventListener('resize',masse);
const zugknopf=$('zug');band.bildEnde=()=>{const q=band.ende;zugknopf.style.transform=`translate(${q.x}px,${q.y}px)`};
/* Jede Ansicht, in der das Band hängt, meldet: wo es hängt, was beim Ziehen passiert (g: Strecke in Pixeln) und was beim Loslassen. */
const ORT={};export const bandOrt=(sicht,o)=>ORT[sicht]=o;
export function haengen(sofort){const o=ORT[Z.sicht],w=o?.wo();if(!w){band.weg();zugknopf.hidden=true;return}
  band.farben=w.farben;band.haengen(w.x,w.y,w.laenge,sofort);zugknopf.hidden=false;zugknopf.setAttribute('aria-label',w.name)}
nachWechsel.push(()=>haengen());
export const bandWeg=()=>{band.halt=null;band.weg();zugknopf.hidden=true};
const REIF=62,warte=ms=>new Promise(r=>setTimeout(r,ruhig?0:ms));let p=null,satt=false;
zugknopf.addEventListener('pointerdown',e=>{if(e.button)return;e.preventDefault();p={x:e.clientX,y:e.clientY,d:0,ox:band.ende.x-e.clientX,oy:band.ende.y-e.clientY};satt=false;zugknopf.setPointerCapture(e.pointerId);ORT[Z.sicht]?.fasst?.()});
zugknopf.addEventListener('pointermove',e=>{if(!p)return;p.d=Math.max(p.d,Math.hypot(e.clientX-p.x,e.clientY-p.y));band.halt={x:e.clientX+p.ox,y:Math.min(e.clientY+p.oy,band.anker.y+band.laenge+130)};band.los();
  const g=band.zug;if(g>REIF!==satt){satt=g>REIF;if(satt)navigator.vibrate?.(14)}ORT[Z.sicht]?.zieht?.(g,satt)});
/* Ein Tipp zieht das Band von selbst. So geht es auch ohne Geste und mit der Tastatur. */
async function allein(){const o=ORT[Z.sicht];if(!o||document.body.classList.contains('belegt'))return;document.body.classList.add('belegt');
  try{o.fasst?.();const{x,y}=band.ende;if(!ruhig)for(let i=1;i<=14;i++){band.halt={x,y:y+i*6};band.los();o.zieht?.(i*5.2,false);await warte(16)}band.halt=null;band.los()}finally{document.body.classList.remove('belegt')}o.los(true)}
const los=e=>{if(!p)return;const kurz=p.d<7;p=null;band.halt=null;band.los();if(e.type==='pointercancel')return ORT[Z.sicht]?.los(false);if(kurz)allein();else ORT[Z.sicht]?.los(satt)};
zugknopf.addEventListener('pointerup',los);zugknopf.addEventListener('pointercancel',los);
zugknopf.addEventListener('click',e=>{if(e.detail===0)allein()});
