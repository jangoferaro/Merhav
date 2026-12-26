// 8. Things on a ring that turns around the word.
{ let L = [], word, sub, is, gr, end, tE, tS; const F = "900 {} 'Frank Ruhl Libre'";
ST.orbit = { init() {
  el("", `inset:0;background:radial-gradient(75% 55% at 50% 44%,${C[0]} 0%,${C[1]} 34%,${C[2]} 66%,${C[3]} 100%)`);
  word = big(w.word, F, C[4], R, { wide: 1.2, tall: 1.7 }); word.style.zIndex = 500; word.box(60, 250, 960, 380);
  const n = P.pics.length < 4 ? P.pics.length * 2 : P.pics.length;
  for (let i = 0; i < n; i++) {
    const q = P.pics[i % P.pics.length], k = q.cut ? Math.min(430 / q.w, 430 / q.h) : Math.min(400 / q.w, 520 / q.h), ww = q.w * k, hh = q.h * k, pad = q.cut ? 0 : 16;
    const e = el("", `left:0;top:0;width:${ww + pad * 2}px;height:${hh + pad * 2}px;transform-origin:0 0;${pad ? "background:#fff;box-shadow:0 18px 40px rgba(0,0,0,.35)" : ""}`); img(q, pad, pad, ww, hh, "", e); L.push({ e, i, n, ww: ww + pad * 2, hh: hh + pad * 2 });
  }
  is = who({ y: 1430, color: C[4], size: 66, font: "900 {} 'Frank Ruhl Libre'" });
  sub = say(w.sub, { x: 90, y: 1430, w: 900, size: 58, h: 150, lh: 1.28, lines: 2, font: "500 {} 'Frank Ruhl Libre'", color: C[4], css: "z-index:2000" }); gr = grainOver(0.16); gr.style.zIndex = 3000;
  tS = 2.9 + hold(w.word) * 0.5; tE = tS + hold(w.sub) + 0.9;
  end = ending({ grounds: [[C[3], C[4]], ["#fffaf0", C[3], C[3]]], font: F, small: "500 {} 'Frank Ruhl Libre'", how: "fade" });
  return tE + end.long;
}, draw(t) {
  const io2 = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2), rot = kf(t, [[0, -2.6], [tS + 0.4, Math.PI * 2], [tE + 1, Math.PI * 2 + 0.05]], io2);
  for (const { e, i, n, ww, hh } of L) { const a = rot + (i * Math.PI * 2) / n + Math.PI / 2, z = Math.sin(a), s = (1000 / (1000 - z * 430)) * (i === 0 ? 1 + 0.16 * io(p(t, tS - 0.4, tS + 0.9)) : 1), W2 = ww * s, H2 = hh * s; e.style.transform = `translate(${540 + Math.cos(a) * 560 - W2 / 2}px,${1190 + z * 175 - H2}px) scale(${s})`; e.style.zIndex = Math.round(500 + z * 400) + (z > 0 ? 1 : -1); e.style.filter = `brightness(${mix(0.5, 1.04, (z + 1) / 2)}) blur(${Math.max(0, -z * 3.2)}px)`; O(e, p(t, i * 0.05, 0.25 + i * 0.05)); }
  O(sub, p(t, tS, tS + 0.4)); O(is, 1 - p(t, tS - 0.3, tS)); T(word, 0, mix(50, 0, eo(p(t, 0, 0.7)))); O(word, p(t, 0, 0.3)); gr.tick(t); end.at(t - tE);
} }; }

