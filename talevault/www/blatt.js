/* Das umblätternde Blatt: rollt sich um einen Zylinder, gezeichnet mit WebGL aus einem Abbild der Seite.
   Im Breitformat liegt links immer die gerade Seite. Fehlt WebGL, meldet beginnen() false und der Reader wechselt ohne Animation. */
import{klamm}from'./basis.js';
const PI=Math.PI;
const VS=`attribute vec2 a;uniform vec2 S,O,V,N;uniform float C,R,leaf,X;varying vec2 uv,P;varying float D;const float PI=3.14159265;
void main(){vec2 p=a*S;uv=a;D=-1.;float z=0.;
if(leaf>.5){float l=dot(p,N),d=l-C;D=d;if(d>0.){float m;if(R>.5&&d<PI*R){m=C+R*sin(d/R);z=R*(1.-cos(d/R));}else{m=C-(d-PI*R);z=2.*R;}p+=N*(m-l);z+=.5;}}else p.x+=X;
P=p;vec2 w=O+p;vec2 c=V*.5;w=c+(w-c)*(1.+z*.00022);gl_Position=vec4(w.x/V.x*2.-1.,1.-w.y/V.y*2.,-z/3000.,1.);}`;
const FS=`precision highp float;uniform sampler2D T,U;uniform vec2 S,N;uniform float C,R,M,leaf,back,ghost,glow;uniform vec3 paper;varying vec2 uv,P;varying float D;const float PI=3.14159265;
float flap(vec2 p){float l=dot(p,N),e=C+PI*R-l;vec2 q=p+N*(C+e-l);float o=max(max(q.x-S.x,q.y-S.y),-q.y);return .34*exp(-max(o,0.)/(R*.5+4.))*min(1.,R/M*1.4);}
void main(){vec3 c;float k=min(1.,R/M*1.3);
if(leaf>.5){float a=R>.5?clamp(D/R,0.,PI):(D>0.?PI:0.);
if(a<PI*.5){c=texture2D(T,uv).rgb*(1.-.34*pow(sin(a),1.5));if(D<=0.)c*=1.-flap(P);}
else{float t=PI-a;vec3 b=back>.5?texture2D(U,vec2(1.-uv.x,uv.y)).rgb:mix(paper,texture2D(T,uv).rgb,ghost);
c=b*(1.-(.04+.31*pow(sin(t),2.2))*k)+glow*k*(.35*step(t,.001)+.35+.9*exp(-pow((t-.75)*2.2,2.)))*(1.-step(t,-1.));}}
else{c=texture2D(T,uv).rgb;if(P.x>=0.){float s=dot(P,N)-(C+R);c*=1.-.45*exp(-max(s,0.)/(R*.6+3.))*k;}else c*=1.-flap(P);}
gl_FragColor=vec4(c,1.);}`;

