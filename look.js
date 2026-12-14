// How the city is finished after it is drawn: contact shading, light shafts through the haze, reflections on wet streets,
// soft smoke, focus, lens bloom, ACES film tone, edge smoothing and a little film grain. Scenery only.
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {SMAAPass} from 'three/addons/postprocessing/SMAAPass.js';

export function makeLook({THREE, renderer, scene, fx, cam, sunLight, time, skyTex, sunDir, sunColor, haze}) {
const V2 = (x = 0, y = 0) => new THREE.Vector2(x, y), M4 = () => new THREE.Matrix4();
const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: false, ...o});
const main = rt({depthBuffer: true, samples: 4}); main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
const half = rt(), halfB = rt(), lit = rt(), soft = rt(), LEVELS = 6, down = Array.from({length: LEVELS}, () => rt()), up = Array.from({length: LEVELS - 1}, () => rt());
const flat = {type: THREE.UnsignedByteType}, graded = rt(flat), smooth = rt(flat);
// values shared by every step
const G = {tD: {value: main.depthTexture}, iP: {value: M4()}, P: {value: M4()}, cW: {value: M4()}, vM: {value: M4()}, eye: {value: cam.position}, px: {value: V2()}, t: time, far: {value: cam.far}, near: {value: cam.near}};
const HEAD = `precision highp float;varying vec2 vUv;uniform sampler2D tD;uniform mat4 iP,P,cW,vM;uniform vec3 eye;uniform vec2 px;uniform float t,far,near;
vec3 at(vec2 u){vec4 p=iP*vec4(vec3(u,texture2D(tD,u).x)*2.-1.,1.);return p.xyz/p.w;}
float lin(float d){return near*far/(far-d*(far-near));}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
`;
const VERT = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const step = (uniforms, fragmentShader, defines = {}) => { const m = new THREE.ShaderMaterial({uniforms: {...G, ...uniforms}, defines, vertexShader: VERT, fragmentShader: HEAD + fragmentShader, depthTest: false, depthWrite: false, toneMapped: false}); return {m, u: m.uniforms, q: new FullScreenQuad(m)} };
const run = (s, target) => { renderer.setRenderTarget(target); s.q.render(renderer) };

// 1. Half size: how open each point is to the sky (contact shading), and how much sunlight the haze in front of it catches
const occ = step({sMap: {value: null}, sM: {value: M4()}, reach: {value: 15}, shafts: {value: 1}}, `
uniform sampler2D sMap;uniform mat4 sM;uniform float reach,shafts;
#include <packing>
float lightAt(vec3 q){vec3 u=(sM*vec4(q,1.)).xyz;if(u.x<.002||u.y<.002||u.x>.998||u.y>.998||u.z>1.)return 1.;return step(u.z-.0006,unpackRGBAToDepth(texture2D(sMap,u.xy)));}
void main(){float d=texture2D(tD,vUv).x;vec3 p=at(vUv);float n=ign(gl_FragCoord.xy),ao=1.;
 if(d<.99999){
  vec3 l=p-at(vUv-vec2(px.x,0.)),r=at(vUv+vec2(px.x,0.))-p,b=p-at(vUv-vec2(0.,px.y)),u=at(vUv+vec2(0.,px.y))-p;
  vec3 N=normalize(cross(abs(l.z)<abs(r.z)?l:r,abs(b.z)<abs(u.z)?b:u)),V=normalize(-p);p+=N*(.02-p.z*.0012);
  float rad=clamp(reach*P[1][1]*.5/(-p.z*px.y),3.,70.),sum=0.;
  for(int s=0;s<SLICES;s++){float phi=(float(s)+n)*3.14159265/float(SLICES);vec2 dir=vec2(cos(phi),sin(phi));
   vec3 D=vec3(dir,0.),O=D-dot(D,V)*V,A=normalize(cross(D,V)),Q=N-A*dot(N,A);float ql=length(Q)+1e-5,cn=clamp(dot(Q,V)/ql,-1.,1.),g=sign(dot(O,Q))*acos(cn);vec2 hz=vec2(cos(g+1.5707963),cos(g-1.5707963));hz=vec2(-1.);
   for(int k=0;k<2;k++){float sg=k==0?1.:-1.;for(int i=0;i<STEPS;i++){float f=(float(i)+fract(n*7.13+float(s)*.37))/float(STEPS);f=f*f*rad+1.2;vec3 w=at(vUv+sg*dir*f*px)-p;float wl=length(w),c=dot(w,V)/wl,fall=clamp(1.-wl/(reach*1.6),0.,1.);c=mix(-1.,c,fall);hz[k]=max(hz[k],c);}}
   float h0=-acos(clamp(hz.y,-1.,1.)),h1=acos(clamp(hz.x,-1.,1.));h0=g+max(h0-g,-1.5707963);h1=g+min(h1-g,1.5707963);
   sum+=ql*.25*((cn+2.*h0*sin(g)-cos(2.*h0-g))+(cn+2.*h1*sin(g)-cos(2.*h1-g)));}
  ao=clamp(sum/float(SLICES),0.,1.);}
 float beam=0.;if(shafts>0.){vec3 w=(cW*vec4(at(vUv),1.)).xyz,rd=w-eye;float L=min(length(rd),1500.);rd=normalize(rd);float dt=1./float(MARCH);
  for(int i=0;i<MARCH;i++){float f=(float(i)+n)*dt;vec3 q=eye+rd*L*f;beam+=lightAt(q)*(.16+exp(-max(q.y,0.)*.013))*dt;}beam*=1.-exp(-L*.0016);}
 gl_FragColor=vec4(ao,beam,-at(vUv).z*.001,1.);}`, {SLICES: 2, STEPS: 4, MARCH: 12});