// 9. Before and after, and the brush that passes between them.
{ let A, B, br, fin, end, tE, y1, y2;
ST.wash = { init() {
  const lay = (q, g, wd, c, y) => { const s = el("", `inset:0;overflow:hidden;background:${g}`); big(wd, "900 {} Rubik", c, s, { wide: 1.2, tall: 1.6 }).box(70, y, 940, 290, [0.5, 1]); cover(q, 70, 535, 940, 870, "", s); return s; };
  A = lay(P.pics[0], C[0], rtl ? "לפני" : "Prima", C[1], 215); B = lay(P.pics[1], C[2], rtl ? "אחרי" : "Dopo", C[3], 215); br = cv();
  who({ y: 1432, size: 76, css: "", color: "#ffffff", font: "700 {} Rubik" }, A);
  fin = say(w.sub, { x: 80, y: 1432, w: 920, size: 68, h: 170, lh: 1.2, lines: 2, font: "700 {} Rubik", color: C[3] === "#ffffff" ? "#ffffff" : C[6] ?? "#ffffff" }, B);
  y1 = 1.7; y2 = y1 + 2.7; tE = y2 + hold(w.sub) + 1.2; end = ending({ grounds: [[C[2], C[6] ?? "#ffffff"], ["#ffffff", "#17202a", "#17202a"], ["#17202a", "#ffffff", "#ffffff"]], font: "900 {} Rubik", small: "500 {} Rubik", how: "rise" });
  return tE + end.long;
}, draw(t) {
  const y = kf(t, [[0, -170], [y1, -170], [y1 + 1.1, 1010], [y1 + 1.4, 920], [y2, 2160]], sine), c = br.getContext("2d"); B.style.clipPath = `inset(0 0 ${H - cl(y, 0, H)}px 0)`; c.clearRect(0, 0, W, H);
  if (y > -160 && y < 2100) {
    for (let i = 0; i < 260; i++) { const v = rnd(i + 0.5), r = 8 + 34 * rnd(i + 0.2); c.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * rnd(i + 0.8)})`; c.beginPath(); c.arc(rnd(i) * W, y - 20 - v * v * 190 + Math.sin(t * 3 + i) * 8, r * (1 - 0.5 * v), 0, 7); c.fill(); }
    for (let k = 0; k < 270; k++) { const X = k * 4, o = Math.sin(k * 0.55 + t * 30) * 16 + Math.sin(k * 1.7 - t * 41) * 12; c.strokeStyle = [C[4], C[5], C[4], "#ffffff"][(k * 7 + (k % 5)) % 4]; c.lineWidth = 7; c.beginPath(); c.moveTo(X, y - 52 + o * 0.4); c.quadraticCurveTo(X + o, y + 10, X + o * 0.7, y + 78 + o); c.stroke(); }
    c.fillStyle = "#222"; c.fillRect(0, y - 34, W, 18);
  }
  O(fin, p(t, y2 - 0.3, y2)); T(fin, 0, mix(40, 0, eo(p(t, y2 - 0.3, y2 + 0.2)))); end.at(t - tE);
} }; }

// 10. A conversation, and the answer that floods the screen.
{ let L = [], dr, one, sub, dots, end, tE, tP; const F = "Fredoka";
ST.chat = { init() {
  const [back, main, light] = C; el("", `inset:0;background:${back}`); const top = 335; let y = top, at = 0.15; who({ y: 215, color: main, align: side, font: `700 {} ${F}`, css: "" });
  const say2 = (s, me, more = "") => { const e = el(s, `${me === rtl ? "right" : "left"}:60px;top:${y}px;max-width:880px;background:${me ? "#fff" : main};color:${me ? main : light};font:600 92px/1.14 ${F};padding:42px 58px 48px;border-radius:82px;border-bottom-${me === rtl ? "right" : "left"}-radius:18px;transform-origin:${me === rtl ? "100%" : "0"} 100%;direction:${rtl ? "rtl" : "ltr"};text-wrap:balance;${more}`); let z = 92; while (e.offsetHeight > 330 && z > 44) e.style.font = `600 ${(z *= 0.95)}px/1.14 ${F}`; return e; };
  const put = (e, h) => { L.push({ e, at }); y += e.offsetHeight + 34; at += h; };
  put(say2(esc(w.q), true), Math.max(0.75, hold(w.q) * 0.75)); dots = say2("<i></i><i></i><i></i>", false, "display:flex;gap:26px;padding:58px;direction:ltr"); [...dots.children].forEach((i) => (i.style.cssText = `width:34px;height:34px;border-radius:50%;background:${light};display:block`)); L.push({ e: dots, at, off: at + 0.6 }); at += 0.6;
  put(say2(esc(w.a), false), hold(w.a)); put(say2(esc(w.r), true), Math.max(0.75, hold(w.r) * 0.75));
  put(say2(`${esc(w.ok)}&nbsp;<svg style="display:inline-block;vertical-align:-.02em" width="78" height="60" viewBox="0 0 78 60"><path d="M8 32 28 52 70 8" fill="none" stroke="${light}" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></svg>`, false), 1);
  // A long talk stands a little smaller.
  if (y > 1540) L.forEach(({ e }) => (e.style.zoom = 1205 / (y - top)));
  tP = at + 0.05; dr = el(`<svg width="1080" height="2700"><path fill="${main}"/></svg>`, "left:0;top:0"); one = el("", "inset:0"); const b = big(w.big1, `700 {} ${F}`, back, one, { wide: 1.15, tall: 1.35 }), c = big(w.big2, `700 {} ${F}`, back, one, { wide: 1.15, tall: 1.35 }); b.box(90, 520, 900, 310, [0.5, 1]); c.box(90, 880, 900, 330, [0.5, 0]); one.style.transformOrigin = "50% 44%";
  sub = say(w.sub, { x: 90, y: 1290, w: 900, size: 62, h: 170, lh: 1.25, lines: 2, font: `500 {} ${F}`, color: light }); tE = tP + 0.9 + hold(w.big1, w.big2, w.sub) + 0.6;
  end = ending({ grounds: [[back, main], ["#ffffff", main, main], [main, "#ffffff", "#ffffff"]], font: `700 {} ${F}`, small: `500 {} ${F}`, how: "rise" });
  return tE + end.long;
}, draw(t) {
  for (const o of L) { const u = t - o.at; o.e.style.visibility = u > 0 && (!o.off || t < o.off) ? "visible" : "hidden"; T(o.e, 0, 0, Math.max(0.01, spring(u, 10, 14))); }
  [...dots.children].forEach((i, n) => T(i, 0, -16 * Math.max(0, Math.sin(t * 11 - n * 0.9))));
  const k = p(t, tP, tP + 0.85), n = 9, bw = W / n, base = mix(-440, 2100, ei(k) * 0.55 + k * 0.45); let d = `M0 -10L0 ${base}`;
  for (let i = 0; i < n; i++) { const x = i * bw, l = base + (120 + rnd(i * 3.1) * 620) * Math.min(1, k * 2.4) * (rnd(i * 7.7) * 0.7 + 0.5); d += ` C${x} ${base + 60} ${x + bw * 0.12} ${base + 40} ${x + bw * 0.18} ${l - 60} C${x + bw * 0.2} ${l + 50} ${x + bw * 0.8} ${l + 50} ${x + bw * 0.82} ${l - 60} C${x + bw * 0.88} ${base + 40} ${x + bw} ${base + 60} ${x + bw} ${base}`; }
  dr.querySelector("path").setAttribute("d", d + "L1080 -10Z"); show(dr, k > 0);
  const u = t - tP - 0.55; T(one, 0, 0, Math.max(0.01, spring(u, 8, 12))); O(one, p(u, 0, 0.1)); O(sub, p(u, 0.55, 0.85)); end.at(t - tE);
} }; }

// 11. Three things on one line: the camera goes down with it from one to the next.
{ let world, head, S = [], end, tE, dot;
ST.list = { init() {
  const X = rtl ? 285 : 795, K = C[6]; world = el("", "left:0;top:0;width:1080px;height:7680px");
  for (const i of [0, 1, 2]) el("", `left:0;top:${i * H}px;width:1080px;height:${H + 1}px;background:${C[i * 2]}`, world);
  for (const i of [0, 1, 2]) {
    const y = i * H, g = C[i * 2], c = C[i * 2 + 1];
    const n = big(String(i + 1), "900 {} Rubik", c, world); n.box(rtl ? 600 : 90, y + 462, 390, 578); n.style.transformOrigin = `0 ${y + 1040}px`;
    const s = { n, y }; s.t = say(w["i" + (i + 1)], { x: 80, y: y + 1130, w: 920, size: 128, h: 310, lh: 1.06, lines: 2, font: "800 {} Rubik", color: c === g ? "#fff" : c, align: side }, world); S.push(s);
  }
  // The line goes behind the words and round every sign.
  const d = `M${X} -300V${H * 3 + 200}`; const line = el(`<svg width="1080" height="7680" style="display:block"><g fill="none"><path d="${d}" stroke="${K}" stroke-width="26"/></g></svg>`, "left:0;top:0", world);
  S.forEach((s, i) => { world.insertBefore(line, S[0].n); s.disc = el("", `left:${X - 205}px;top:${s.y + 515}px;width:410px;height:410px;border-radius:50%;background:#fff;border:26px solid ${K}`, world); s.sign = sign(w["s" + (i + 1)], X - 112, s.y + 608, 224, K, 1.9, world); s.at = i ? S[i - 1].at + S[i - 1].long : 0; s.long = hold(w["i" + (i + 1)]) + 1.25; });
  // Where the words stand, the line steps back.
  S.forEach((s, i) => el("", `left:${X - 20}px;top:${s.y + 1105}px;width:40px;height:${s.t.offsetHeight + 60}px;background:${C[i * 2]}`, world) && world.appendChild(s.t));
  head = el("", "inset:0"); const h = say(w.title, { x: 70, y: 232, w: 940, size: 62, h: 160, lh: 1.55, lines: 2, free: 1, font: "700 {} Rubik", color: "#fff", align: side }, head); h.innerHTML = `<span style="background:${K};padding:12px 28px 16px;border-radius:14px;-webkit-box-decoration-break:clone;box-decoration-break:clone">${esc(w.title)}</span>`;
  who({ y: 1452, on: K, color: "#fff", size: 62, align: side, font: "500 {} Rubik" });
  tE = S[2].at + S[2].long; end = ending({ grounds: [[K, "#ffffff"], ["#ffffff", K, K]], font: "900 {} Rubik", small: "500 {} Rubik", how: "rise" });
  return tE + end.long;
}, draw(t) {
  const y = kf(t, [[0, -240], [0.45, 0], [S[1].at, 0], [S[1].at + 0.5, H], [S[2].at, H], [S[2].at + 0.5, H * 2]], io); T(world, 0, -y);
  S.forEach((s, i) => { const u = t - s.at - (i ? 0.2 : 0.15); s.n.style.transform = `scaleY(${Math.max(0.02, spring(u, 9, 13))})`; s.sign.on(p(u, 0.15, 0.95)); const b = spring(u - 0.05, 9, 12); T(s.disc, 0, 0, Math.max(0.05, b)); T(s.sign, 0, 0, 1 + 0.03 * Math.sin(t * 5), Math.sin(t * 2.6) * 4); O(s.t, p(u, 0.25, 0.4)); T(s.t, 0, mix(40, 0, eo(p(u, 0.25, 0.7)))); });
  end.at(t - tE);
} }; }

