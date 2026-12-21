// The studio's cinema compositor (phase 6C), in the page: a scene drawn in 2D (the "plate") goes
// through one WebGL2 pass that makes it a camera at water level: everything below the surface is
// refracted, tinted by depth and lit by moving caustics and light rays; the surface is a live line
// with small waves and the ripples the scene starts, with the silvery underside of the surface
// just below it; then a vignette and grain. Deterministic: the picture depends only on the time it
// is given. All code here is the studio's own.
(function () {
  const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.,1.); }`;

  const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D plate;
uniform sampler2D over;
uniform vec2 res;
uniform float t, waterY, caustic, depthTint, grain, vignette, swell, rays, refract;
uniform vec4 rip[16];
uniform int nrip;
uniform vec3 deep, shallow, causticCol;
float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
vec2 hash2(vec2 p){ p = vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
// The surface, as an offset of the water line (y grows downwards, in frame heights).
float surf(float x){
  float h = swell*(0.0040*sin(x*8.0+t*1.6) + 0.0022*sin(x*21.0-t*2.4) + 0.0011*sin(x*53.0+t*3.3));
  for (int i=0;i<16;i++){
    if (i>=nrip) break;
    vec4 r = rip[i]; float dt = t-r.y; if (dt<0.) continue;
    float d = abs(x-r.x)*res.x/res.y; float front = d - r.w*dt;
    h -= r.z*exp(-dt*1.4)*exp(-front*front*140.)*cos(front*70.);
  }
  return h;
}
// Caustics: the edges of moving cells (Worley F2-F1), bent by a slow warp, two layers.
float cells(vec2 p, float speed){
  vec2 i = floor(p), f = fract(p);
  float f1 = 8., f2 = 8.;
  for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++){
    vec2 g = vec2(float(x),float(y)); vec2 h = hash2(i+g);
    vec2 pt = g + 0.5 + 0.42*sin(t*speed + 6.2831*h);
    float d = length(pt - f);
    if (d < f1){ f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return f2 - f1;
}
float caus(vec2 p){
  vec2 w = vec2(fbm(p*1.3+vec2(t*0.10,0.)), fbm(p*1.3+vec2(4.1,-t*0.09)))-0.5;
  vec2 q = p*3.4 + w*0.9;
  float a = 1.0 - smoothstep(0.0, 0.16, cells(q, 0.9));
  float b = 1.0 - smoothstep(0.0, 0.22, cells(q*1.7+vec2(3.3,1.1), 1.2));
  return pow(a*0.75 + b*0.45, 1.6);
}
void main(){
  vec2 st = uv;
  float aspect = res.y/res.x;
  float wl = waterY + surf(st.x);
  vec3 col;
  if (st.y < wl) {
    col = texture(plate, st).rgb;
  } else {
    float depth = st.y - wl;
    vec2 d = vec2(fbm(st*vec2(5.,9.)+vec2(t*0.35,0.))-0.5, fbm(st*vec2(7.,6.)+vec2(3.,-t*0.3))-0.5);
    vec2 rs = clamp(st + d*vec2(0.014,0.010)*refract, vec2(0.), vec2(1.));
    col = texture(plate, rs).rgb;
    vec3 tint = mix(shallow, deep, clamp(depth*1.3,0.,1.));
    col = mix(col, col*tint*1.7, depthTint);
    col = mix(col, tint, clamp(depth*0.45,0.,0.5)*depthTint);
    float c = caus(vec2(st.x, (st.y-waterY)*aspect)*0.9);
    col += causticCol*c*caustic*(0.25+0.75*exp(-depth*2.4));
    float band = exp(-depth*res.y/38.0);
    col = mix(col, vec3(.72,.9,.92), band*0.35*(0.7+0.3*fbm(vec2(st.x*40., t))));
    float ray = fbm(vec2(st.x*6.0 - st.y*1.8, t*0.12));
    col += causticCol*rays*smoothstep(.52,.92,ray)*exp(-depth*2.2);
  }
  float e = (st.y - wl)*res.y;
  col += vec3(1.)*0.6*exp(-e*e/5.0);
  col += vec3(.75,.95,1.)*0.22*exp(-max(e,0.)/16.0)*step(0.,e);
  vec2 v = st-0.5; col *= 1.0 - vignette*dot(v,v)*1.5;
  vec4 ov = texture(over, st); col = mix(col, ov.rgb/max(ov.a,1e-4), ov.a);
  col += (hash(st*res + fract(t*61.7))-0.5)*grain;
  o = vec4(clamp(col,0.,1.),1);
}`;

  function Water(out, plate, overlay) {
    const gl = out.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error("no webgl2");
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    gl.useProgram(pr);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const tex2 = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex2);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.activeTexture(gl.TEXTURE0);
    const U = (n) => gl.getUniformLocation(pr, n);
    gl.uniform1i(U("plate"), 0);
    gl.uniform1i(U("over"), 1);
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    this.draw = (s) => {
      gl.viewport(0, 0, out.width, out.height);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, plate);
      // The overlay (type that must stay crisp, over the water's effects): premultiplied by the canvas.
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, tex2);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, overlay);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform2f(U("res"), out.width, out.height);
      gl.uniform1f(U("t"), s.t);
      gl.uniform1f(U("waterY"), s.waterY);
      gl.uniform1f(U("caustic"), s.caustic ?? 0.5);
      gl.uniform1f(U("depthTint"), s.depthTint ?? 0.8);
      gl.uniform1f(U("grain"), s.grain ?? 0.035);
      gl.uniform1f(U("vignette"), s.vignette ?? 0.55);
      gl.uniform1f(U("swell"), s.swell ?? 1);
      gl.uniform1f(U("rays"), s.rays ?? 0.1);
      gl.uniform1f(U("refract"), s.refract ?? 1);
      gl.uniform3fv(U("deep"), hex(s.deep ?? "#0a3346"));
      gl.uniform3fv(U("shallow"), hex(s.shallow ?? "#7fd3d6"));
      gl.uniform3fv(U("causticCol"), hex(s.causticCol ?? "#d8fbf6"));
      const r = (s.ripples ?? []).slice(-16);
      const flat = new Float32Array(64);
      r.forEach((x, i) => flat.set([x.x, x.t0, x.amp ?? 0.006, x.speed ?? 0.35], i * 4));
      gl.uniform4fv(U("rip"), flat);
      gl.uniform1i(U("nrip"), r.length);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
  }

  // A seeded random generator, so every frame is the same every time.
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Points inside the ink of a text, for particles that build or break a word.
  function glyphPoints(text, font, x, y, step, seed) {
    const c = document.createElement("canvas");
    c.width = 1080;
    c.height = 1920;
    const g = c.getContext("2d");
    g.font = font;
    g.direction = "rtl";
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.fillText(text, x, y);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const pts = [];
    const r = rng(seed);
    for (let j = 0; j < c.height; j += step)
      for (let i = 0; i < c.width; i += step) {
        const jx = Math.min(c.width - 1, Math.max(0, Math.round(i + (r() - 0.5) * step * 0.8)));
        const jy = Math.min(c.height - 1, Math.max(0, Math.round(j + (r() - 0.5) * step * 0.8)));
        if (d[(jy * c.width + jx) * 4 + 3] > 128) pts.push([jx, jy]);
      }
    return pts;
  }

  window.Cinema = { Water, rng, glyphPoints };
})();