const blur = step({tH: {value: null}, dir: {value: V2()}}, `uniform sampler2D tH;uniform vec2 dir;void main(){vec4 c=texture2D(tH,vUv);float w=1.,z=c.b;vec2 s=c.rg;for(int i=-4;i<=4;i++){if(i==0)continue;vec4 q=texture2D(tH,vUv+dir*float(i)*px);float k=exp(-float(i*i)*.07-abs(q.b-z)/(z*.022+.0004));s+=q.rg*k;w+=k;}gl_FragColor=vec4(s/w,z,1.);}`);

// 2. Put it together: shade the corners, add the shafts, and trace mirror rays where the street is wet (kept in the picture's alpha)
const join = step({tC: {value: main.texture}, tH: {value: half.texture}, hpx: {value: V2()}, aoK: {value: 1}, shaftC: {value: new THREE.Color(1, .62, .34)}, shaftK: {value: 1}, sun: {value: sunDir}, hazeC: {value: haze}, dens: {value: scene.fog.density}, sky: {value: skyTex || null}, sky2: {value: skyTex || null}, skyK: {value: .42}, skyK2: {value: .42}, skyMix: {value: 0}}, `
uniform sampler2D tC,tH,sky,sky2;uniform vec2 hpx;uniform float aoK,shaftK,dens,skyK,skyK2,skyMix;uniform vec3 shaftC,sun,hazeC;
float h21(vec2 p){p=fract(p*vec2(.1031,.11369));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
vec3 skyAt(vec3 v){
#ifdef SKY
 vec2 u=vec2(atan(v.x,-v.z)/6.2831853+.5,clamp(asin(clamp(v.y,0.,1.))/3.14159265*2.,.01,.99));return mix(texture2D(sky,u).rgb*skyK,texture2D(sky2,u).rgb*skyK2,skyMix);
#else
 return hazeC*1.4;
#endif
}
void main(){vec4 c=texture2D(tC,vUv);float d=texture2D(tD,vUv).x;vec3 p=at(vUv);float z=-p.z*.001;
 vec2 g=vUv/hpx-.5,b=floor(g),f=g-b;vec3 h=vec3(0.);float w=0.;for(int i=0;i<4;i++){vec2 o=vec2(i&1,i>>1);vec4 q=texture2D(tH,(b+o+.5)*hpx);float k=(o.x>.5?f.x:1.-f.x)*(o.y>.5?f.y:1.-f.y)*exp(-abs(q.b-z)/(z*.02+.0003))+1e-5;h.rg+=q.rg*k;w+=k;}h/=w;
 vec3 W=(cW*vec4(p,1.)).xyz,rd=normalize(W-eye);
 if(d<.99999){float lum=dot(c.rgb,vec3(.25,.6,.15)),thick=exp(-pow(-p.z*dens,1.6)),k=mix(1.,.5,smoothstep(.12,.8,lum))*thick*aoK;vec3 ao=mix(vec3(h.r),pow(vec3(h.r),vec3(.82,.95,1.)),.6);c.rgb*=mix(vec3(1.),ao*ao*.35+ao*.65,k);}
#ifdef WET
 if(c.a<.985&&d<.99999){float wet=1.-c.a;float rf=.004*smoothstep(12.,70.,-p.z);vec3 n=normalize(vec3((h21(floor(W.xz*9.))-.5)*rf,1.,(h21(floor(W.zx*9.)+3.)-.5)*rf)),R=reflect(rd,n);R.y=max(R.y,.01);
  vec3 o=p+(vM*vec4(0.,.06,0.,0.)).xyz,r=normalize((vM*vec4(R,0.)).xyz);float st=.6+(-p.z)*.004,tt=st*(.4+.6*ign(gl_FragCoord.xy)),got=0.;vec2 hit=vec2(0.);
  for(int i=0;i<34;i++){vec3 q=o+r*tt;if(q.z>-near)break;vec4 s=P*vec4(q,1.);vec2 uu=s.xy/s.w*.5+.5;if(uu.x<0.||uu.y<0.||uu.x>1.||uu.y>1.)break;float sz=lin(textureLod(tD,uu,0.).x),dz=-q.z-sz;
   if(dz>0.){if(dz<st*2.2+1.){float lo=tt-st,hi=tt;for(int j=0;j<5;j++){float m=.5*(lo+hi);vec3 e=o+r*m;s=P*vec4(e,1.);uu=s.xy/s.w*.5+.5;if(-e.z>lin(textureLod(tD,uu,0.).x))hi=m;else lo=m;}hit=uu;got=1.;break;}}st*=1.13;tt+=st;}
  vec2 e=smoothstep(vec2(0.),vec2(.07),hit)*smoothstep(vec2(1.),vec2(.93),hit);got*=e.x*e.y;
  vec3 back=mix(hazeC*.32,skyAt(R),smoothstep(.25,.75,R.y));vec3 m=mix(back,min(textureLod(tC,hit,0.).rgb,vec3(6.)),got);float F=.025+.975*pow(1.-max(dot(-rd,n),0.),5.);
  float fogk=exp(-pow(-p.z*dens,1.6));c.rgb=mix(c.rgb,m,clamp(F*1.35,0.,.92)*wet*fogk);}
#endif
 float ph=.28+1.5*pow(max(dot(rd,sun),0.),6.);c.rgb+=shaftC*h.g*ph*shaftK*(d<.99999?1.:.35);
 gl_FragColor=vec4(max(c.rgb,0.),1.);}`, {WET: 1, ...(skyTex ? {SKY: 1} : {})});