// 12. Printed in two inks, one after the other, and never quite in place.
{ let c, D, tx, gr, end, tE, t2, t3; const F = "900 {} 'Noto Sans Hebrew'";
ST.riso = { async init() {
  el("", `inset:0;background:${C[0]}`); const q = P.pics[0], im = await pic(q.src), s = document.createElement("canvas"); s.width = s.height = 300; const x = s.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 300, 300);
  const m = Math.min(q.w, q.h), fw = im.naturalWidth / q.w; q.cut ? x.drawImage(im, 150 - (140 * q.w) / Math.max(q.w, q.h), 150 - (140 * q.h) / Math.max(q.w, q.h), (280 * q.w) / Math.max(q.w, q.h), (280 * q.h) / Math.max(q.w, q.h)) : x.drawImage(im, ((q.w - m) / 2) * fw, (q.h - m) * (q.person ? 0.12 : 0.45) * fw, m * fw, m * fw, 0, 0, 300, 300);
  const d = x.getImageData(0, 0, 300, 300).data, l = new Float32Array(90000), v = []; for (let i = 0; i < 90000; i++) { l[i] = (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) / 255; if (i % 7 === 0) v.push(l[i]); } v.sort((a, b) => a - b);
  // Pulled apart as a printer would: the light of a poor photograph is spread over the whole paper.
  const lo = v[(v.length * 0.03) | 0], hi = v[(v.length * 0.94) | 0]; D = [new Float32Array(90000), new Float32Array(90000)];
  for (let i = 0; i < 90000; i++) { const k = cl((l[i] - lo) / (hi - lo || 1)), warm = (d[i * 4] - (d[i * 4 + 1] + d[i * 4 + 2]) / 2) / 255; D[0][i] = cl(0.62 * Math.pow(1 - k, 0.75) + 1.5 * Math.max(0, warm)); D[1][i] = cl(1.05 * Math.pow(1 - k, 1.7)); }
  c = cv(); c.style.mixBlendMode = "multiply"; tx = [["w1", 310, 0], ["w1", 310, 0], ["w2", 1255, 1], ["w2", 1255, 1]].map(([k, y, a]) => { const e = big(w[k], F, "#000", R, { wide: 1.3, tall: 1.7 }); e.style.mixBlendMode = "multiply"; e.box(60, y, 960, 285, [0.5, a]); return e; }); gr = grainOver(0.22, "multiply");
  who({ y: 200, color: C[1], align: "center", font: "900 {} 'Noto Sans Hebrew'" });
  t2 = 1.35 + hold(w.w1) * 0.5; t3 = t2 + 0.9 + hold(w.w2) * 0.5; tE = t3 + 1.5; end = ending({ grounds: [[C[0], C[1]], ["#ffffff", C[1], C[1]], [C[1], "#ffffff", "#ffffff"]], font: F, small: "500 {} 'Noto Sans Hebrew'" });
  return tE + end.long;
}, draw(t) {
  const b = t < t3 ? 0 : 1, k1 = C[1 + b * 2], k2 = C[2 + b * 2], f = Math.floor(t * 10), x = c.getContext("2d"), from = b ? t3 : 0, Z = mix(1.08, 1, eo(p(t, from, from + 0.6))), jx = (rnd(f) - 0.5) * 3, jy = (rnd(f + 3) - 0.5) * 3, reg = 1 - eo(p(t, 1.4, 1.75)); x.clearRect(0, 0, W, H); x.globalCompositeOperation = "multiply";
  const pass = (ang, col, ch, dx, dy, on) => { if (on <= 0) return; x.fillStyle = col; const ca = Math.cos(ang), sa = Math.sin(ang), src = D[ch]; x.beginPath(); for (let i = -56; i < 56; i++) for (let j = -56; j < 56; j++) { const X = (i * ca - j * sa) * 14, Y = (i * sa + j * ca) * 14; if (Math.abs(X) > 540 || Math.abs(Y) > 440 || (Y + 440) / 880 > on) continue; const u = (((X / Z + 540) / 1080) * 300) | 0, v = (((Y / Z + 540) / 1080) * 300) | 0; if (u < 0 || v < 0 || u > 299 || v > 299) continue; const r = Math.sqrt(src[v * 300 + u]) * 9.9; if (r < 1) continue; const px = 540 + X + dx, py = 885 + Y + dy; x.moveTo(px + r, py); x.arc(px, py, r, 0, 7); } x.fill(); };
  if (t < tE) { pass(0.26, k2, 0, jx + 6, jy - 4, p(t, 0.05, 0.65)); pass(1.05, k1, 1, -jx - 34 * reg - 4, jy + 26 * reg, p(t, 0.75, 1.35)); }
  tx.forEach((e, i) => { const q = i % 2, top = i < 2; e.ink(q ? k1 : k2); O(e, q ? (top ? p(t, 0.75, 0.95) : p(t, t2 + 0.15, t2 + 0.3)) : top ? p(t, 0.05, 0.3) : p(t, t2, t2 + 0.2)); T(e, q ? -6 - 24 * (top ? reg : 0) + jx : 8, q ? 5 + 18 * (top ? reg : 0) : -6 + jy); }); gr.tick(t / 2); end.at(t - tE);
} }; }

