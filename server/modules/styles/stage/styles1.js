// 1. One shape: a single circle goes through the whole film and becomes what each sentence is about.
{ let S = [], c, end, tE, sub; const F = "800 {} Rubik", L = "300 {} Rubik";
ST.circle = { init() {
  const [dark, light, spot] = C, q = P.pics[0]; let at = 0;
  for (const [i, k] of ["a", "b", "c"].entries()) {
    const on = i % 2 ? light : dark, inkc = i % 2 ? dark : light, s = el("", `inset:0;background:${on};overflow:hidden`), o = { x: 80, w: 920, color: inkc, align: side };
    const small = rising(w[k + "1"], { ...o, y: 330, size: 100, h: 230, lines: 2, font: L }, s), key = rising(w[k + "2"], { ...o, y: 0, size: 230, h: 460, lh: 0.98, lines: 2, font: F }, s);
    key.style.top = `${330 + small.offsetHeight + 14}px`;
    const long = hold(w[k + "1"], w[k + "2"]) + 0.75;
    who({ y: 208, color: inkc, align: side, size: 62, font: "500 {} Rubik" }, s);
    S.push({ s, small, key, at, long, cy: Math.min(1230, Math.max(1050, 330 + small.offsetHeight + key.offsetHeight + 400)) });
    at += long;
  }
  c = el("", `left:0;top:0;width:100px;height:100px;border-radius:50%;background:${spot};z-index:5`);
  const X = rtl ? 330 : 750; S[0].c = [540, S[0].cy, 640]; S[1].c = [q ? 540 : X, S[1].cy, q ? 800 : 700]; S[2].c = [rtl ? 390 : 690, S[2].cy, 620];
  S.forEach((o, i) => { if (i === 1 && q) return; const n = o.c[2] * 0.52; o.sign = sign(w["i" + (i + 1)], o.c[0] - n / 2, o.c[1] - n / 2, n, dark, 1.7, o.s); o.sign.style.zIndex = 9; });
  // Whoever or whatever it is about, in black and white in front of the circle.
  if (q) { sub = q.cut ? img(q, 60, Math.max(800, S[1].cy - 380), 960, 1920 - Math.max(800, S[1].cy - 380), "filter:grayscale(1) contrast(1.12);z-index:8;transform-origin:50% 100%", S[1].s) : cover(q, 170, S[1].cy - 370, 740, 740, "border-radius:50%;filter:grayscale(1) contrast(1.1);z-index:8", S[1].s); }
  tE = at; end = ending({ grounds: [[spot, dark], [light, dark, dark], [dark, light, light]], font: F, small: "500 {} Rubik", how: "iris", from: [S[2].c[0], S[2].c[1]] });
  // The circle stands over the grounds and under what is drawn on it.
  S.forEach((o) => (o.dot = o.s.insertBefore(c.cloneNode(), o.s.firstChild)));
  c.remove();
  return tE + end.long;
}, draw(t) {
  let n = 0; S.forEach((o, i) => (t >= o.at ? (n = i) : 0));
  S.forEach((o, i) => show(o.s, i === n && t < tE + 0.6));
  const o = S[n], u = t - o.at, was = n ? S[n - 1].c : [540, o.cy, 0], k = n ? io(cl(u / 0.55)) : spring(u, 8, 11), [x, y, d] = o.c.map((v, i) => mix(was[i], v, k)), b = d * (1 + 0.012 * Math.sin(t * 2.4));
  o.dot.style.width = o.dot.style.height = `${b}px`; T(o.dot, x - b / 2, y - b / 2);
  o.small.up(u - 0.12); o.key.up(u - 0.12 - o.small.last);
  if (o.sign) { o.sign.on(p(u, 0.35, 1.15)); T(o.sign, 0, Math.sin(t * 2.4) * 6, 1, Math.sin(t * 1.9) * 2.2); }
  if (n === 1 && sub) T(sub, 0, mix(260, 0, eo(cl(u / 0.7))), mix(1.12, 1, eo(cl(u / 0.7))) + 0.012 * u);
  end.at(t - tE);
} }; }

