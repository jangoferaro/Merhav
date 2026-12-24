/*
 * The stage a film is played on (it runs in the browser, screen.ts opens it). One canvas, WebGL2 on the processor, and
 * one law: every frame is worked out from the time alone, so the same second always looks the same and frames can be
 * drawn in any order, by several browsers at once. The director's film calls the functions under "What a film may use";
 * method.ts explains them. No clock, no chance, no network.
 */
"use strict";
const W = 1080, H = 1920;
let gl, canvas, wide, high, now = 0, noType = false;
const T = {}, PROGRAMS = {}, ERRORS = [];
/** What is written on the screen at this moment, for whoever checks the film. */
let WRITTEN = [];

const VERTEX = `#version 300 es
in vec2 a;out vec2 v;uniform vec4 uQ;uniform vec4 uR;uniform vec3 uX;uniform vec4 uEye;uniform vec2 uEyeR;
void main(){vec2 q=(a-uR.xy)*uQ.zw;float c=cos(uR.z),s=sin(uR.z);q=vec2(c*q.x-s*q.y,s*q.x+c*q.y);vec3 p=vec3(q,0.);
c=cos(uX.x);s=sin(uX.x);p.yz=vec2(c*p.y-s*p.z,s*p.y+c*p.z);c=cos(uX.y);s=sin(uX.y);p.xz=vec2(c*p.x+s*p.z,-s*p.x+c*p.z);
p+=vec3(uQ.xy-vec2(540.,960.)-uEye.xy,uX.z-uEye.z);c=cos(uEye.w);s=sin(uEye.w);p.xy=vec2(c*p.x-s*p.y,s*p.x+c*p.y);
c=cos(uEyeR.x);s=sin(uEyeR.x);p.xz=vec2(c*p.x+s*p.z,-s*p.x+c*p.z);c=cos(uEyeR.y);s=sin(uEyeR.y);p.yz=vec2(c*p.y-s*p.z,s*p.y+c*p.z);
float w=max(.02,(p.z+1800.)/1800.);v=a;gl_Position=vec4(p.x/540.,-p.y/960.,0.,w);}`;
const COMMON = `#version 300 es
precision highp float;in vec2 v;out vec4 o;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p;a*=.5;}return s;}
vec3 lin(vec3 c){return pow(c,vec3(2.2));}vec3 srgb(vec3 c){return pow(max(c,0.),vec3(1./2.2));}
vec3 lab(vec3 c){c=lin(c);vec3 l=vec3(.4122*c.r+.5363*c.g+.0514*c.b,.2119*c.r+.6807*c.g+.1074*c.b,.0883*c.r+.2817*c.g+.6300*c.b);l=pow(l,vec3(1./3.));return vec3(.2105*l.x+.7936*l.y-.0041*l.z,1.978*l.x-2.4286*l.y+.4506*l.z,.0259*l.x+.7828*l.y-.8087*l.z);}
vec3 rgb(vec3 c){vec3 l=vec3(c.x+.3963*c.y+.2158*c.z,c.x-.1056*c.y-.0639*c.z,c.x-.0895*c.y-1.2915*c.z);l=l*l*l;return srgb(vec3(4.0767*l.x-3.3077*l.y+.2310*l.z,-1.2685*l.x+2.6098*l.y-.3413*l.z,-.0042*l.x-.7034*l.y+1.7076*l.z));}
/** Two colours mixed as paint is, never through grey. */
vec3 blend(vec3 a,vec3 b,float t){return rgb(mix(lab(a),lab(b),t));}
`;
const FRAGMENT = {
  photo: `uniform sampler2D uTex,uDep,uMat;uniform vec4 uView;uniform vec2 uK;uniform vec3 uCam;uniform vec4 uFoc;uniform vec2 uCut;uniform vec4 uLit;uniform vec3 uGain;uniform float uA;uniform vec2 uTap;
vec2 on(vec2 p){if(uView.z>.5)p=1.-abs(1.-abs(p));return clamp(p,.003,.997);}
float dep(vec2 p){return texture(uDep,on(p)).r;}
vec3 pic(vec2 p,float l){return textureLod(uTex,on(p),l).rgb;}
void main(){vec2 c=uView.xy,p0=c+(v-.5)*uK,p=p0;float f=uFoc.x;
if(abs(uCam.x)+abs(uCam.y)+abs(uCam.z)>.0005)for(int i=0;i<9;i++){float d=dep(p)-f;p=mix(p,c+(p0-c)*(1.-uCam.z*d)+uCam.xy*d,.62);}
float d=dep(p),m=uCut.x>1.5?smoothstep(uCut.y-.05,uCut.y+.05,d):uCut.x>.5?texture(uMat,p).r*step(0.,min(p.x,p.y))*step(max(p.x,p.y),1.):1.;if(m<.004){o=vec4(0.);return;}float r=max(0.,abs(d-uFoc.y)*uFoc.z-uFoc.w);vec3 col;
if(r>.0006){vec3 s=vec3(0);float n=0.;for(int i=0;i<int(uTap.x);i++){float a=float(i)*2.39996+uTap.y,q=sqrt((float(i)+.5)/uTap.x);vec2 e=vec2(cos(a),sin(a))*q*r*vec2(1./uView.w,1.);float dd=dep(p+e),w=dd<d-.08&&abs(d-uFoc.y)*uFoc.z<uFoc.w+.002?.05:1.;vec3 z=lin(pic(p+e,log2(1.+r*500.)*.55));w*=1.+dot(z,vec3(.6));s+=z*w;n+=w;}col=srgb(s/n);}else col=pic(p,0.);
float pool=exp(-pow(length((v-uLit.xy)*vec2(.5625,1.))/max(.01,uLit.z),2.));col=srgb(lin(col)*(1.+uLit.w*pool)*uGain);
o=vec4(col*m,m)*uA;}`,
  quad: `uniform sampler2D uTex,uFill;uniform vec4 uCol,uClip,uFit;uniform float uPlain,uSoft;uniform vec2 uRes;void main(){vec2 e=vec2(min(v.x-uClip.z,uClip.w-v.x),min(v.y-uClip.x,uClip.y-v.y));if(min(e.x,e.y)<0.)discard;float k=uSoft>0.?smoothstep(0.,uSoft,min(e.x,e.y)):1.;vec4 t=texture(uTex,v);
if(uPlain>1.5){vec2 s=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes;vec4 c=texture(uFill,uFit.xy+(s-.5)*uFit.zw);o=vec4(c.rgb,1.)*t.a*uCol.a*k;}else if(uPlain>.5)o=vec4(uCol.rgb,1.)*t.a*uCol.a*k;else o=vec4(t.rgb*uCol.rgb,t.a)*uCol.a*k;}`,
  card: `uniform sampler2D uTex;uniform vec4 uCol;uniform vec4 uSize;void main(){vec2 p=(v-.5)*uSize.xy,b=uSize.xy*.5-uSize.z-2.*uSize.w;vec2 q=abs(p)-b;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-uSize.z;float m=uSize.w>0.?1.-smoothstep(-uSize.w,uSize.w,d):clamp(.5-d,0.,1.);o=uSize.w>0.?vec4(uCol.rgb,1.)*uCol.a*m:vec4(texture(uTex,v).rgb*uCol.rgb,1.)*uCol.a*m;}`,
  cast: `uniform sampler2D uTex;uniform vec4 uCol,uGrow;uniform vec3 uFar;void main(){vec2 p=(v-.5)*uGrow.xy+.5;float s=0.,n=0.;for(int i=0;i<28;i++){float a=float(i)*2.39996,r=sqrt((float(i)+.5)/28.),w=1.-.75*r*r;vec2 q=p+vec2(cos(a),sin(a))*r*uFar.xy;n+=w;if(q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.)s+=w*textureLod(uTex,q,uFar.z).a;}o=vec4(uCol.rgb,1.)*uCol.a*s/n;}`,
  flat: `uniform vec4 uCol;void main(){o=vec4(uCol.rgb,1.)*uCol.a;}`,
  shade: `uniform vec4 uCol,uBox;void main(){float x=clamp(dot(v-uBox.xy,uBox.zw),0.,1.);x=x*x*(3.-2.*x);o=vec4(uCol.rgb,1.)*uCol.a*x;}`,
  silk: `uniform float uT;uniform vec3 uC[5];uniform vec4 uS;uniform float uRib;uniform vec3 uDir;
float ht(vec2 p){vec2 q=vec2(fbm(p+uT*uDir.xy*.9),fbm(p+vec2(5.2,1.3)-uT*uDir.xy*.5));return fbm((p+uS.y*q)*vec2(.75,1.)+uT*uDir.xy*.3+q*1.4);}
vec3 ramp(float t){t=clamp(t,0.,1.)*4.;int i=int(min(floor(t),3.));float f=t-float(i);f=f*f*(3.-2.*f);return mix(lab(uC[i]),lab(uC[i+1]),f);}
void main(){vec2 u=v;float rb=0.;if(uRib>0.){float x=u.x*uRib,f=fract(x)-.5;rb=f;u.x+=f*abs(f)*uS.w*4./uRib;}
vec2 p=vec2(u.x*.5625,u.y)*uS.x;float c=cos(uDir.z),s=sin(uDir.z);p=mat2(c,-s,s,c)*p;float e=.012,a=ht(p),b=ht(p+vec2(e,0)),d=ht(p+vec2(0,e));vec3 n=normalize(vec3((a-b)/e,(a-d)/e,1.6));
vec3 L=ramp((a-.22)*2.1+.12*(v.y-.5));L.x*=1.+uS.z*2.*(dot(n,normalize(vec3(-.55,-.7,.75)))-.75);L.x+=pow(max(0.,dot(n,normalize(vec3(-.35,-.5,1.)))),22.)*uS.z;vec3 col=rgb(L);
if(uRib>0.)col*=1.+.16*rb+.10*smoothstep(.42,.5,rb)-.14*smoothstep(-.42,-.5,rb);o=vec4(col,1.);}`,
  join: `uniform sampler2D uTex,uFill;uniform float uK,uKind,uSeed;uniform vec2 uWay;
vec4 A(vec2 p){return texture(uTex,clamp(p,.001,.999));}vec4 B(vec2 p){return texture(uFill,clamp(p,.001,.999));}
void main(){vec2 w=normalize(uWay+1e-5);float k=uK;vec2 g=v-.5;
if(uKind<.5){float n=fbm(v*vec2(2.2,3.6)+uSeed)*.9+fbm(v*vec2(14.,22.)+uSeed)*.16;float f=dot(g,w)+.5;float e=k*1.9-.45-n*.55;float m=smoothstep(e+.05,e-.05,f);vec2 d=w*(m*(1.-m))*.35;o=mix(A(v+d*k),B(v-d*(1.-k)),m);}
else if(uKind<1.5){float r=length(g*vec2(.5625,1.)),e=k*k*.66;o=mix(A(v+normalize(g+1e-5)*.03*smoothstep(e+.10,e,r)),B(v),smoothstep(e+.004,e-.004,r));}
else if(uKind<2.5){float n=8.,s=floor(dot(v,vec2(w.y,w.x))*n);float q=clamp(k*1.7-.7*hash(vec2(s,uSeed)),0.,1.);q=q*q*(3.-2.*q);float f=dot(g,w)+.5;o=f<q?B(v+w*(1.-q)*.5):A(v-w*q*.5);}
else{float q=k*k*(3.-2.*k);vec4 s=vec4(0);for(int i=0;i<14;i++){float j=(float(i)+hash(gl_FragCoord.xy+uSeed))/14.-.5;float z=sin(3.14159*k)*.55;vec2 p=v+w*(q+j*z);bool n=dot(p-.5,w)+.5>1.;p=n?p-w:p;s+=n?B(p):A(p);}o=s/14.;}}`,
  post: `uniform sampler2D uTex;uniform vec4 uZ;uniform float uF,uGlow,uFade,uSplit;uniform vec4 uG;uniform vec3 uTint;
vec3 get(vec2 e){e=clamp(e,.001,.999);if(uSplit>0.){vec2 d=(e-.5)*uSplit;return vec3(texture(uTex,e+d).r,texture(uTex,e).g,texture(uTex,e-d).b);}return texture(uTex,e).rgb;}
void main(){vec2 u=vec2(v.x,1.-v.y);vec3 c=vec3(0);
if(abs(uZ.z)+abs(uZ.w)>.0004){vec2 ct=vec2(uZ.x,1.-uZ.y);float j=hash(gl_FragCoord.xy+uF)*.9;for(int i=0;i<14;i++){float k=(float(i)+j)/14.-.5;c+=lin(get(u+(u-ct)*uZ.z*k+vec2(uZ.w*k,0.)));}c=srgb(c/14.);}else c=get(u);
if(uGlow>0.){vec3 g=vec3(0);for(int i=3;i<7;i++)g+=max(textureLod(uTex,u,float(i)).rgb-.55,0.);c=1.-(1.-c)*(1.-clamp(g*uGlow*.55,0.,1.));}
c=mix(c,c*c*(3.-2.*c),uG.x);float l=dot(c,vec3(.3,.6,.1));float q=length((v-.5)*vec2(.8,1.));c*=1.-uG.y*smoothstep(.35,.85,q);
float g=hash(gl_FragCoord.xy*1.3+vec2(uF*7.13,uF*3.7))+hash(gl_FragCoord.yx*1.7+uF*5.1)-1.;c+=g*uG.z*(.35+2.6*l*(1.-l));c=mix(c,uTint,uG.w);o=vec4(c*(1.-uFade),1.);}`,
  sum: `uniform sampler2D uTex;uniform float uA;void main(){o=vec4(texture(uTex,vec2(v.x,1.-v.y)).rgb*uA,uA);}`,
};
function shaderOf(kind, code, name) {
  const s = gl.createShader(kind);
  gl.shaderSource(s, code);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`shader "${name}": ${gl.getShaderInfoLog(s)}`);
  return s;
}
function program(name, code) {
  if (PROGRAMS[name]) return PROGRAMS[name];
  const p = gl.createProgram();
  gl.attachShader(p, shaderOf(gl.VERTEX_SHADER, VERTEX, name));
  gl.attachShader(p, shaderOf(gl.FRAGMENT_SHADER, COMMON + (code ?? FRAGMENT[name]), name));
  gl.bindAttribLocation(p, 0, "a");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`shader "${name}": ${gl.getProgramInfoLog(p)}`);
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const a = gl.getActiveUniform(p, i);
    u[a.name.replace("[0]", "")] = { at: gl.getUniformLocation(p, a.name), type: a.type, size: a.size };
  }
  return (PROGRAMS[name] = { p, u });
}
/** The camera all flat things stand in front of: camera({x,y,z,roll,yaw,pitch}). */
let CAM = [0, 0, 0, 0], CAMR = [0, 0];
function paint(name, uniforms, o = {}, code) {
  const { p, u } = program(name, code);
  gl.useProgram(p);
  const full = !o.q, all = { ...uniforms, uQ: o.q ?? [540, 960, W, H], uR: [...(o.anchor ?? [0.5, 0.5]), o.rot ?? 0, 0], uX: [o.rx ?? 0, o.ry ?? 0, o.z ?? 0], uEye: full || o.still ? [0, 0, 0, 0] : CAM, uEyeR: full || o.still ? [0, 0] : CAMR };
  let unit = 0;
  for (const k in u) {
    const x = u[k], val = all[k];
    if (val === undefined || val === null) throw new Error(`shader "${name}" needs ${k}`);
    if (x.type === gl.SAMPLER_2D) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, typeof val === "string" ? tex(val) : val);
      gl.uniform1i(x.at, unit++);
    } else if (x.type === gl.FLOAT) x.size > 1 ? gl.uniform1fv(x.at, val) : gl.uniform1f(x.at, Number(val));
    else gl[{ [gl.FLOAT_VEC2]: "uniform2fv", [gl.FLOAT_VEC3]: "uniform3fv", [gl.FLOAT_VEC4]: "uniform4fv" }[x.type]](x.at, val.flat());
  }
  const b = o.blend ?? "over";
  if (b === "none") gl.disable(gl.BLEND);
  else {
    gl.enable(gl.BLEND);
    b === "add" ? gl.blendFunc(gl.ONE, gl.ONE) : b === "multiply" ? gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA) : b === "screen" ? gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR) : gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function texture(src, pre) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!pre);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const s of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, s, gl.CLAMP_TO_EDGE);
  t.w = src.width;
  t.h = src.height;
  t.clear = !!pre;
  return t;
}
function target(w, h, float) {
  const t = gl.createTexture(), f = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, t);
  const levels = float ? 1 : Math.floor(Math.log2(Math.max(w, h))) + 1;
  gl.texStorage2D(gl.TEXTURE_2D, levels, float ? gl.RGBA16F : gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  for (const s of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, s, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  t.w = W;
  t.h = H;
  t.clear = true;
  return { t, f, w, h };
}
const tex = (n) => {
  const t = T[n];
  if (!t) throw new Error(`there is no picture or layer called "${n}". There are: ${Object.keys(T).filter((k) => !/^[~.]/.test(k)).join(", ") || "none"}`);
  if (t.says && !BYHAND.includes(t.says)) BYHAND.push(t.says);
  return t;
};

// ==== What a film may use ===========================================================================================

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, t) => a + (b - a) * t;
/** How far t is on its way from a to b: 0 before, 1 after. */
const part = (t, a, b) => clamp((t - a) / (b - a || 1e-6));
const ease = {
  out: (x) => 1 - Math.pow(1 - x, 4), in: (x) => x * x * x * x, inOut: (x) => (x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2),
  soft: (x) => 0.5 - 0.5 * Math.cos(Math.PI * x), back: (x) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2),
  spring: (x) => (x >= 1 ? 1 : 1 - Math.exp(-6.5 * x) * Math.cos(11 * x)),
};
/** A number between 0 and 1 that belongs to i and never changes. */
const chance = (i, k = 0) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
/** A slow, uneven drift around 0, between -1 and 1. */
const drift = (t, k = 0) => (Math.sin(t * 1.7 + k * 2.1) + Math.sin(t * 2.9 + k * 5.3) * 0.5 + Math.sin(t * 0.7 + k) * 0.7) / 2.2;
const hex = (s, a) => {
  const m = /^#([0-9a-f]{6})$/i.exec(s);
  if (!m) throw new Error(`"${s}" is not a colour such as #1f3a2d`);
  const n = parseInt(m[1], 16), c = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  return a === undefined ? c : [...c, a];
};
function camera({ x = 0, y = 0, z = 0, roll = 0, yaw = 0, pitch = 0 } = {}) {
  CAM = [x, y, z, roll];
  CAMR = [yaw, pitch];
}
const place = (o, w, h) => ({ q: [o.x ?? 540, o.y ?? 960, w, h], anchor: [o.ax ?? 0.5, o.ay ?? 0.5], rot: o.rot, rx: o.rx, ry: o.ry, z: o.z, still: o.still, blend: o.blend });
const BLANK = () => (T["~white"] ??= texture(whiteCanvas()));
const whiteCanvas = () => { const c = document.createElement("canvas"); c.width = c.height = 2; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 2, 2); return c; };

