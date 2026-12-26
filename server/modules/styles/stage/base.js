// The stage of the studio's styles, in the browser that draws them. `P` is what one film is made of (../film.ts):
// { style, rtl, words, pics: [{src,w,h,cut,person}], c: colours, name, contact, logo: {src,w,h,dark}|null, icons }.
// A style is ST[key] = { init() -> seconds, draw(t) }; every picture of the film is a function of t alone.
const W = 1080, H = 1920, ST = {}, R = document.getElementById("r"), w = P.words, C = P.c, rtl = P.rtl, side = rtl ? "right" : "left", other = rtl ? "left" : "right";
const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), p = (t, a, b) => cl((t - a) / (b - a)), mix = (a, b, k) => a + (b - a) * k;
const eo = (x) => 1 - Math.pow(1 - x, 4), ei = (x) => x * x * x, io = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - Math.pow(-2 * x + 2, 4) / 2), sine = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);
const spring = (t, k = 9, v = 15) => (t <= 0 ? 0 : 1 - Math.exp(-k * t) * Math.cos(v * t));
const rnd = (s) => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const kf = (t, L, e = io) => { if (t <= L[0][0]) return L[0][1]; for (let i = 1; i < L.length; i++) if (t <= L[i][0]) return mix(L[i - 1][1], L[i][1], e((t - L[i - 1][0]) / (L[i][0] - L[i - 1][0]))); return L[L.length - 1][1]; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[x]);
/** How long words need to be read. */
const hold = (...s) => 0.6 + 0.27 * s.join(" ").split(/\s+/).filter(Boolean).length;
const el = (html, css = "", par = R) => { const d = document.createElement("div"); d.className = "a"; d.style.cssText = css; d.innerHTML = html; par.appendChild(d); return d; };
const T = (e, x = 0, y = 0, s = 1, r = 0) => (e.style.transform = `translate(${x}px,${y}px) rotate(${r}deg) scale(${s})`);
const O = (e, o) => (e.style.opacity = o), show = (e, on) => (e.style.display = on ? "" : "none");
const cv = (par = R) => { const c = document.createElement("canvas"); c.width = W; c.height = H; c.className = "a"; c.style.cssText = "left:0;top:0;width:1080px;height:1920px"; par.appendChild(c); return c; };
/** A picture so that it fits the box; `at` is where it stands in it (0.5 1 = on the floor). */
const img = (q, x, y, bw, bh, css = "", par = R, at = [0.5, 1]) => { const k = Math.min(bw / q.w, bh / q.h), iw = q.w * k, ih = q.h * k, i = new Image(); i.src = q.src; i.className = "a"; i.style.cssText = `left:${x + (bw - iw) * at[0]}px;top:${y + (bh - ih) * at[1]}px;width:${iw}px;height:${ih}px;${css}`; par.appendChild(i); return i; };
/** A picture that covers the box, what matters in it kept inside. */
const cover = (q, x, y, bw, bh, css = "", par = R) => el("", `left:${x}px;top:${y}px;width:${bw}px;height:${bh}px;background:url(${q.src}) 50% ${q.person ? 22 : 45}%/cover no-repeat;${css}`, par);
const pic = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