// 2. Behind whoever speaks: words as tall as the wall, and the person in front of them.
{ let B = [], me, cap, is, end, tE; const F = "700 {} Karantina";
ST.behind = { init() {
  let at = 0;
  for (const i of [0, 1, 2]) { const word = w["w" + (i + 1)], s = el("", `inset:0;background:${C[i * 2]};overflow:hidden`); B.push({ s, b: big(word, F, C[i * 2 + 1], s), at }); at += Math.max(1, hold(word)) + (i === 2 ? 1.5 : 0); }
  const q = P.pics[0]; me = img(q, -60, 640, 1200, 1280, "transform-origin:50% 100%;filter:contrast(1.05) saturate(1.05)", R);
  is = who({ y: 1330, on: "#fff", color: "#141414", size: 66, font: "800 {} Heebo" });
  cap = el("", "inset:0"); const a = say(w.cap1, { x: 90, y: 1290, w: 900, size: 58, h: 76, font: "500 {} Heebo", color: "#fff" }, cap), b = say(w.cap2, { x: 90, y: 1366, w: 900, size: 64, h: 84, font: "800 {} Heebo", color: "#fff" }, cap);
  const sh = el("", "left:0;top:1090px;width:1080px;height:830px;background:linear-gradient(transparent,rgba(0,0,0,.62) 34%,rgba(0,0,0,.72))", cap); cap.prepend(sh);
  tE = at; end = ending({ grounds: [[C[0], C[1]], ["#ffffff", "#141414", "#141414"], ["#141414", "#ffffff", "#ffffff"]], font: F, small: "500 {} Heebo", size: 260, how: "rise" });
  return tE + end.long;
}, draw(t) {
  let last = 0;
  for (const [i, { s, b, at }] of B.entries()) { const u = t - at; show(s, u >= 0); if (u >= 0) last = at; const k = eo(cl(u / 0.5)), grow = i === 2 ? 40 * sine(p(u, 0.4, 2.6)) : 14 * cl(u); b.box(40, mix(1500, 185, k), 1000, mix(300, 930 + grow, k), [0.5, 0]); }
  const u = t - last; T(me, 0, 0, 1 + 0.045 * Math.exp(-7 * u) + 0.011 * t, -0.4 + 0.8 * Math.sin(t * 1.2));
  const v = t - B[2].at - 0.8; O(cap, cl(v / 0.25)); show(is, v < 0); T(cap, 0, mix(40, 0, eo(cl(v / 0.5))));
  end.at(t - tE);
} }; }