function fill(color, a = 1) { paint("flat", { uCol: hex(color, a) }, { blend: a >= 1 ? "none" : "over" }); }
/** How near the thing at this place of a picture is: 0 far, 1 near. For focus, pivot and split. */
function near(name, x, y) {
  const g = NEAR[name];
  if (!g) return 0.5;
  const i = clamp(Math.round(x * (g.w - 1)), 0, g.w - 1), j = clamp(Math.round(y * (g.h - 1)), 0, g.h - 1);
  return g.d[(j * g.w + i) * 4] / 255;
}
/** Where a place of a photograph (0 to 1) stands on the screen, as it was last drawn: [x, y, how large one whole width of it is]. */
const VIEW = {};
function where(name, x, y) {
  const v = VIEW[name];
  if (!v) throw new Error(`where: "${name}" has not been drawn yet`);
  return [540 + ((x - v[0]) / v[2]) * W, 960 + ((y - v[1]) / v[3]) * H, W / v[2]];
}
/** From how many places the light of a blurred point is gathered, and turned how far: few in each moment of an open shutter, which adds them up. */
let TAPS = [22, 0];
/** What the frame is made of: two moments made of other things have a cut between them. */
let MADE = [];
/** A photograph that fills the screen, with depth: the camera moves in it, the focus moves through it, letters can stand behind whoever is in front. */
function photo(name, o = {}) {
  const t = tex(name), A = t.w / t.h, fit = Math.min(1, A / 0.5625), z = Math.max(0.2, o.zoom ?? 1), k = [(0.5625 / A) * (fit / z), fit / z];
  const roomX = Math.max(0, 0.5 - k[0] / 2), roomY = Math.max(0, 0.5 - k[1] / 2), at = o.free ? [o.x ?? 0.5, o.y ?? 0.5] : [clamp(o.x ?? 0.5, 0.5 - roomX, 0.5 + roomX), clamp(o.y ?? 0.5, 0.5 - roomY - (o.extend ? 0.25 : 0), 0.5 + roomY + (o.extend ? 0.25 : 0))];
  VIEW[name] = [...at, ...k];
  MADE.push([name, ...at, k[0]]);
  const deep = !!T[`.depth ${name}`], light = o.light ?? [0.5, 0.4, 0.6, 0], blur = o.blur ?? 0;
  const u = (cut) => ({ uTex: t, uDep: T[`~near ${name}`] ?? T[`.depth ${name}`] ?? BLANK(), uMat: T[`.front ${name}`] ?? BLANK(), uView: [...at, o.extend ? 1 : 0, A], uK: k, uCam: deep ? [o.dx ?? 0, o.dy ?? 0, o.push ?? 0] : [0, 0, 0], uFoc: [Array.isArray(o.pivot) ? near(name, ...o.pivot) : o.pivot ?? 0.45, Array.isArray(o.focus) ? near(name, ...o.focus) : o.focus ?? 0.8, deep ? blur : 0, o.sharp ?? 0.0025], uCut: [cut, o.split ?? 0.5], uLit: light, uGain: o.tint ? hex(o.tint).map((c) => 0.35 + 0.65 * c) : [o.gain ?? 1, o.gain ?? 1, o.gain ?? 1], uA: o.a ?? 1, uTap: TAPS });
  paint("photo", u(0), { blend: (o.a ?? 1) < 1 ? "over" : "none" });
  if (o.behind) {
    o.behind();
    if (T[`.front ${name}`] || deep) paint("photo", u(T[`.front ${name}`] ? 1 : 2), {});
  }
}
/** Any picture or layer as a flat thing in space: a cut-out, a card, a screen. Say w or h. */
function show(name, o = {}) {
  const t = tex(name), w = o.w ?? (o.h ? (o.h * t.w) / t.h : t.w), h = o.h ?? (w * t.h) / t.w, a = o.a ?? 1;
  if (a <= 0) return;
  if (o.shadow) {
    const soft = o.shadow.soft ?? 60, sw = w + 4 * soft, sh = h + 4 * soft;
    const col = hex(o.shadow.color ?? "#000000", (o.shadow.a ?? 0.35) * a), at = { ...place(o, sw, sh), q: [(o.x ?? 540) + (o.shadow.dx ?? 0), (o.y ?? 960) + (o.shadow.dy ?? 40), sw, sh], blend: "over" };
    // A thing that was cut out, or drawn, throws the shadow of its own outline; a whole picture that of a card.
    if (t.clear && !o.round) paint("cast", { uTex: t, uCol: col, uGrow: [sw / w, sh / h, 0, 0], uFar: [(1.6 * soft) / w, (1.6 * soft) / h, Math.max(0, Math.log2(((t.w / w) * soft) / 4))] }, at);
    else paint("card", { uTex: BLANK(), uCol: col, uSize: [sw, sh, Math.max(o.round ?? 0, soft / 2), soft] }, at);
  }
  const tint = o.tint ? hex(o.tint, a) : [1, 1, 1, a];
  if (o.round) paint("card", { uTex: t, uCol: tint, uSize: [w, h, o.round, 0] }, place(o, w, h));
  else paint("quad", { uTex: t, uFill: BLANK(), uCol: tint, uClip: o.clip ? [o.clip[1], o.clip[3], o.clip[0], o.clip[2]] : [0, 1, 0, 1], uFit: [0.5, 0.5, 1, 1], uPlain: 0, uSoft: o.soft ?? 0, uRes: [wide, high] }, place(o, w, h));
}
/** A plain shape with round corners: a pill, a bar, a panel. */
function box(o) { paint("card", { uTex: BLANK(), uCol: hex(o.color ?? "#ffffff", o.a ?? 1), uSize: [o.w, o.h, Math.min(o.round ?? 0, o.w / 2, o.h / 2), 0] }, place(o, o.w, o.h)); }
/** Light or dark that falls softly from one point of the screen to another (0 to 1). */
function shade({ from = [0.5, 0.5], to = [0.5, 1], color = "#000000", a = 0.6, blend }) {
  const d = [to[0] - from[0], to[1] - from[1]], l = d[0] * d[0] + d[1] * d[1] || 1e-6;
  paint("shade", { uCol: hex(color, a), uBox: [...from, d[0] / l, d[1] / l] }, { blend });
}
/** Colours folded like cloth, with light on the folds. */
function silk({ colors, t = now * 0.35, size = 1, fold = 1.1, light = 0.06, rib = 0, bend = 1.6, way = [0, -1], angle = -0.6 }) {
  if (!Array.isArray(colors) || colors.length !== 5) throw new Error("silk needs five colours, from the darkest to the lightest");
  MADE.push(["silk", 0, 0, 0]);
  paint("silk", { uT: t, uC: colors.map((c) => hex(c)), uS: [size, fold, light, bend], uRib: rib, uDir: [...way, angle] }, { blend: "none" });
}
/** Your own surface: a fragment shader. v is the place (0 to 1, down), o the colour (rgb times its alpha, alpha). */
const OWN = {};
function shader(name, code, uniforms = {}, o = {}) {
  if (OWN[name] && OWN[name] !== code) throw new Error(`two shaders are called "${name}"`);
  OWN[name] = code;
  const w = o.w ?? W, h = o.h ?? H;
  if (!o.w && !o.h) MADE.push([`own ${name}`, 0, 0, 0]);
  paint(`own ${name}`, { uT: now, ...uniforms }, o.w || o.h || o.x !== undefined ? place(o, w, h) : { blend: o.blend }, code);
}
/** Draws into a layer instead of the screen; from then on it is a picture with that name. */
const LAYERS = {};
let stack = [];
function layer(name, draw) {
  if (T[name] && !LAYERS[name]) throw new Error(`"${name}" is already a picture`);
  const l = (LAYERS[name] ??= target(wide, high)), was = stack.at(-1), cam = [CAM, CAMR];
  stack.push(l);
  gl.bindFramebuffer(gl.FRAMEBUFFER, l.f);
  gl.viewport(0, 0, l.w, l.h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  camera();
  draw();
  [CAM, CAMR] = cam;
  stack.pop();
  gl.bindFramebuffer(gl.FRAMEBUFFER, was.f);
  gl.viewport(0, 0, was.w, was.h);
  // Layers are drawn upside down in memory: turned over once, so that they behave like pictures.
  const f = (LAYERS[`${name} `] ??= target(wide, high));
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, l.f);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f.f);
  gl.blitFramebuffer(0, 0, l.w, l.h, 0, l.h, l.w, 0, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, was.f);
  T[name] = f.t;
}
/** From one layer into another: how = "melt" | "iris" | "slices" | "whip", k from 0 to 1, way = the direction it travels. */
function join(a, b, k, { how = "melt", way = [0, -1], seed = 1 } = {}) {
  MADE.push([`${a}>${b}`, 0, 0, 0]);
  const kind = ["melt", "iris", "slices", "whip"].indexOf(how);
  if (kind < 0) throw new Error(`join: "${how}" is not one of melt, iris, slices, whip`);
  paint("join", { uTex: tex(a), uFill: tex(b), uK: clamp(k), uKind: kind, uSeed: seed, uWay: way }, { blend: "none" });
}

