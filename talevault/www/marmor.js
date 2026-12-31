/* Marmoriertes Papier, als Rechnung im Shader.
   Jeder Farbtropfen schiebt die vorhandene Tinte zur Seite, Kämme ziehen Muster hinein.
   Der Shader geht die Schritte rückwärts durch und findet so für jeden Bildpunkt die Farbe.
   Neue Tropfen verdrängen dadurch die alte Tinte wirklich, statt sie nur zu überblenden. */
window.TV=window.TV||{};
(()=>{
const MAX=92;
const VS=`#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
const FS=`#version 300 es
precision highp float;
uniform vec2 gr;uniform int n;uniform vec4 A[${MAX}],B[${MAX}];uniform vec3 basis,grund;
uniform vec4 blick;            // Helligkeit, Maske von, Maske bis, Rand abdunkeln
uniform sampler2D tx,bild;
uniform float txAn,bildAn,fertig;uniform int proben;
out vec4 o;
float zufall(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec3 punkt(vec2 p0){
  float asp=gr.x/gr.y;vec2 p=p0,ps=p0,pw=p0;float rand=1.;vec3 c=basis;
  for(int i=n-1;i>=0;i--){vec4 a=A[i],b=B[i];
    if(a.x<.5){                                   // Tropfen
      if(a.w<=0.)continue;
      vec2 v=p-a.yz;float d=length(v);
      if(d<a.w){rand=min(rand,a.w-d);c=b.rgb;break;}
      rand=min(rand,d-a.w);p=a.yz+v*sqrt(max(0.,1.-a.w*a.w/(d*d)));
    }else if(a.x<2.5){                            // Welle (1) oder Kamm (2)
      vec2 m=vec2(cos(a.y),sin(a.y)),q=vec2(-m.y,m.x);
      float s=dot(p,q)/a.z+b.x,sw=dot(pw,q)/a.z+b.x;
      float f=a.x<1.5?sin(6.28318*s):exp(-b.y*(1.-abs(fract(s)-.5)*2.))*1.6-.5;
      float fw=a.x<1.5?sin(6.28318*sw):exp(-b.y*(1.-abs(fract(sw)-.5)*2.))*1.6-.5;
      p-=m*a.w*f;pw-=m*a.w*fw;
    }else{                                        // Finger
      vec2 v=p-a.yz;vec2 w=b.xy*exp(-dot(v,v)/(a.w*a.w));p-=w;ps-=w;pw-=w;
    }}
  c*=1.-.34*(1.-smoothstep(0.,.0034,rand));
  if(txAn>.0){float t=texture(tx,ps/vec2(asp,1.)).a;c=mix(c,vec3(.984,.965,.937),t*txAn);}
  if(bildAn>.5){vec2 uv=(p0+(pw-p0)*(1.-fertig)*1.5)/vec2(asp,1.);vec3 g=texture(bild,clamp(uv,.002,.998)).rgb;
    float hell=dot(c,vec3(.3,.55,.15));c=mix(c,g,smoothstep(0.,.45,fertig*1.5-hell*.95));}
  return c;
}
void main(){
  vec2 f=vec2(gl_FragCoord.x,gr.y-gl_FragCoord.y);vec3 c=vec3(0.);
  if(proben<2)c=punkt(f/gr.y);
  else{c=punkt((f+vec2(-.25,-.1))/gr.y)+punkt((f+vec2(.1,-.25))/gr.y)+punkt((f+vec2(.25,.1))/gr.y)+punkt((f+vec2(-.1,.25))/gr.y);c*=.25;}
  c+=(zufall(gl_FragCoord.xy)-.5)*.022;
  float y=f.y/gr.y;vec2 u=f/gr-.5;
  c=mix(grund,c*blick.x,1.-smoothstep(blick.y,blick.z,y));
  c=mix(c,grund,blick.w*smoothstep(.12,.62,dot(u,u)*2.));
  o=vec4(c,1.);
}`;
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
const wuerfel=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};

/* Muster einer Geschichte: immer dasselbe für dieselbe Geschichte */
function muster(saat,farben,asp=.6,mass=1){
  const r=wuerfel(saat*7919+13),f=farben.map(rgb),ops=[],N=22;
  for(let i=0;i<N;i++){const k=1-i/N;ops.push({t:0,x:r()*(asp+.3)-.15,y:r()*1.3-.15,r:(.025+r()*.06+k*k*.12)*mass,c:f[1+Math.floor(r()*(f.length-1))]})}
  const art=saat%4;
  if(art===0)ops.push({t:1,w:.2+r(),s:.42,a:.05,ph:r()});
  if(art>0)ops.push({t:1,w:Math.PI/2+(r()-.5)*.2,s:.2+r()*.1,a:.1,ph:r()});
  if(art===2)ops.push({t:2,w:(r()-.5)*.1,s:.052,a:.055,ph:r(),k:3.2});
  if(art===3)ops.push({t:1,w:.1,s:.36,a:.07,ph:r()},{t:2,w:Math.PI/2,s:.09,a:.05,ph:r(),k:2.4});
  if(art===1)ops.push({t:1,w:.05,s:.5,a:.05,ph:r()});
  return{basis:f[0],ops};
}

class Marmor{
  constructor(canvas,grund='#2b1828'){
    const g=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});if(!g)throw Error('kein WebGL2');
    this.c=canvas;this.g=g;const p=g.createProgram();
    for(const[t,s]of[[g.VERTEX_SHADER,VS],[g.FRAGMENT_SHADER,FS]]){const h=g.createShader(t);g.shaderSource(h,s);g.compileShader(h);if(!g.getShaderParameter(h,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(h));g.attachShader(p,h)}
    g.linkProgram(p);g.useProgram(p);
    g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),g.STATIC_DRAW);
    const a=g.getAttribLocation(p,'a');g.enableVertexAttribArray(a);g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);
    this.u=new Proxy({},{get:(o,k)=>o[k]??=g.getUniformLocation(p,k)});
    g.uniform3fv(this.u.grund,rgb(grund));g.uniform1i(this.u.tx,0);g.uniform1i(this.u.bild,1);
    this.A=new Float32Array(MAX*4);this.B=new Float32Array(MAX*4);this.tex=[null,null];
  }
  textur(platz,quelle){const g=this.g;g.activeTexture(g.TEXTURE0+platz);this.tex[platz]??=g.createTexture();g.bindTexture(g.TEXTURE_2D,this.tex[platz]);
    g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,quelle);for(const[k,v]of[[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,k,v)}
  groesse(w,h){if(this.c.width!==w||this.c.height!==h){this.c.width=w;this.c.height=h}}
  malen(basis,ops,{blick=[1,2,3,0],schrift=0,bild=false,fertig=0,proben=1}={}){
    const{g,u,A,B}=this,l=ops.slice(-MAX);
    l.forEach((q,i)=>{const k=i*4;
      if(q.t===0){A.set([0,q.x,q.y,q.r],k);B.set([...q.c,0],k)}
      else if(q.t===3){A.set([3,q.x,q.y,q.r],k);B.set([q.dx,q.dy,0,0],k)}
      else{A.set([q.t,q.w,q.s,q.a],k);B.set([q.ph,q.k||0,0,0],k)}});
    g.viewport(0,0,this.c.width,this.c.height);g.uniform2f(u.gr,this.c.width,this.c.height);g.uniform1i(u.n,l.length);
    g.uniform4fv(u['A[0]'],A);g.uniform4fv(u['B[0]'],B);g.uniform3fv(u.basis,basis);g.uniform4fv(u.blick,blick);
    g.uniform1f(u.txAn,schrift);g.uniform1f(u.bildAn,bild?1:0);g.uniform1f(u.fertig,fertig);g.uniform1i(u.proben,proben);
    g.drawArrays(g.TRIANGLES,0,3);
  }
}

const weich=t=>t<=0?0:t>=1?1:1-Math.pow(1-t,3);
/* Die lebende Tinte im Hintergrund: Wechsel zwischen Geschichten, Finger, Ruhe */
class Tinte{
  constructor(canvas,ruhig){this.m=new Marmor(canvas);this.ruhig=ruhig;this.strich=[];this.alt=[];this.neu=null;this.blick=[1,2,3,0];this.ziel=[...this.blick];this.schrift=0;this.zs=0;this.wach=0;this.an=true;this.basis=[.17,.09,.16];this.akt=[]}
  masse(w,h,dpr){this.w=w;this.h=h;const d=Math.min(dpr,2,Math.sqrt(2.4e6/(w*h)));this.m.groesse(Math.round(w*d),Math.round(h*d));this.los()}
  setzen(m){this.basis=m.basis;this.akt=m.ops;this.neu=null;this.los()}
  wechseln(m,x,y){if(this.ruhig||!this.akt.length)return this.setzen(m);
    if(this.neu){this.basis=this.neu.basis;this.akt=this.neu.ops}
    this.neu=m;this.t0=performance.now();this.cx=x/this.h;this.cy=y/this.h;this.los()}
  sehen(blick,schrift=0){this.ziel=blick;this.zs=schrift;if(this.ruhig){this.blick=[...blick];this.schrift=schrift}this.los()}
  finger(x,y,dx,dy){if(this.ruhig)return;const h=this.h,l=Math.hypot(dx,dy),k=Math.min(1,46/l);
    this.strich.push({t:3,x:x/h,y:y/h,r:.075,dx:dx*k/h*1.15,dy:dy*k/h*1.15});if(this.strich.length>18)this.strich.shift();this.los()}
  los(){this.wach=performance.now()+(this.ruhig?0:5000);if(!this.raf&&this.an)this.raf=requestAnimationFrame(t=>this.bild(t))}
  halt(){this.an=false;cancelAnimationFrame(this.raf);this.raf=0}
  weiter(){this.an=true;this.los()}
  bild(jetzt){
    this.raf=0;const s=jetzt/1000,dt=Math.min(.08,(jetzt-(this.vor||jetzt-16))/1000),nach=k=>1-Math.exp(-dt*k);this.vor=jetzt;let mehr=false;
    for(let i=0;i<4;i++){const d=this.ziel[i]-this.blick[i];if(Math.abs(d)>.002){this.blick[i]+=d*nach(5.5);mehr=true}else this.blick[i]=this.ziel[i]}
    const ds=this.zs-this.schrift;if(Math.abs(ds)>.004){this.schrift+=ds*nach(9);mehr=true}else this.schrift=this.zs;
    for(const q of this.strich){q.dx*=Math.exp(-dt*1.1);q.dy*=Math.exp(-dt*1.1)}
    this.strich=this.strich.filter(q=>Math.hypot(q.dx,q.dy)>.0012);if(this.strich.length)mehr=true;
    const lebt=ops=>this.ruhig?ops:ops.map(q=>q.t===1?{...q,ph:q.ph+Math.sin(s*.16+q.s*9)*.05}:q);
    let ops=lebt(this.akt),basis=this.basis;
    if(this.neu){const t=(jetzt-this.t0)/1000,R=Math.hypot(this.w/this.h,1)*1.35;
      const nb=lebt(this.neu.ops).map((q,i)=>q.t===0?{...q,r:q.r*weich((t-.18-i*.02)/.75)}:{...q,a:q.a*weich((t-.75)/1.2)});
      ops=[...ops,{t:0,x:this.cx,y:this.cy,r:R*weich(t/1.05),c:this.neu.basis},...nb];
      if(t>2.1){this.basis=basis=this.neu.basis;this.akt=this.neu.ops;ops=lebt(this.akt);this.neu=null}mehr=true}
    this.m.malen(basis,[...ops,...this.strich],{blick:this.blick,schrift:this.schrift});
    if((mehr||jetzt<this.wach)&&this.an)this.raf=requestAnimationFrame(t=>this.bild(t));
  }
}

/* Werkstatt für stehende Bilder: Einbände und Bilder, die sich aus der Tinte lösen */
let W=null;const werk=()=>W??=new Marmor(document.createElement('canvas'));
function einband(m,w=300,h=450){const k=werk();k.groesse(w,h);k.malen(m.basis,m.ops,{proben:4});const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(k.c,0,0);return c.toDataURL('image/jpeg',.86)}
function entwickeln(ziel,img,m,{dauer=2600,warte=0,ruhig=false,rueck=false}={}){
  const k=werk(),x=ziel.getContext('2d'),w=ziel.width,h=ziel.height,t0=performance.now()+warte;
  const bild=f=>{k.groesse(w,h);k.textur(1,img);k.malen(m.basis,m.ops,{bild:true,fertig:f,proben:1});x.drawImage(k.c,0,0)};
  if(ruhig){bild(rueck?0:1);return Promise.resolve()}
  bild(rueck?1:0);
  return new Promise(ok=>{const tick=j=>{if(!ziel.isConnected)return ok();const t=Math.min(1,Math.max(0,(j-t0)/dauer)),e=t*t*(3-2*t);bild(rueck?1-e:e);t<1?requestAnimationFrame(tick):ok()};requestAnimationFrame(tick)});
}
Object.assign(TV,{Marmor,Tinte,muster,einband,entwickeln,rgb});
})();