// 3. Lens focus, used only for close shots
const lens = step({tC: {value: lit.texture}, focus: {value: 600}, open: {value: 0}, most: {value: 7.5}}, `uniform sampler2D tC;uniform float focus,open,most;
float coc(float z){return min(abs(z-focus)/z*open,1.)*most;}
void main(){float cd=lin(texture2D(tD,vUv).x),cs=coc(cd),a=ign(gl_FragCoord.xy)*6.28,r=.9,n=1.;vec3 c=texture2D(tC,vUv).rgb;
 for(int i=0;i<44;i++){if(r>most)break;a+=2.39996323;vec2 u=vUv+vec2(cos(a),sin(a))*px*r;float z=lin(textureLod(tD,u,0.).x),s=coc(z);if(z>cd)s=min(s,cs*2.);float m=smoothstep(r-.6,r+.6,s);c+=mix(c/n,min(textureLod(tC,u,0.).rgb,vec3(12.)),m);n+=1.;r+=.95/r*1.8;}
 gl_FragColor=vec4(c/n,1.);}`);

// 4. Bloom the way a lens does it: every bright thing spreads a little, with no cut-off
const dn = step({tC: {value: null}, sp: {value: V2()}, first: {value: 0}}, `uniform sampler2D tC;uniform vec2 sp;uniform float first;vec3 s(float x,float y){return min(texture2D(tC,vUv+vec2(x,y)*sp).rgb,vec3(60.));}float k(vec3 c){return 1./(1.+max(c.r,max(c.g,c.b)));}
void main(){vec3 a=s(-2.,2.),b=s(0.,2.),c=s(2.,2.),d=s(-2.,0.),e=s(0.,0.),f=s(2.,0.),g=s(-2.,-2.),h=s(0.,-2.),i=s(2.,-2.),j=s(-1.,1.),m=s(1.,1.),n=s(-1.,-1.),o=s(1.,-1.);
 vec3 q0=(a+b+d+e)*.25,q1=(b+c+e+f)*.25,q2=(d+e+g+h)*.25,q3=(e+f+h+i)*.25,q4=(j+m+n+o)*.25;vec4 w=vec4(.125);float w4=.5;if(first>.5){w*=vec4(k(q0),k(q1),k(q2),k(q3));w4*=k(q4);}
 gl_FragColor=vec4((q0*w.x+q1*w.y+q2*w.z+q3*w.w+q4*w4)/(w.x+w.y+w.z+w.w+w4),1.);}`);