// ---- Letters -------------------------------------------------------------------------------------------------------

const RTL = /[\u0590-\u05ff]/;
/** A line of type as a texture, cut to its true ink. */
function line(text, { face = FACE, weight, size = 400, track = 0 } = {}) {
  const wt = weight ?? HEAVIEST[face];
  if (!wt) throw new Error(`the typeface "${face}" is not here. There are: ${Object.keys(HEAVIEST).join(", ")}`);
  const key = `~${text}|${face}|${wt}|${track}`;
  if (T[key]) return T[key];
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
  const set = (px) => { x.font = `${wt} ${px}px "${face}"`; x.direction = RTL.test(text) ? "rtl" : "ltr"; x.letterSpacing = `${track * px}px`; x.textBaseline = "alphabetic"; x.textAlign = "left"; };
  set(size);
  // Large enough to stay sharp when the camera comes close, small enough for a texture.
  const px = Math.min(700, (size * 2000) / Math.max(200, x.measureText(text).width));
  set(px);
  const m = x.measureText(text), pad = Math.ceil(px * 0.4), up = Math.ceil(Math.max(m.actualBoundingBoxAscent, px * 0.7)) + pad, down = Math.ceil(Math.max(m.actualBoundingBoxDescent, px * 0.2)) + pad;
  c.width = Math.ceil(m.width) + 2 * pad;
  c.height = up + down;
  set(px);
  x.fillStyle = "#fff";
  x.fillText(text, pad, up);
  const d = x.getImageData(0, 0, c.width, c.height).data;
  let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0;
  for (let j = 0; j < c.height; j += 2) for (let i = 0; i < c.width; i += 2) if (d[(j * c.width + i) * 4 + 3] > 40) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); }
  if (x1 < x0) throw new Error(`nothing is drawn for "${text}" in ${face}`);
  const g = document.createElement("canvas");
  g.width = x1 - x0 + 10;
  g.height = y1 - y0 + 10;
  g.getContext("2d").drawImage(c, -x0 + 5, -y0 + 5);
  const t = texture(g, true);
  t.px = px;
  // How much of its box is ink: what is missing of it on the screen stands behind something.
  let ink = 0;
  for (let j = y0; j <= y1; j += 2) for (let i = x0; i <= x1; i += 2) if (d[(j * c.width + i) * 4 + 3] > 127) ink++;
  t.ink = (ink * 4) / (g.width * g.height);
  return (T[key] = t);
}
const boxOf = (x, y, w, h, ax, ay, z = 0) => {
  const k = 1800 / Math.max(40, 1800 + z - CAM[2]), l = 540 + (x - ax * w - 540 - CAM[0]) * k, u = 960 + (y - ay * h - 960 - CAM[1]) * k;
  return [l, u, l + w * k, u + h * k];
};
/**
 * One line of words. Its width (w) or its size; when it comes (in) and goes (out), and how. x, y is its middle.
 *   how: "rise" from behind an unseen line | "drop" | "wipe" in the reading direction | "stamp" lands from close | "cut"
 *   fill: the name of a picture or a layer that is seen through the letters
 */