// 3. Cut paper: everything is torn, laid down and never quite still.
{ let L = [], bg, is, gr, end, tE, tW;
const paper = (d) => `drop-shadow(${d}px 0 0 #fff) drop-shadow(-${d}px 0 0 #fff) drop-shadow(0 ${d}px 0 #fff) drop-shadow(0 -${d}px 0 #fff) drop-shadow(8px 14px 8px rgba(0,10,40,.45))`;
const edge = (W2, H2, s, o, k) => { const Q = [], n = 13; for (let x = 0; x <= W2; x += n) Q.push([x, rnd(s + x * 1.7 + k) * o]); for (let y = 0; y <= H2; y += n) Q.push([W2 - rnd(s + y + k + 3) * o, y]); for (let x = W2; x >= 0; x -= n) Q.push([x, H2 - rnd(s + x * 2.1 + k + 7) * o]); for (let y = H2; y >= 0; y -= n) Q.push([rnd(s + y * 1.3 + k + 5) * o, y]); return Q.map((q) => q.map((v) => v.toFixed(1)).join()).join(" "); };
const torn = (W2, H2, s, c) => `<svg style="position:absolute;left:0;top:0;filter:drop-shadow(6px 12px 7px rgba(0,10,40,.42))" width="${W2}" height="${H2}"><polygon points="${edge(W2, H2, s, 13, 1)}" fill="#fff"/><g transform="translate(9 9) scale(${(W2 - 18) / W2} ${(H2 - 18) / H2})"><polygon points="${edge(W2, H2, s, 16, 40)}" fill="${c}"/></g></svg>`;
const lay = (e, at, r, o = {}) => L.push({ e, at, r, s0: 1, ...o });
const strip = (txt, bw, bh, x, y, c, inkc, fs, r, at, seed) => { const e = el(torn(bw, bh, seed, c), `left:${x}px;top:${y}px;width:${bw}px;height:${bh}px`), t = say(txt, { x: 44, y: 0, w: bw - 88, size: fs, h: bh - 30, lh: 1.05, lines: 2, font: "400 {} 'Suez One'", color: inkc }, e); t.style.top = `${(bh - t.offsetHeight) / 2}px`; lay(e, at, r, { s0: 1.35 }); };
/** Cut out along its edge, or, when it is a whole photograph, torn around. */
const cut = (q, x, y, b, r, at, d, round) => {
  if (q.cut) return lay(img(q, x, y, b, b, `filter:${paper(d)}`, R, [0.5, 0.5]), at, r, { s0: 1.4, spin: round });
  const k = b / Math.max(q.w, q.h), bw = Math.round(q.w * k), bh = Math.round(q.h * k), e = el(torn(bw, bh, x + y, "#ddd"), `left:${x + (b - bw) / 2}px;top:${y + (b - bh) / 2}px;width:${bw}px;height:${bh}px`), i = cover(q, 0, 0, bw, bh, `clip-path:polygon(${edge(bw, bh, x + y, 16, 40).split(" ").map((v) => v.split(",").map((n, j) => `${(((+n * ((j ? bh : bw) - 22)) / (j ? bh : bw) + 11)).toFixed(1)}px`).join(" ")).join()})`, e);
  lay(e, at, r, { s0: 1.4 });
};
ST.collage = { fps: 8, init() {
  bg = el("", `left:-60px;top:-60px;width:1200px;height:2040px;background:${C[0]}`); el("", "inset:0;opacity:.5;background:radial-gradient(60% 40% at 20% 12%,rgba(255,255,255,.22),transparent),radial-gradient(70% 50% at 90% 80%,rgba(0,0,0,.3),transparent)", bg);
  lay(el(torn(1200, 860, 5, C[4]), "left:-60px;top:1160px;width:1200px;height:860px"), 0, -3);
  lay(el(torn(620, 900, 9, C[1]), `left:${rtl ? 540 : -80}px;top:100px;width:620px;height:900px`), 0.25, rtl ? 5 : -5);
  const [main, ...more] = P.pics, two = 0.95 + hold(w.w1);
  // The large one, then the small ones around it, each on its own beat.
  if (main) cut(main, 110, 490, 860, main.cut ? 0 : -2, 0.5, 8, 0);
  strip(w.w1, 860, 250, 60, 215, C[2], C[3], 170, -4, 0.95, 21);
  const spots = [[770, 420, 280, 16], [20, 1130, 330, -13], [780, 1090, 320, 9], [-50, 830, 250, 24]];
  more.slice(0, 4).forEach((q, i) => cut(q, ...spots[i].slice(0, 3), spots[i][3], 1.35 + i * 0.17, 6));
  tW = two; is = who({ y: 1405, on: "#fff", round: 0, color: C[5], size: 80, font: "400 {} 'Suez One'" });
  if (w.w2) strip(w.w2, 940, 240, 80, 1330, "#ffffff", C[5], 136, 3, two, 33);
  tE = two + hold(w.w2 ?? "") + 1.1; gr = grainOver(0.16, "multiply");
  end = ending({ grounds: [[C[2], C[3]], [C[4], "#1b1b1b", "#1b1b1b"], ["#1b1b1b", "#ffffff", "#ffffff"]], font: "400 {} 'Suez One'", small: "400 {} 'Suez One'", how: "steps" });
  return tE + end.long;
}, draw(t) {
  const f = Math.floor(t * 8), q = f / 8;
  for (const [i, o] of L.entries()) { const u = q - o.at, j = u > 0.3 ? 1 : 0; o.e.style.visibility = u >= -0.001 ? "visible" : "hidden"; T(o.e, (rnd(f * 3 + i) - 0.5) * 5 * j, (rnd(f * 5 + i) - 0.5) * 5 * j, u < 0.12 ? o.s0 : u < 0.25 ? 0.97 : 1, o.r + (rnd(f + i * 7) - 0.5) * 1.6 + (u < 0.12 ? 6 : 0)); }
  bg.style.transform = `translate(${(rnd(f) - 0.5) * 4}px,0)`; gr.tick(q / 3); show(is, q < tW); end.at(q - tE);
} }; }