export class Blatt{
  /* L: Lage der Seiten (pw,ph,ox,oy,W,H,breit,cur,max,n,papier). zeichne(k) liefert das Abbild, zeige(an) blendet die echte Seite aus oder ein, fertig(ziel|null) schließt ab. */
  constructor(c,L,{zeichne,zeige,fertig}){Object.assign(this,{c,L,zeichne,zeige,fertig});this.tex=new Map();this.F=null;this.G=null;this.raf=0;this.vorher=0;
    try{this.G=this.init()}catch(e){console.warn('Umblättern ohne WebGL',e.message)}
    c.addEventListener('webglcontextlost',e=>{e.preventDefault();this.G=null;this.tex.clear();if(this.F)this.ende(this.F.ja??this.F.q>.5)});
    c.addEventListener('webglcontextrestored',()=>{try{this.G=this.init()}catch{this.G=null}})}
  init(){
    const g=this.c.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:true});if(!g)return null;
    const p=g.createProgram();for(const[t,s]of[[g.VERTEX_SHADER,VS],[g.FRAGMENT_SHADER,FS]]){const h=g.createShader(t);g.shaderSource(h,s);g.compileShader(h);if(!g.getShaderParameter(h,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(h));g.attachShader(p,h)}
    g.linkProgram(p);g.useProgram(p);
    const nx=70,ny=50,v=[],ix=[];for(let j=0;j<=ny;j++)for(let i=0;i<=nx;i++)v.push(i/nx,j/ny);
    for(let i=0;i<nx;i++)for(let j=0;j<ny;j++){const q=j*(nx+1)+i;ix.push(q,q+1,q+nx+1,q+1,q+nx+2,q+nx+1)}
    g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ARRAY_BUFFER,new Float32Array(v),g.STATIC_DRAW);
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ELEMENT_ARRAY_BUFFER,new Uint16Array(ix),g.STATIC_DRAW);
    const a=g.getAttribLocation(p,'a');g.enableVertexAttribArray(a);g.vertexAttribPointer(a,2,g.FLOAT,false,0,0);g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);
    const u={};for(const s of'S O V N C R M leaf X T U back ghost glow paper'.split(' '))u[s]=g.getUniformLocation(p,s);g.uniform1i(u.T,0);g.uniform1i(u.U,1);
    return{g,u,cnt:ix.length}}
  /* Nach jeder Änderung an Text, Farbe oder Größe. Die Texturen zeigen Geschichtentext, deshalb werden sie wirklich freigegeben. */
  leeren(){clearTimeout(this.vorher);if(this.G)for(const t of this.tex.values())this.G.g.deleteTexture(t);this.tex.clear()}
  seite(k){
    let t=this.tex.get(k);if(t)return t;const{g}=this.G;
    for(const[q,o]of this.tex)if(this.tex.size>7&&Math.abs(q-this.L.cur)>4){g.deleteTexture(o);this.tex.delete(q)}
    t=g.createTexture();g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,t);g.texImage2D(g.TEXTURE_2D,0,g.RGB,g.RGB,g.UNSIGNED_BYTE,this.zeichne(k));
    for(const[a,b]of[[g.TEXTURE_MIN_FILTER,g.LINEAR],[g.TEXTURE_MAG_FILTER,g.LINEAR],[g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE],[g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE]])g.texParameteri(g.TEXTURE_2D,a,b);
    this.tex.set(k,t);return t}
  /* Zeichnet die Nachbarseiten in den Lesepausen vor, damit das Blatt dem Finger sofort folgt. */
  vorwaermen(){clearTimeout(this.vorher);if(!this.G)return;const{cur,max,breit}=this.L;
    const l=(breit?[1,2,3,0,-1,-2]:[0,1,-1]).map(d=>cur+d).filter(k=>k>=0&&k<=max+(breit?1:0));
    const weiter=()=>{if(this.F||!this.G)return;const k=l.shift();if(k===undefined)return;try{this.seite(k)}catch{this.G=null;return}this.vorher=setTimeout(weiter,12)};this.vorher=setTimeout(weiter,80)}
  beginnen(d,phi){
    const{L}=this,zu=L.cur+d*(L.breit?2:1);if(zu<0||zu>L.max||!this.G)return false;
    const f=d>0?L.cur:zu;this.F={d,zu,phi,q:d>0?0:1,...(L.breit?{blatt:f+1,hinten:f+2,rechts:f+3,links:f}:{blatt:f,hinten:null,rechts:f+1,links:null})};
    try{for(const k of[this.F.blatt,this.F.hinten,this.F.rechts,this.F.links])if(k!==null)this.seite(k)}catch{this.G=null;this.F=null;return false}
    const r=Math.min(devicePixelRatio||1,Math.sqrt(8e6/(L.W*L.H))),w=Math.round(L.W*r),h=Math.round(L.H*r);if(this.c.width!==w||this.c.height!==h){this.c.width=w;this.c.height=h}
    this.c.style.clipPath=L.breit||L.pw>=L.W?'none':`inset(0 ${L.W-L.ox-L.pw}px 0 ${L.ox}px)`;
    this.bild();this.c.style.visibility='visible';this.zeige(false);return true}
  bild(){
    const{g,u,cnt}=this.G,{L,F}=this,q=klamm(F.q,0,1),phi=F.phi*Math.pow(1-q,.8),nx=Math.cos(phi),ny=Math.sin(phi);
    const M=L.pw*(L.breit?.13:.15),R=M*Math.pow(Math.max(0,Math.sin(PI*q)),.6),C=L.pw*nx*(1-q)+Math.max(0,L.ph*ny);
    g.viewport(0,0,this.c.width,this.c.height);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
    g.uniform2f(u.S,L.pw,L.ph);g.uniform2f(u.O,L.ox,L.oy);g.uniform2f(u.V,L.W,L.H);g.uniform2f(u.N,nx,ny);g.uniform1f(u.C,C);g.uniform1f(u.R,R);g.uniform1f(u.M,M);
    const dunkel=L.papier[0]<.4;g.uniform3f(u.paper,...L.papier);g.uniform1f(u.glow,dunkel?.15:.03);g.uniform1f(u.ghost,dunkel?.1:.07);
    const tx=(e,k)=>{const t=this.seite(k);g.activeTexture(g.TEXTURE0+e);g.bindTexture(g.TEXTURE_2D,t)},los=(blatt,k,X)=>{tx(0,k);g.uniform1f(u.leaf,blatt);g.uniform1f(u.X,X);g.drawElements(g.TRIANGLES,cnt,g.UNSIGNED_SHORT,0)};
    g.uniform1f(u.back,0);los(0,F.rechts,0);if(F.links!==null)los(0,F.links,-L.pw);
    if(F.hinten!==null){tx(1,F.hinten);g.uniform1f(u.back,1)}
    if(q<1||L.breit)los(1,F.blatt,0)}
  ziehen(){cancelAnimationFrame(this.raf);this.raf=requestAnimationFrame(()=>this.F&&this.G&&this.bild())}
  /* Blatt fallen lassen: ja = umgeblättert, nein = zurück. */
  legen(ja,tipp){
    const F=this.F,a=F.q,b=(F.d>0)===ja?1:0,ms=tipp?780:220+520*Math.abs(b-a),t0=performance.now();F.ja=ja;
    const ez=t=>tipp?.45*(t*t*(3-2*t))+.55*(1-Math.pow(1-t,2.4)):1-Math.pow(1-t,2.2);
    const tick=t=>{if(this.F!==F||!this.G)return;const x=klamm((t-t0)/ms,0,1);F.q=a+(b-a)*ez(x);if(x<1){this.bild();this.raf=requestAnimationFrame(tick)}else this.ende(ja)};
    cancelAnimationFrame(this.raf);this.raf=requestAnimationFrame(tick)}
  ende(ja=true){if(!this.F)return;const F=this.F;cancelAnimationFrame(this.raf);this.F=null;this.zeige(true);this.fertig(ja?F.zu:null);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{if(!this.F)this.c.style.visibility='hidden'}))}
}