const un = step({tC: {value: null}, tL: {value: null}, sp: {value: V2()}, k: {value: .6}}, `uniform sampler2D tC,tL;uniform vec2 sp;uniform float k;vec3 s(float x,float y){return texture2D(tC,vUv+vec2(x,y)*sp).rgb;}
void main(){vec3 c=s(0.,0.)*4.+(s(-1.,0.)+s(1.,0.)+s(0.,-1.)+s(0.,1.))*2.+s(-1.,-1.)+s(1.,-1.)+s(-1.,1.)+s(1.,1.);gl_FragColor=vec4(mix(texture2D(tL,vUv).rgb,c/16.,k),1.);}`);

// 5. ACES film tone and a light grade
const grade = step({tC: {value: null}, tB: {value: up[0].texture}, glow: {value: .075}, expo: {value: 1}, tint: {value: new THREE.Vector3(1, 1, 1)}}, `uniform sampler2D tC,tB;uniform float glow,expo;uniform vec3 tint;
vec3 aces(vec3 c){const mat3 a=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777),b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);c=a*c;c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081);return clamp(b*c,0.,1.);}
void main(){vec3 c=mix(texture2D(tC,vUv).rgb,texture2D(tB,vUv).rgb,glow)*tint;c=aces(c*expo/.6);float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.06);c+=mix(vec3(-.004,.002,.010),vec3(.010,.003,-.010),l)*smoothstep(0.,.08,l);c=max(c,0.);
 gl_FragColor=vec4(mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)),1.);}`);

// 6. The last touches: air bent by shock waves, a soft vignette, a trace of colour fringe and grain
const SH = 4, shocks = Array.from({length: SH}, () => new THREE.Vector4(0, 0, 0, 0));
const film = step({tC: {value: null}, shock: {value: shocks}, asp: {value: 1}, sharp: {value: .12}}, `uniform sampler2D tC;uniform vec4 shock[${SH}];uniform float asp,sharp;
void main(){vec2 u=vUv;for(int i=0;i<${SH};i++){vec4 s=shock[i];if(s.w<=0.)continue;vec2 d=(vUv-s.xy)*vec2(asp,1.);float r=length(d),e=(r-s.z)/(.02+s.z*.16);u-=d/max(r,1e-4)*vec2(1./asp,1.)*exp(-e*e)*s.w*.028;}
 vec2 d=u-.5;float r=dot(d,d);vec3 c=vec3(texture2D(tC,u+d*r*.0028).r,texture2D(tC,u).g,texture2D(tC,u-d*r*.0028).b);
 {vec2 e=1./vec2(textureSize(tC,0));vec3 a=texture2D(tC,u+vec2(e.x,0.)).rgb,b=texture2D(tC,u-vec2(e.x,0.)).rgb,g=texture2D(tC,u+vec2(0.,e.y)).rgb,h=texture2D(tC,u-vec2(0.,e.y)).rgb,lo=min(c,min(min(a,b),min(g,h))),hi=max(c,max(max(a,b),max(g,h)));c=clamp(c+(c*4.-a-b-g-h)*sharp,lo*.86,hi*1.10+.004);}
 c*=1.-r*.46;float l=dot(c,vec3(.3,.6,.1));
 c+=(fract(sin(dot(gl_FragCoord.xy+fract(t)*91.,vec2(12.9898,78.233)))*43758.5453)-.5)*mix(.026,.012,l);gl_FragColor=vec4(c,1.);}`);