// 4. Crayon over a photograph.
{ let back, front, ph, gm, end, tE, ti, sg, fs = {};
const jit = (Q, s, a) => Q.map(([x, y], i) => [x + (rnd(s + i * 3) - 0.5) * a, y + (rnd(s + i * 3 + 1) - 0.5) * a]);
function line(x, Q, k, wd, c, s, a = 7) { if (k <= 0) return; Q = jit(Q, s, a); let len = 0; const D = Q.map((q, i) => (i ? (len += Math.hypot(q[0] - Q[i - 1][0], q[1] - Q[i - 1][1])) : 0)), stop = len * k; x.strokeStyle = c; x.lineCap = x.lineJoin = "round"; for (const o of [0, 1, 2]) { x.lineWidth = wd * [1, 0.55, 0.4][o]; x.beginPath(); const dx = (rnd(s + o) - 0.5) * wd * 0.5, dy = (rnd(s + o + 5) - 0.5) * wd * 0.5; x.moveTo(Q[0][0] + dx, Q[0][1] + dy); for (let i = 1; i < Q.length; i++) { if (D[i] <= stop) x.lineTo(Q[i][0] + dx, Q[i][1] + dy); else { const u = (stop - D[i - 1]) / (D[i] - D[i - 1] || 1); x.lineTo(mix(Q[i - 1][0], Q[i][0], u) + dx, mix(Q[i - 1][1], Q[i][1], u) + dy); break; } } x.stroke(); } }
const arc = (cx, cy, rx, ry, a, b, n = 26) => Array.from({ length: n + 1 }, (_, i) => { const q = a + ((b - a) * i) / n; return [cx + rx * Math.cos(q), cy + ry * Math.sin(q)]; });
const patch = (x0, x1, y0, n, step) => Array.from({ length: n }, (_, i) => [i % 2 ? x1 : x0, y0 + i * step]);
const FC = (n) => `400 ${n}px "Gveret Levin"`;
function hand(x, s, cx, cy, size, c, k, seed, r = 0) { x.save(); x.translate(cx + (rnd(seed) - 0.5) * 4, cy + (rnd(seed + 1) - 0.5) * 4); x.rotate(r + (rnd(seed + 2) - 0.5) * 0.008); x.font = FC(size); x.direction = rtl ? "rtl" : "ltr"; x.textAlign = "center"; const wd = x.measureText(s).width, full = wd + 60; x.beginPath(); x.rect(rtl ? full / 2 - full * k : -full / 2, -size * 1.3, full * k, size * 2.2); x.clip(); x.fillStyle = x.strokeStyle = c; x.lineWidth = size * 0.055; x.lineJoin = "round"; x.strokeText(s, 0, 0); x.fillText(s, 0, 0); x.restore(); return wd; }
const fit = (s, most, size) => { M.font = FC(100); return Math.min(size, (most / M.measureText(s).width) * 100); };
/** A drawn sign as points, for the crayon to go over. */
const points = (name, cx, cy, size) => { const e = sign(name, 0, 0, 24, "#000", 1), k = size / 24, out = e.lines.map(({ q, n }) => Array.from({ length: Math.max(3, Math.ceil((n * k) / 18)) }, (_, i) => { const o = q.getPointAtLength((n * i) / (Math.max(3, Math.ceil((n * k) / 18)) - 1)); return [cx + (o.x - 12) * k, cy + (o.y - 12) * k]; })); e.remove(); return out; };
ST.crayon = { fps: 8, init() {
  el("", `inset:0;background:${C[0]}`); back = cv(); const q = P.pics[0];
  ph = q.cut ? img(q, 40, 700, 1000, 1220) : el("", "left:130px;top:800px;width:820px;height:1040px");
  if (!q.cut) { ph.style.cssText += ";background:#fff;padding:0;box-shadow:0 18px 40px rgba(60,40,10,.28)"; cover(q, 26, 26, 768, 988, "", ph); }
  front = cv(); gm = grain(1080); const x = gm.getContext("2d"), d = x.getImageData(0, 0, 1080, 1080);
  for (let i = 0; i < d.data.length; i += 4) { const n = i / 4, X = n % 1080, Y = (n / 1080) | 0, v = d.data[i] * 0.6 + 120 * (0.5 + 0.5 * Math.sin(X * 0.9 + Math.sin(Y * 0.31) * 2)) * (0.5 + 0.5 * Math.sin(Y * 0.83 + Math.sin(X * 0.27) * 2)); d.data[i + 3] = v > 62 ? 245 : 35; }
  x.putImageData(d, 0, 0); grainOver(0.1, "multiply"); who({ x: rtl ? 330 : 60, y: 190, w: 690, h: 150, lines: 2, lh: 1.1, size: 66, align: side, color: C[5], font: "400 {} 'Gveret Levin'" });
  fs = { no: fit(w.no, 860, 150), yes: fit(w.yes, 960, 190), last: fit(w.last, 620, 200) }; M.font = FC(fs.no); fs.noW = M.measureText(w.no).width; M.font = FC(fs.last); fs.lastW = M.measureText(w.last).width;
  sg = points(w.i1, rtl ? 170 : 910, 1430, 170);
  const read = 1.15 + hold(w.no) * 0.75; ti = { x: read, y: read + 0.4, l: read + 0.95 + hold(w.yes) * 0.7 }; tE = ti.l + hold(w.last) + 1.3;
  end = ending({ grounds: [[C[1], C[5]], ["#ffffff", C[5], C[5]], [C[5], "#ffffff", "#ffffff"]], font: "400 {} 'Gveret Levin'", small: "400 {} 'Gveret Levin'", how: "steps" });
  return tE + end.long;
}, draw(t) {
  const f = Math.floor(t * 8), q = f / 8, [, Y, A, B, N, K] = C, sun = rtl ? 160 : 940, sy = rtl ? 235 : 175;
  for (const [c, top] of [[back, 0], [front, 1]]) {
    const x = c.getContext("2d"); x.globalCompositeOperation = "source-over"; x.clearRect(0, 0, W, H);
    if (!top) { line(x, patch(40, 1040, 600, 34, 38), p(q, 0, 0.7), 46, Y, f, 10); line(x, arc(sun, sy, 74, 74, -1.6, 4.9), p(q, 0.8, 1.1), 18, A, f + 3); for (let i = 0; i < 9; i++) { const a = i * 0.7; line(x, [[sun + 100 * Math.cos(a), sy + 100 * Math.sin(a)], [sun + 138 * Math.cos(a), sy + 138 * Math.sin(a)]], p(q, 1.1 + i * 0.03, 1.25 + i * 0.03), 15, A, f + i); } }
    else {
      hand(x, w.no, 540, 470, fs.no, K, p(q, 0.45, 1.05), f, -0.03);
      const l = 540 - fs.noW / 2 - 24, r = 540 + fs.noW / 2 + 24, y = 470 - fs.no * 0.3;
      line(x, [[r, y + 14], [mix(l, r, 0.62), y - 14], [mix(l, r, 0.33), y + 16], [l, y - 10]], p(q, ti.x, ti.x + 0.22), 25, A, f + 7, 9); line(x, [[l + 10, y + 34], [540, y + 12], [r, y - 26]], p(q, ti.x + 0.22, ti.x + 0.4), 22, A, f + 9, 9);
      hand(x, w.yes, 540, 670, fs.yes, B, p(q, ti.y, ti.y + 0.55), f + 4, 0.025);
      const lx = rtl ? 1000 - fs.lastW / 2 : 80 + fs.lastW / 2; line(x, patch(lx - fs.lastW / 2 - 50, lx + fs.lastW / 2 + 50, 1500 - fs.last * 0.95, 8, fs.last * 0.19), p(q, ti.l - 0.3, ti.l + 0.05), fs.last * 0.27, B, f + 21, 9);
      hand(x, w.last, lx, 1500, fs.last, "#fff", p(q, ti.l, ti.l + 0.45), f + 6, rtl ? 0.05 : -0.05);
      sg.forEach((Q, i) => line(x, Q, p(q, ti.l + 0.35 + i * 0.12, ti.l + 0.75 + i * 0.12), 19, A, f + 11 + i, 5));
      line(x, [[20, 1770], [220, 1757], [450, 1775], [700, 1755], [1060, 1773]], p(q, ti.y + 0.2, ti.y + 0.6), 30, N, f + 13); line(x, [[20, 1830], [320, 1812], [650, 1835], [1060, 1818]], p(q, ti.y + 0.4, ti.y + 0.8), 22, N, f + 15);
    }
    x.globalCompositeOperation = "destination-in"; x.drawImage(gm, 0, 0, W, H);
  }
  T(ph, (rnd(f + 2) - 0.5) * 3, mix(1200, 0, eo(p(q, 0.1, 0.7))), 1, P.pics[0].cut ? 0 : -2 + (rnd(f + 5) - 0.5) * 0.6); end.at(q - tE);
} }; }