function word(text, o = {}) {
  const t = line(text, o), scale = o.w ? o.w / t.w : (o.size ?? 200) / t.px, how = o.how ?? "rise", s0 = o.scale ?? 1;
  let k = 1, gone = 0;
  if (o.in !== undefined) {
    if (now < o.in - 1e-6) return;
    k = part(now, o.in, o.in + (o.dur ?? (how === "stamp" ? 0.16 : 0.4)));
  }
  if (o.out !== undefined) {
    if (now >= o.out + (o.how2 === "cut" ? 0 : o.dur2 ?? 0.28)) return;
    if (o.how2 !== "cut") gone = part(now, o.out, o.out + (o.dur2 ?? 0.28));
  }
  let sc = scale * s0, clip = [0, 1, 0, 1], dy = 0, a = o.a ?? 1;
  const rtl = RTL.test(text);
  if (k < 1 || gone > 0) {
    const e = k < 1 ? 1 - ease.out(k) : 0, f = ease.in(gone);
    if (how === "rise" || how === "drop") {
      const off = (how === "drop" ? -1 : 1) * e - f;
      dy = off * t.h * sc;
      clip = off > 0 ? [0, clamp(1 - off), 0, 1] : [clamp(-off), 1, 0, 1];
    } else if (how === "wipe") {
      const i = 1 - e;
      clip = rtl ? [0, 1, 1 - i, 1 - f] : [0, 1, f, i];
    } else if (how === "stamp") {
      sc *= 1 + 0.55 * (1 - ease.out(k));
      a *= clamp(k * 3);
      if (gone) a *= 1 - gone;
    }
  }
  const w = t.w * sc, h = t.h * sc, x = o.x ?? 540, y = (o.y ?? 960), ax = o.ax ?? 0.5, ay = o.ay ?? 0.5;
  if (a > 0.02 && clip[1] > clip[0] && clip[3] > clip[2]) WRITTEN.push({ text, box: boxOf(x, y, w, h, ax, ay, o.z), whole: k >= 0.97 && gone <= 0.02 && a > 0.6, h, ink: t.ink, inLayer: stack.length > 1 });
  if (noType) return [w, h];
  const c = hex(o.color ?? INK, a), p = { ...place({ ...o, x, y: y + dy, ax, ay }, w, h) };
  let f = [0.5, 0.5, 1, 1], src = BLANK();
  if (o.fill) {
    src = tex(o.fill);
    const A = src.w / src.h, fit = Math.min(1, A / 0.5625) / (o.fillZoom ?? 1);
    f = [...(o.fillAt ?? [0.5, 0.5]), (0.5625 / A) * fit, fit];
  }
  paint("quad", { uTex: t, uFill: src, uCol: c, uClip: clip, uFit: f, uPlain: o.fill ? 2 : 1, uSoft: 0, uRes: [wide, high] }, p);
  return [w, h];
}
/** The same line, letter by letter: each(i, n) gives {dx, dy, rot, scale, a, rx, ry, z} of a letter, i counted in the reading direction. */
function spell(text, face, wt) {
  const rtl = RTL.test(text), all = [...text];
  return (LINES[`${text}|${face}|${wt}`] ??= (() => {
    const x = document.createElement("canvas").getContext("2d");
    x.font = `${wt} 400px "${face}"`;
    x.direction = rtl ? "rtl" : "ltr";
    x.textAlign = "left";
    const size = (s) => x.measureText(s), whole = size(text).width;
    const up = Math.max(...all.filter((g) => g.trim()).map((g) => size(g).actualBoundingBoxAscent)), down = Math.max(0, ...all.filter((g) => g.trim()).map((g) => size(g).actualBoundingBoxDescent));
    let at = 0;
    const glyphs = all.map((g, i) => {
      const next = size(text.slice(0, i + 1)).width, wid = next - at, mid = at + wid / 2, m = size(g);
      at = next;
      return { g, mid: rtl ? whole - mid : mid, ink: (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, wid, y: (m.actualBoundingBoxDescent - m.actualBoundingBoxAscent) / 2, h: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent };
    });
    const t = line(text, { face, weight: wt });
    return { whole, glyphs, up, down, ink: Math.min(1, (t.ink * t.w * t.h * (400 / t.px) ** 2) / (whole * (up + down))) };
  })());
}
function letters(text, o, each) {
  const face = o.face ?? FACE, wt = o.weight ?? HEAVIEST[face], c = spell(text, face, wt);
  const s = o.w ? o.w / c.whole : (o.size ?? 200) / 400, x = o.x ?? 540, y = o.y ?? 960, base = y + ((c.up - c.down) / 2) * s;
  let seen = 0, n = 0;
  for (const g of c.glyphs) if (g.g.trim()) n++;
  let i = 0;
  for (const g of c.glyphs) {
    if (!g.g.trim()) continue;
    const e = each(i++, n) ?? {}, a = (o.a ?? 1) * (e.a ?? 1), k = e.scale ?? 1;
    if (a > 0.9 && Math.abs(k - 1) < 0.15 && Math.abs(e.dx ?? 0) + Math.abs(e.dy ?? 0) < g.h * s * 0.12) seen++;
    if (a <= 0 || noType) continue;
    const t = line(g.g, { face, weight: wt }), z = (400 / t.px) * s * k;
    paint("quad", { uTex: t, uFill: BLANK(), uCol: hex(e.color ?? o.color ?? INK, a), uClip: [0, 1, 0, 1], uFit: [0.5, 0.5, 1, 1], uPlain: 1, uSoft: 0, uRes: [wide, high] }, { q: [x + (g.mid - c.whole / 2) * s + (e.dx ?? 0), base + g.y * s + (e.dy ?? 0), t.w * z, t.h * z], rot: (o.rot ?? 0) + (e.rot ?? 0), rx: e.rx ?? o.rx, ry: e.ry ?? o.ry, z: (o.z ?? 0) + (e.z ?? 0) });
  }
  if (seen || i) WRITTEN.push({ text, box: boxOf(x, y, c.whole * s, (c.up + c.down) * s, 0.5, 0.5, o.z), whole: seen === n, h: (c.up + c.down) * s, ink: c.ink, inLayer: stack.length > 1 });
}
/** A line of words along a circle whose middle is x, y: at the top of it, or (inside: true) along its bottom. each as in letters. */
function arc(text, o, each) {
  const face = o.face ?? FACE, wt = o.weight ?? HEAVIEST[face], c = spell(text, face, wt), r = o.r ?? 400, s = o.w ? o.w / c.whole : (o.size ?? 120) / 400, way = o.inside ? -1 : 1, x = o.x ?? 540, y = o.y ?? 960, wide1 = (c.up + c.down) * s, places = [];
  let i = 0, seen = 0, n = 0;
  for (const g of c.glyphs) if (g.g.trim()) n++;
  for (const g of c.glyphs) {
    if (!g.g.trim()) continue;
    const e = (each && each(i++, n)) ?? {}, a = (o.a ?? 1) * (e.a ?? 1), turn = (o.turn ?? 0) + (way * (g.mid - c.whole / 2) * s) / r, far = r - way * (g.y * s + (e.dy ?? 0)), at = [x + way * Math.sin(turn) * far, y - way * Math.cos(turn) * far];
    places.push(at);
    if (a > 0.9 && Math.abs((e.scale ?? 1) - 1) < 0.15 && Math.abs(e.dx ?? 0) + Math.abs(e.dy ?? 0) < g.h * s * 0.12) seen++;
    if (a <= 0 || noType) continue;
    const t = line(g.g, { face, weight: wt }), z = (400 / t.px) * s * (e.scale ?? 1);
    paint("quad", { uTex: t, uFill: BLANK(), uCol: hex(e.color ?? o.color ?? INK, a), uClip: [0, 1, 0, 1], uFit: [0.5, 0.5, 1, 1], uPlain: 1, uSoft: 0, uRes: [wide, high] }, { q: [at[0] + (e.dx ?? 0), at[1], t.w * z, t.h * z], rot: turn + (e.rot ?? 0), z: o.z, still: o.still });
  }
  if (!places.length) return;
  const xs = places.map((p) => p[0]), ys = places.map((p) => p[1]), l = Math.min(...xs) - wide1 / 2, u = Math.min(...ys) - wide1 / 2, w = Math.max(...xs) + wide1 / 2 - l, h = Math.max(...ys) + wide1 / 2 - u;
  WRITTEN.push({ text, box: boxOf(l, u, w, h, 0, 0, o.z), whole: seen === n, h: wide1, ink: Math.min(1, (c.ink * c.whole * s * wide1) / (w * h)), inLayer: stack.length > 1 });
}
const LINES = {};

// ==== Playing it ====================================================================================================

let FACE = "", INK = "#ffffff", HEAVIEST = {}, FILM = null, screenA, screenB;
/** The film says itself here, once: { seconds, track, from, sounds, setup(), draw(t) }. */
function reel(f) {
  if (FILM) throw new Error("reel() is called once");
  FILM = f;
}
/** The beats of the chosen music on the film's own clock (filled in before the film is read): beat(0) is the first one. */
let BEATS = { first: 0, step: 0.5, drop: null };
const beat = (n) => BEATS.first + n * BEATS.step;
const bar = (n) => beat(n * 4);
const drop = () => BEATS.drop;

const NEAR = {}, FRONT = {};
/** How near everything is, where somebody was marked in front: their depth is carried on a little beyond their outline, so that it moves as one, without steps and without a second edge. */
function frontDepth(name, mask) {
  const g = NEAR[name], c = (draw) => { const e = document.createElement("canvas"), x = ((e.width = g.w), (e.height = g.h), e.getContext("2d", { willReadFrequently: true })); draw(x); return e; }, px = (e) => e.getContext("2d").getImageData(0, 0, g.w, g.h).data;
  const m = c((x) => x.drawImage(mask, 0, 0, g.w, g.h)), md = px(m), both = c((x) => { const d = x.createImageData(g.w, g.h); for (let i = 0; i < d.data.length; i += 4) { const k = md[i] > 200 ? 1 : 0; d.data[i] = g.d[i] * k; d.data[i + 1] = 255 * k; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); });
  const soft = (r) => px(c((x) => { x.filter = `blur(${r}px)`; x.drawImage(both, 0, 0); })), near1 = soft(g.w * 0.012), far1 = soft(g.w * 0.05);
  return texture(c((x) => {
    const d = x.createImageData(g.w, g.h);
    for (let i = 0; i < d.data.length; i += 4) {
      const s = near1[i + 1] > 40 ? near1 : far1[i + 1] > 6 ? far1 : null, k = ease.soft(clamp((far1[i + 1] - 12) / 70)), v = s ? mix(g.d[i], (255 * s[i]) / s[i + 1], Math.max(k, near1[i + 1] > 40 ? 1 : 0)) : g.d[i];
      d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.min(255, v);
      d.data[i + 3] = 255;
    }
    x.putImageData(d, 0, 0);
  }));
}
async function boot(o) {
  canvas = document.getElementById("out");
  wide = canvas.width = Math.round((W * o.scale) / 2) * 2;
  high = canvas.height = Math.round((H * o.scale) / 2) * 2;
  gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false, alpha: false });
  if (!gl) throw new Error("no WebGL2 here");
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.getExtension("EXT_color_buffer_float");
  screenA = target(wide, high);
  HEAVIEST = o.faces;
  if (!FILM) throw new Error("the film never called reel({...})");
  FACE = FILM.face ?? o.face;
  INK = FILM.ink ?? "#ffffff";
  await Promise.all([...document.fonts].map((f) => f.load()));
  await document.fonts.ready;
  for (const [name, url, cut] of o.pictures) {
    const i = new Image();
    i.src = url;
    await i.decode();
    T[name] = texture(i, cut);
    if (name.startsWith(".depth ")) {
      const c = document.createElement("canvas"), x = ((c.width = i.naturalWidth), (c.height = i.naturalHeight), c.getContext("2d", { willReadFrequently: true }));
      x.drawImage(i, 0, 0);
      NEAR[name.slice(7)] = { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data };
    }
    if (name.startsWith(".front ")) FRONT[name.slice(7)] = i;
    if (!name.startsWith(".")) {
      T[name].w = i.naturalWidth;
      T[name].h = i.naturalHeight;
    }
  }
  for (const name of Object.keys(NEAR)) if (T[`.front ${name}`]) T[`~near ${name}`] = frontDepth(name, FRONT[name]);
  stack = [screenA];
  if (FILM.setup) await FILM.setup();
  const { seconds, track = "", from = 0, sounds = [] } = FILM;
  return { seconds, track, from, sounds: sounds.map(([t, id, gain = 1]) => [Number(t), String(id), Number(gain)]) };
}
const BYHAND = [];
/** Your own picture, drawn once in setup() with the 2D canvas: canvas2d("ticket", 800, 400, (x) => {...}). */
function canvas2d(name, w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  // Words written here are seen by nobody who checks the film: they are noted down.
  const x = c.getContext("2d"), says = [], put = x.fillText.bind(x);
  x.fillText = (s, ...at) => (says.push(String(s)), put(s, ...at));
  draw(x, w, h);
  T[name] = texture(c, true);
  T[name].says = says.reduce((a, s) => a + (a && (s.trim().length > 1 || a.endsWith(" ")) ? " " : "") + s, "").replace(/\s+/g, " ").trim();
}
function once(t, into) {
  now = t;
  stack = [into];
  gl.bindFramebuffer(gl.FRAMEBUFFER, into.f);
  gl.viewport(0, 0, wide, high);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  camera();
  WRITTEN = [];
  MADE = [];
  return FILM.draw(t) ?? {};
}
/** Draws one frame. What draw(t) gives back is the last pass over it. */
function frameAt(t, o = {}) {
  noType = !!o.bare;
  let r = once(t, screenA), from = screenA.t;
  const written = WRITTEN, made = MADE, same = () => MADE.length === made.length && MADE.every((m, i) => m[0] === made[i][0] && Math.abs(m[1] - made[i][1]) + Math.abs(m[2] - made[i][2]) < 0.2 && Math.abs(m[3] / made[i][3] - 1 || 0) < 0.3);
  // A fast move is drawn as an open shutter sees it: several moments laid over each other, never those before a cut.
  const open = o.quick ? 0 : clamp(r.shutter ?? 0, 0, 1.5);
  if (open > 0.02) {
    screenB ??= target(wide, high, true);
    const N = open > 0.3 ? 9 : 5, few = N > 5 ? 5 : 7, lay = (k) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, screenB.f);
      gl.viewport(0, 0, wide, high);
      if (!k) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      paint("sum", { uTex: screenA.t, uA: 1 / N }, { blend: "add" });
    };
    lay(0);
    for (let k = 1, last = t, cut = false; k < N; k++) {
      const at = Math.max(0, t - (open * k) / (N * 30));
      TAPS = [few, k * 2.1];
      if (!cut) {
        once(at, screenA);
        if (same()) last = at;
        else (cut = true), once(last, screenA);
      }
      lay(k);
    }
    TAPS = [22, 0];
    now = t;
    from = screenB.t;
    from.up = true;
  }
  const glow = open > 0.02 ? 0 : r.glow ?? 0;
  if (glow) {
    gl.bindTexture(gl.TEXTURE_2D, screenA.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else if (from === screenA.t) {
    gl.bindTexture(gl.TEXTURE_2D, screenA.t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, wide, high);
  const at = r.at ?? [0.5, 0.5];
  paint("post", { uTex: from, uZ: [...at, r.zoomBlur ?? 0, r.sideBlur ?? 0], uF: Math.round(t * 30), uGlow: glow, uFade: clamp(r.fade ?? 0), uSplit: r.split ?? 0, uTint: hex(r.flashColor ?? "#fff7ea"), uG: [r.contrast ?? 0.16, r.vignette ?? 0.18, r.grain ?? 0.04, clamp(r.flash ?? 0)] }, { blend: "none" });
  gl.finish();
  noType = false;
  return written;
}

/**
 * One moment, measured: what is written on it, how light it is in 9 by 16 places, and, where words stand whole, how much of
 * their ink is covered by something in front (hidden) and how much of what is seen hardly differs from what is behind (pale).
 */
function measure(t) {
  const t0 = performance.now(), written = frameAt(t, { quick: true }), n = wide * high * 4;
  const read = () => { const b = new Uint8Array(n); gl.readPixels(0, 0, wide, high, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
  const a = read(), ms = performance.now() - t0, still = written.filter((w) => w.whole), bare = still.length ? (frameAt(t, { quick: true, bare: true }), read()) : null;
  const L = (b, i) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(b[i]) + 0.7152 * f(b[i + 1]) + 0.0722 * f(b[i + 2]); };
  const light = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 9; x++) {
    let s = 0, c = 0;
    for (let j = Math.floor((y * high) / 16); j < ((y + 1) * high) / 16; j += 3) for (let i = Math.floor((x * wide) / 9); i < ((x + 1) * wide) / 9; i += 3) { const k = ((high - 1 - j) * wide + i) * 4; s += (a[k] * 3 + a[k + 1] * 6 + a[k + 2]) / 10; c++; }
    light.push(Math.round((s / c) * 10) / 10);
  }
  const seen = written.map((w) => {
    // A word that waits outside the screen, or has left it, is not standing there.
    const [l0, u0, r0, d0] = w.box, inside = (Math.max(0, Math.min(W, r0) - Math.max(0, l0)) * Math.max(0, Math.min(H, d0) - Math.max(0, u0))) / Math.max(1, (r0 - l0) * (d0 - u0));
    if (inside < 0.5) w.whole = false;
    const o = { text: w.text, whole: w.whole, h: Math.round(w.h), box: w.box.map(Math.round), inLayer: w.inLayer, hidden: null, pale: null, weak: 0 };
    if (!w.whole || w.inLayer) return o;
    const [x0, y0, x1, y1] = w.box.map((v) => (v * wide) / W), l = Math.max(0, Math.floor(x0)), r = Math.min(wide, Math.ceil(x1)), u = Math.max(0, Math.floor(y0)), d = Math.min(high, Math.ceil(y1));
    let ink = 0, pale = 0, all = 0;
    const n1 = clamp(w.text.replace(/\s/g, "").length, 1, 14), inks = new Array(n1).fill(0), pales = new Array(n1).fill(0);
    for (let j = u; j < d; j++) for (let i = l; i < r; i++) {
      const k = ((high - 1 - j) * wide + i) * 4;
      all++;
      if (Math.abs(a[k] - bare[k]) + Math.abs(a[k + 1] - bare[k + 1]) + Math.abs(a[k + 2] - bare[k + 2]) < 36) continue;
      const n2 = Math.min(n1 - 1, Math.floor(((i - l) * n1) / (r - l)));
      ink++;
      inks[n2]++;
      const p = L(a, k), q = L(bare, k);
      if ((Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05) < 2) pale++, pales[n2]++;
    }
    if (w.ink && all) o.hidden = Math.max(0, Math.round((1 - ink / (all * w.ink)) * 100) / 100);
    if (ink > 20) o.pale = Math.round((pale / ink) * 100) / 100;
    // One letter that drowns while the others stand: its share of the line.
    if (ink > 20) o.weak = Math.round((inks.filter((k, i) => k > (0.3 * ink) / n1 && pales[i] / k > 0.8).length / n1) * 100) / 100;
    return o;
  });
  return { t, seen, light, ms: Math.round(ms) };
}