const smaa = new SMAAPass(4, 4); smaa.renderToScreen = false; smaa.needsSwap = false;
const L = {shocks, set sharp(v) { film.u.sharp.value = v }, G, main, lit, occ, join, lens, grade, film, half, smaaOn: true, wet: true, shafts: true, ao: true, focus: 600, open: 0, expo: 1, full: V2()};
L.size = (w, h, ratio) => {
  const W = Math.max(8, Math.round(w * ratio)), H = Math.max(8, Math.round(h * ratio)), hw = Math.ceil(W / 2), hh = Math.ceil(H / 2); L.full.set(W, H);
  main.setSize(W, H); for (const r of [lit, soft, graded, smooth]) r.setSize(W, H); for (const r of [half, halfB]) r.setSize(hw, hh);
  let a = W, b = H; for (let i = 0; i < LEVELS; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); down[i].setSize(a, b); if (i < LEVELS - 1) up[i].setSize(a, b) }
  smaa.setSize(W, H); film.u.asp.value = W / H; join.u.hpx.value.set(1 / hw, 1 / hh);
};
L.render = () => {
  const auto = renderer.autoClear, W = L.full.x, H = L.full.y; renderer.autoClear = true;
  L.mark?.('main'); renderer.setRenderTarget(main); renderer.clear(); renderer.render(scene, cam);
  G.iP.value.copy(cam.projectionMatrixInverse); G.P.value.copy(cam.projectionMatrix); G.cW.value.copy(cam.matrixWorld); G.vM.value.copy(cam.matrixWorldInverse);
  L.mark?.('shade'); if (L.ao && sunLight.shadow.map) {
    occ.u.sMap.value = sunLight.shadow.map.texture; occ.u.sM.value = sunLight.shadow.matrix; occ.u.shafts.value = L.shafts ? 1 : 0; G.px.value.set(1 / half.width, 1 / half.height); run(occ, half);
    blur.u.tH.value = half.texture; blur.u.dir.value.set(1, 0); run(blur, halfB); blur.u.tH.value = halfB.texture; blur.u.dir.value.set(0, 1); run(blur, half);
  }
  L.mark?.('join'); G.px.value.set(1 / W, 1 / H); join.u.aoK.value = L.ao ? 1 : 0; join.u.shaftK.value = L.ao && L.shafts ? L.shaftK ?? .5 : 0; run(join, lit);
  L.mark?.('fx'); if (fx.children.length) { renderer.autoClear = false; renderer.setRenderTarget(lit); renderer.render(fx, cam); renderer.autoClear = true }
  L.mark?.('lens'); let src = lit; if (L.open > .02) { lens.u.focus.value = L.focus; lens.u.open.value = L.open; run(lens, soft); src = soft }
  L.mark?.('bloom'); let from = src; for (let i = 0; i < LEVELS; i++) { dn.u.tC.value = from.texture; dn.u.sp.value.set(1 / from.width, 1 / from.height); dn.u.first.value = i ? 0 : 1; run(dn, down[i]); from = down[i] }
  for (let i = LEVELS - 2; i >= 0; i--) { un.u.tC.value = from.texture; un.u.tL.value = down[i].texture; un.u.sp.value.set(1 / from.width, 1 / from.height); run(un, up[i]); from = up[i] }
  L.mark?.('grade'); grade.u.tC.value = src.texture; grade.u.expo.value = L.expo; run(grade, graded);
  L.mark?.('smaa'); if (L.smaaOn) { smaa.render(renderer, smooth, graded); film.u.tC.value = smooth.texture } else film.u.tC.value = graded.texture;
  L.mark?.('film'); run(film, null); L.mark?.(null); renderer.autoClear = auto;
};
return L;
}