// 5. Cinema: one photograph, one light that goes on, two lines.
{ let on, off, a, b, gr, fl, end, tE, tB, wide;
ST.cinema = { init() {
  el("", "inset:0;background:#050404"); const q = P.pics[0], box = el("", "left:0;top:150px;width:1080px;height:1060px;overflow:hidden"), k = Math.max(1200 / q.w, 1160 / q.h), iw = q.w * k, ih = q.h * k; wide = [iw - 1080, ih - 1060];
  const css = (f) => `left:0;top:0;width:${iw}px;height:${ih}px;background:url(${q.src}) 0 0/100% 100%;transform-origin:50% 50%;filter:${f}`;
  off = el("", css("brightness(.42) saturate(.5) contrast(1.08)"), box); el("", "inset:0;background:rgba(20,44,110,.3);mix-blend-mode:screen;opacity:.45", off); on = el("", css("contrast(1.06) saturate(1.04)"), box);
  fl = el("", `inset:0;background:radial-gradient(60% 45% at ${rtl ? 78 : 22}% 10%,${C[1]},transparent 70%);mix-blend-mode:screen`, box); el("", "inset:0;box-shadow:inset 0 0 260px 60px rgba(0,0,0,.7)", box);
  who({ y: 1228, size: 62, color: C[0], font: "500 {} 'Frank Ruhl Libre'", css: "z-index:3500;opacity:.8" }); const s = { x: 70, y: 1338, w: 940, size: 74, h: 190, lh: 1.22, lines: 2, font: "300 {} 'Frank Ruhl Libre'", color: C[0] }; a = say(w.l1, s); b = say(w.l2, s); gr = grainOver(0.22);
  tB = 0.7 + hold(w.l1) + 0.8; tE = tB + 0.4 + hold(w.l2) + 0.9;
  end = ending({ grounds: [["#0b0908", C[0], C[0]], ["#f6efe2", "#1a1512", "#1a1512"]], font: "500 {} 'Frank Ruhl Libre'", small: "300 {} 'Frank Ruhl Libre'", how: "fade" });
  return tE + end.long;
}, draw(t) {
  // Across a wide photograph, up a tall one.
  const u = sine(p(t, 0.5, tE + 0.6)), z = mix(1, 1.07, sine(p(t, 0, tE + 0.6))), x = -mix(wide[0] * (wide[0] > wide[1] ? (rtl ? 1 : 0) : 0.5), wide[0] * (wide[0] > wide[1] ? 0.5 : 0.5), u), y = -mix(wide[1] * (wide[1] > wide[0] ? 0.85 : 0.5), wide[1] * (wide[1] > wide[0] ? 0.3 : 0.5), u);
  for (const i of [on, off]) T(i, x, y, z);
  const s = 0.75, k = t < s ? 0 : t < s + 0.07 ? 0.8 : t < s + 0.16 ? 0.1 : t < s + 0.22 ? 0.95 : t < s + 0.3 ? 0.4 : 1;
  O(on, k); O(fl, k * 0.55); O(a, p(t, 0.3, 0.75) * (1 - p(t, tB - 0.45, tB - 0.1))); O(b, p(t, tB, tB + 0.5)); gr.tick(t); end.at(t - tE);
} }; }