// 13. A folded gradient that breathes, one word at a time.
{ let c, a, L = [], gr, end, tE; const F = "300 {} 'Frank Ruhl Libre'";
ST.fold = { init() {
  c = cv(); let at = 0.2; for (const k of ["w1", "w2", "w3"]) { const h = Math.max(1.55, hold(w[k]) + 0.85), e = say(w[k], { x: 100, y: 640, w: 880, size: 270, h: 560, lh: 1.05, lines: 2, font: F, color: "#fff" }); e.style.top = `${840 - e.offsetHeight / 2}px`; L.push({ e, at, to: at + h }); at += h; }
  who({ y: 1420, color: "#fff", size: 78, font: "400 {} 'Frank Ruhl Libre'", css: "z-index:3500;text-shadow:0 1px 3px rgba(30,5,40,.5),0 0 34px rgba(30,5,40,.8)" });
  const last = L[2]; last.to = at + hold(w.sub) + 0.6; a = say(w.sub, { x: 110, y: 1130, w: 860, size: 66, h: 180, lh: 1.3, lines: 2, font: "400 {} 'Frank Ruhl Libre'", color: "#fff", css: "text-shadow:0 1px 3px rgba(30,5,40,.5),0 0 34px rgba(30,5,40,.8),0 0 60px rgba(30,5,40,.6)" }); a.from = last.at + 0.8; tE = last.to; gr = grainOver(0.2, "soft-light");
  end = ending({ grounds: [[C[0], "#ffffff"], ["#fffaf3", C[0], C[0]]], font: "400 {} 'Frank Ruhl Libre'", small: "300 {} 'Frank Ruhl Libre'", how: "fade" });
  return tE + end.long;
}, draw(t) {
  const x = c.getContext("2d"), n = 9, br = 0.5 - 0.5 * Math.cos((t / 6) * Math.PI * 4), h = (s, o) => parseInt(s.slice(o, o + 2), 16), col = (v) => { v = ((v % 6) + 6) % 6; const i = v | 0, A = C[i], B = C[(i + 1) % 6]; return `rgb(${[1, 3, 5].map((o) => Math.round(mix(h(A, o), h(B, o), v - i))).join()})`; };
  const ws = Array.from({ length: n }, (_, i) => 1.25 + 0.75 * br * Math.sin(i * 1.1 + t * 0.7)), S = ws.reduce((q, v) => q + v, 0); let X = 0;
  for (let i = 0; i < n; i++) { const bw = (ws[i] / S) * W, g = x.createLinearGradient(0, 0, 0, H); for (let k = 0; k <= 10; k++) g.addColorStop(k / 10, col((k / 10) * 2.3 + 0.4 * Math.sin(i * 0.9 + t * 0.8) + i * 0.2 + 0.7 * Math.sin(t * 0.3) - 0.3)); x.fillStyle = g; x.fillRect(X - 1, 0, bw + 2, H); const s = x.createLinearGradient(X, 0, X + bw, 0); s.addColorStop(0, "rgba(255,240,225,.34)"); s.addColorStop(0.35, "rgba(255,240,225,0)"); s.addColorStop(1, "rgba(30,5,45,.5)"); x.fillStyle = s; x.fillRect(X - 1, 0, bw + 2, H); X += bw; }
  for (const o of L) { const k = p(t, o.at, o.at + 0.7) * (1 - p(t, o.to - 0.4, o.to)); O(o.e, k); o.e.style.letterSpacing = `${mix(-0.03, 0.02, sine(p(t, o.at, o.to)))}em`; o.e.style.filter = `blur(${(1 - k) * 14}px)`; }
  O(a, p(t, a.from, a.from + 0.6)); gr.tick(0); end.at(t - tE);
} }; }