// ---- Words ----------------------------------------------------------------------------------------------------------
/** Words in a box: they shrink until they are inside it. `font`: "800 {} Rubik". */
const FITS = [];
function say(s, o, par = R) {
  const e = el(esc(s), `${o.css ?? ""};left:${o.x}px;top:${o.y}px;width:${o.w}px;color:${o.color};text-align:${o.align ?? "center"};text-wrap:balance;direction:${rtl ? "rtl" : "ltr"}`, par), max = o.h ?? o.size * (o.lh ?? 1.12) * (o.lines ?? 1) * 1.02;
  let size = o.size;
  const set = () => (e.style.font = o.font.replace("{}", `${size}px/${o.lh ?? 1.12}`));
  set();
  // The box may be turned small while it waits: what counts is how it is laid out.
  for (let i = 0; i < 60 && (e.offsetHeight > max || e.scrollWidth > o.w + 1); i++) (size *= 0.96), set();
  e.size = size;
  if (!o.free) FITS.push({ e, w: o.w, max, s });
  return e;
}
const M = document.createElement("canvas").getContext("2d");
function ink(text, font) { M.font = font.replace("{}", "400px"); M.direction = rtl ? "rtl" : "ltr"; M.textAlign = "center"; const m = M.measureText(text); return { l: -m.actualBoundingBoxLeft, r: m.actualBoundingBoxRight, t: -m.actualBoundingBoxAscent, b: m.actualBoundingBoxDescent }; }
/** A word whose ink fills a box. `wide`, `tall`: how far its letters may be pulled before it stays smaller than the box. */
function big(text, font, color, par = R, { wide = 1.25, tall = 3.4 } = {}) {
  text = String(text).trim();
  const e = el("", "left:0;top:0;width:0;height:0", par), k = ink(text, font);
  e.innerHTML = `<svg style="position:absolute;left:0;top:0;overflow:visible" width="1" height="1"><g><text style="font:${font.replace("{}", "400px").replace(/"/g, "'")};direction:${rtl ? "rtl" : "ltr"}" text-anchor="middle" fill="${color}">${esc(text)}</text></g></svg>`;
  const g = e.querySelector("g"), iw = k.r - k.l, ih = k.b - k.t;
  /** `a`: where the word stands when it is smaller than the box, across and down. */
  e.box = (x, y, bw, bh, a = [0.5, 0.5]) => { let sx = bw / iw, sy = bh / ih; const X = Math.min(sx, sy * wide), Y = Math.min(sy, sx * tall); g.setAttribute("transform", `translate(${x + (bw - iw * X) * a[0]},${y + (bh - ih * Y) * a[1]}) scale(${X},${Y}) translate(${-k.l},${-k.t})`); return ih * Y; };
  e.ink = (c) => e.querySelector("text").setAttribute("fill", c);
  return e;
}
/** A line whose words come up one after the other. */
function rising(s, o, par = R) {
  const e = say(s, o, par), W2 = String(s).trim().split(/\s+/);
  e.innerHTML = W2.map((x) => `<span style="display:inline-block">${esc(x)}</span>`).join(" ");
  e.up = (u, step = 0.13) => [...e.children].forEach((c, i) => { const k = u - i * step; c.style.opacity = cl(k / 0.1); c.style.transform = `translateY(${(1 - eo(cl(k / 0.34))) * 0.42}em)`; });
  e.last = 0.13 * W2.length;
  return e;
}
/** One of the drawn signs (24 by 24), by strokes that can be drawn on. */
function sign(name, x, y, size, color, stroke, par = R) {
  const e = el(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" style="overflow:visible;display:block">${P.icons[name] ?? P.icons.star}</svg>`, `left:${x}px;top:${y}px;width:${size}px;height:${size}px`, par);
  const L = [...e.querySelectorAll("path,circle,rect,line,polyline,polygon,ellipse")].map((q) => ({ q, n: q.getTotalLength() }));
  e.lines = L;
  e.on = (k) => L.forEach(({ q, n }, i) => { const u = eo(cl(k * (1 + 0.35 * (L.length - 1)) - 0.35 * i)); q.style.strokeDasharray = `${n + 1}`; q.style.strokeDashoffset = (n + 1) * (1 - u); q.style.opacity = u > 0.001 ? 1 : 0; });
  return e;
}

/** What this is, for whoever sees the business for the first time: it stands there from the first picture on, because most people are gone after three seconds. `on`: the ground under it, when it lies over a picture. */
const who = (o, par = R) => {
  const e = say(w.who, { x: 80, w: 920, h: 96, size: 60, lh: 1.3, css: "z-index:3500", ...o, ...(o.on ? { free: 1 } : {}) }, par);
  if (o.on) e.innerHTML = `<span style="display:inline-block;background:${o.on};padding:4px 34px 10px;border-radius:${o.round ?? 14}px">${esc(w.who)}</span>`;
  for (let z = e.size; o.on && (e.offsetHeight > 112 || e.scrollWidth > 921) && z > 30; ) e.style.font = o.font.replace("{}", `${(z *= 0.95)}px/1.3`);
  return e;
};

// ---- Grain of film and of paper ---------------------------------------------------------------------------------------
function grain(n = 512, a = 255) { const c = document.createElement("canvas"); c.width = c.height = n; const x = c.getContext("2d"), d = x.createImageData(n, n); for (let i = 0; i < n * n; i++) { const v = rnd(i * 1.37 + 0.5) * 255; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = a; } x.putImageData(d, 0, 0); return c; }
let G;
const grainOver = (o = 0.12, mode = "overlay", par = R) => { const e = el("", `inset:-256px;opacity:${o};mix-blend-mode:${mode};background:url(${(G = G || grain()).toDataURL()})`, par); e.tick = (t) => { const f = Math.floor(t * 24); e.style.transform = `translate(${(rnd(f) * 250) | 0}px,${(rnd(f + 9) * 250) | 0}px)`; }; return e; };

// ---- How every film ends ------------------------------------------------------------------------------------------------
/** The last picture: who it is, what to do, where. `o`: { grounds: [[ground, ink, second ink]..], font, small, how }. The first ground is the style's own; another is taken when their logo needs it. */
function ending(o) {
  const L = P.logo, light = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.3 * r + 0.59 * g + 0.11 * b; };
  const ground = (L && o.grounds.find(([g]) => (L.dark ? light(g) > 0.72 : light(g) < 0.32))) || o.grounds[0], logo = L && (L.dark ? light(ground[0]) > 0.72 : light(ground[0]) < 0.32);
  // Small words need more than a name does.
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; }, far = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const small = [ground[1], ground[2] ?? ground[1], "#ffffff", "#141414"].find((c) => far(c, ground[0]) >= 4.5) ?? "#141414";
  const e = el("", `inset:0;background:${ground[0]};overflow:hidden;z-index:4000`), mid = o.y ?? 640;
  const name = logo ? img(L, 190, mid - 80, 700, 380, "", e, [0.5, 1]) : say(P.name, { x: 80, y: mid - 20, w: 920, size: o.size ?? 170, h: 340, lh: 1, lines: 2, font: o.font, color: ground[1] }, e);
  if (!logo) name.style.top = `${mid + 310 - name.offsetHeight}px`;
  const act = w.end ? say(w.end, { x: 110, y: mid + 370, w: 860, size: 66, lh: 1.25, lines: 2, font: o.small, color: small }, e) : null;
  const where = P.contact ? el(`<bdi dir="ltr">${esc(P.contact)}</bdi>`, `left:60px;width:960px;top:${mid + 370 + (act ? act.offsetHeight + 34 : 0)}px;text-align:center;font:${o.small.replace("{}", `${P.contact.length > 22 ? 50 : 66}px/1.2`)};color:${small}`, e) : null;
  const how = o.how ?? "cut";
  e.at = (u) => {
    show(e, u >= 0);
    if (u < 0) return;
    const k = how === "steps" ? Math.floor(u * 8) / 8 : u;
    if (how === "rise") e.style.clipPath = k < 0.5 ? `inset(${(1 - io(cl(k / 0.5))) * 100}% 0 0 0)` : "none";
    if (how === "iris") e.style.clipPath = k > 0.55 ? "none" : `circle(${io(cl(k / 0.55)) * 1700}px at ${o.from?.[0] ?? 540}px ${o.from?.[1] ?? 960}px)`;
    if (how === "fade") O(e, sine(cl(k / 0.6)));
    const d = how === "cut" || how === "steps" ? 0 : 0.28;
    [name, act, where].filter(Boolean).forEach((x, i) => { const v = k - d - i * 0.16; O(x, cl(v / 0.14)); T(x, 0, (1 - eo(cl(v / 0.45))) * 46); });
  };
  /** Long enough to be read, and a little more. */
  e.long = 1.15 + hold(P.name, w.end ?? "", P.contact ?? "");
  return e;
}

// ---- The page -------------------------------------------------------------------------------------------------------------
async function boot() {
  await Promise.all([...document.fonts].map((f) => f.load().catch(() => 0)));
  const s = ST[P.style];
  window.D = await s.init();
  // A style that moves in steps is drawn once for each of them.
  window.FPS = s.fps ?? 30;
  await Promise.all([...document.images].map((i) => i.decode().catch(() => (window.lost = 1))));
  window.draw = (t) => s.draw(t);
  draw(0);
  window.ready = 1;
}
/** Words that do not stand whole where they should. */
window.spilled = () => FITS.filter(({ e, w, max }) => (e.offsetHeight > max + 2 || e.scrollWidth > w + 2) && e.offsetHeight).map((f) => f.s);