// 6. Words only: they fill the frame and push one another.
{ let A, K, B, r = [], m, rows = [], F1, f1, f2, t1, t2, t3, tE, end, th; const F = "900 {} 'Noto Sans Hebrew'";
ST.type = { init() {
  const [g, ik, hot] = C; A = el("", `inset:0;background:${g}`); r = [w.q1, w.q2, w.q3].map((x) => big(x, F, ik, A, { wide: 1.35, tall: 3.6 }));
  who({ y: 205, color: ik, align: side, x: 50, w: 980, font: "900 {} 'Noto Sans Hebrew'" }, A);
  K = el("", `inset:0;background:${ik}`); m = say(w.pause, { x: 90, y: 860, w: 900, size: 100, h: 250, lines: 2, font: "500 {} 'Noto Sans Hebrew'", color: "#fff" }, K);
  B = el("", `inset:0;background:${hot};overflow:hidden`);
  for (let i = 0; i < 7; i++) { const e = el("", `left:0;top:${i * 276}px;width:0;height:0`, B), one = []; for (let j = 0; j < 4; j++) { const q = big(w.beat, F, i % 2 ? "transparent" : "#fff", e, { wide: 1.2, tall: 1.9 }); if (i % 2) { const x = q.querySelector("text"); x.style.stroke = "#fff"; x.style.strokeWidth = "2.2"; } one.push(q); } M.font = F.replace("{}", "400px"); const k = ink(w.beat, F), bw = Math.max(420, (236 * (k.r - k.l)) / (k.b - k.t) / 1.25); one.forEach((q, j) => q.box(j * (bw + 70) - bw - 70, 20, bw, 236)); rows.push({ e, step: bw + 70 }); }
  F1 = el("", `inset:0;background:${g}`); f1 = say(w.title, { x: 80, y: 560, w: 920, size: 170, h: 540, lh: 1.02, lines: 3, font: F, color: ik, align: side }, F1); f2 = say(w.sub, { x: 80, y: 560 + f1.offsetHeight + 46, w: 920, size: 64, h: 180, lh: 1.32, lines: 2, font: "500 {} 'Noto Sans Hebrew'", color: ik, align: side }, F1);
  th = [0, 0.45, 0.9].map((x, i) => x + (i > 1 ? 0.12 : 0)); t1 = 1.35 + hold(w.q1, w.q2, w.q3) * 0.6; t2 = t1 + Math.max(0.75, hold(w.pause) * 0.8); t3 = t2 + 1.05; tE = t3 + hold(w.title, w.sub) + 0.5;
  end = ending({ grounds: [[ik, g], ["#ffffff", ik, ik], [ik, "#ffffff", "#ffffff"]], font: F, small: "500 {} 'Noto Sans Hebrew'" });
  return tE + end.long;
}, draw(t) {
  show(A, t < t1); show(K, t >= t1 && t < t2); show(B, t >= t2 && t < t3); show(F1, t >= t3);
  const k1 = eo(p(t, 0, 0.3)), k2 = eo(p(t, th[1], th[1] + 0.35)), k3 = eo(p(t, th[2], th[2] + 0.4)), g = 36, top = 325, h = 1210, a = mix(mix(h, h * 0.5, k2), h * 0.22, k3), c = mix(0, h * 0.5 - g, k3), b = mix(mix(0, h * 0.5 - g, k2), h * 0.28 - g, k3);
  r[0].box(50, top + (1 - k1) * h * 0.5, 980, a * Math.max(0.02, k1)); r[1].box(50, top + a + g, 980, Math.max(1, b)); r[2].box(50, top + a + b + 2 * g, 980, Math.max(1, c)); O(r[1], k2 > 0 ? 1 : 0); O(r[2], k3 > 0 ? 1 : 0);
  m.style.letterSpacing = `${rtl ? 0.09 * p(t, t1, t2) : 0.05 * p(t, t1, t2)}em`; rows.forEach(({ e, step }, i) => T(e, (((i % 2 ? -1 : 1) * (t - t2) * 520 + i * 170) % step) + (i % 2 ? step : 0)));
  T(f1, 0, mix(60, 0, eo(p(t, t3, t3 + 0.45)))); O(f2, p(t, t3 + 0.35, t3 + 0.6)); end.at(t - tE);
} }; }

// 7. A magazine whose next cover pushes the last one away.
{ let S = [], end, tE; const F = "900 {} 'Frank Ruhl Libre'", NO = rtl ? ["גיליון ראשון", "גיליון שני", "גיליון שלישי"] : ["Numero uno", "Numero due", "Numero tre"];
ST.magazine = { init() {
  let at = 0;
  P.pics.slice(0, 3).forEach((q, i) => {
    const g = C[i * 2], c = C[i * 2 + 1], s = el("", `inset:0;background:${g};overflow:hidden`), line = w["h" + (i + 1)];
    let d;
    if (!q.cut) { d = cover(q, 0, 0, W, H, "transform-origin:50% 60%", s); el("", `left:0;top:0;width:1080px;height:900px;background:linear-gradient(${g},${g}e6 30%,transparent)`, s); }
    big(w.head, F, c, s, { wide: 1.3, tall: 2.2 }).box(60, 268, 960, 500, [0.5, 0]);
    const k = el(`<span>${NO[i]}</span><span style="font-weight:900;font-size:1.3em">${esc(w.who)}</span>`, `left:62px;width:956px;top:196px;align-items:baseline;display:flex;justify-content:space-between;gap:30px;white-space:nowrap;direction:${rtl ? "rtl" : "ltr"};font:500 46px/1 'Frank Ruhl Libre';color:${c}`, s); for (let z = 46; k.scrollWidth > 957 && z > 22; ) k.style.fontSize = `${--z}px`;
    if (q.cut) d = img(q, 30, 560, 1020, 1360, "transform-origin:50% 100%;filter:drop-shadow(0 30px 40px rgba(0,0,0,.22))", s);
    const t = el("", "inset:0", s), x = say(line, { x: 70, y: 1230, w: 900, size: 104, h: 310, lh: 1.27, lines: 2, free: 1, font: F, color: c, align: side }, t); x.innerHTML = `<span style="background:${g};-webkit-box-decoration-break:clone;box-decoration-break:clone;padding:0 24px 12px">${esc(line)}</span>`;
    // The label is as wide as its padding too.
    for (let z = x.size; x.offsetHeight > 312 && z > 40; ) x.style.font = F.replace("{}", `${(z *= 0.95)}px/1.27`);
    x.style.top = `${1540 - x.offsetHeight}px`;
    S.push({ s, d, t, at }); at += hold(line) + 1;
  });
  tE = at; end = ending({ grounds: [[C[1], C[0]], ["#ffffff", C[0], C[0]], [C[0], "#ffffff", "#ffffff"]], font: F, small: "500 {} 'Frank Ruhl Libre'", how: "rise" });
  return tE + end.long;
}, draw(t) {
  for (const [i, o] of S.entries()) { const u = t - o.at, k = i ? io(p(u, 0, 0.45)) : 1; show(o.s, u >= 0); o.s.style.clipPath = i ? `inset(0 ${rtl ? 0 : (1 - k) * 100}% 0 ${rtl ? (1 - k) * 100 : 0}%)` : "none"; T(o.d, mix(rtl ? -120 : 120, 0, k), 0, 1 + 0.02 * u); T(o.t, 0, mix(70, 0, eo(p(u, 0.25, 0.8)))); O(o.t, p(u, 0.25, 0.5)); }
  end.at(t - tE);
} }; }
