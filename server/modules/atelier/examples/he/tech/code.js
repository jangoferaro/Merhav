/* One swarm for the whole page. On every screen it takes another shape, and the shape is what the product knows. */
const N = innerWidth < 700 ? 2300 : 4300, TAU = Math.PI * 2, rnd = Math.random;
const cv = $("#swarm"), g = cv.getContext("2d"), body = document.body, main = $("main"), two = $(".two"), queen = $(".queen"), note = $(".note"), bar = $(".bar");
const X = new Float32Array(N), Y = new Float32Array(N), VX = new Float32Array(N), VY = new Float32Array(N), K = new Float32Array(N), P = new Float32Array(N), Q = new Float32Array(N), D = new Float32Array(N), CX = new Float32Array(N), CY = new Float32Array(N);
let W = 0, H = 0, dpr = 1;
const size = () => { const w = cv.clientWidth, h = cv.clientHeight; if (w === W && Math.abs(h - H) < 90) return false; W = w; H = h; dpr = Math.min(devicePixelRatio || 1, 2); cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); return true; };
size();
for (let i = 0; i < N; i++) { K[i] = 26 + rnd() * 44; P[i] = rnd() * TAU; Q[i] = .7 + rnd() * 1.6; D[i] = rnd() * TAU; X[i] = W * (rnd() * 1.4 - .2); Y[i] = -rnd() * H * .7 - 20; CX[i] = rnd(); CY[i] = rnd(); }

// A bee, drawn once at every angle and used by all of them.
const ANG = 20, bees = [];
for (const s of [5.4, 6.6, 8.4]) {
  const c = document.createElement("canvas"), q = Math.ceil(s * 2.1 * dpr); c.width = q * ANG; c.height = q; const x = c.getContext("2d");
  for (let a = 0; a < ANG; a++) {
    x.setTransform(dpr, 0, 0, dpr, (a + .5) * q, q / 2); x.rotate((a / ANG) * TAU);
    x.fillStyle = "rgba(255,255,255,.72)"; x.beginPath(); x.ellipse(-s * .06, -s * .3, s * .32, s * .15, .5, 0, TAU); x.ellipse(-s * .06, s * .3, s * .32, s * .15, -.5, 0, TAU); x.fill();
    x.fillStyle = "#1b1208"; x.beginPath(); x.ellipse(0, 0, s * .5, s * .23, 0, 0, TAU); x.fill();
    x.fillStyle = "#b86c0c"; x.fillRect(-s * .22, -s * .2, s * .1, s * .4);
  }
  bees.push({ c, q, w: q / dpr });
}

// Shapes. Each gives every bee a place inside its element; words are read off a drawing of them.
const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
const places = new Map();
/** The words as places on a grid that stays the same from one number to the next, so only the digits that change move. */
const write = (el, text) => {
  const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
  const key = `${w}x${h}`, was = places.get(el), cells = [...text], wide = cells.map((c) => (c === "," ? .42 : c === " " ? .3 : c === "₪" ? 1.12 : 1)), units = wide.reduce((a, b) => a + b, 0);
  const cell = Math.min(w / units, h * .86), fs = cell / .6;
  pen.canvas.width = w; pen.canvas.height = h; pen.font = `700 ${fs}px "Google Sans"`; pen.textAlign = "center"; pen.textBaseline = "alphabetic"; pen.fillStyle = "#000";
  let at = (w - cell * units) / 2; const base = h / 2 + fs * .355;
  // A number is written from left to right, also on a Hebrew page.
  cells.forEach((c, i) => { pen.fillText(c, at + (wide[i] * cell) / 2, base); at += wide[i] * cell; });
  const d = pen.getImageData(0, 0, w, h).data; let ink = 0;
  for (let i = 3; i < d.length; i += 16) if (d[i] > 120) ink += 4;
  const step = was && was.key === key && was.n === cells.length ? was.step : Math.max(2.6, Math.sqrt(ink / (N * .93))), spots = [];
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) if (d[((y | 0) * w + (x | 0)) * 4 + 3] > 120) spots.push(x, y);
  const n = spots.length / 2, u = was?.u ?? new Float32Array(N), v = was?.v ?? new Float32Array(N), free = new Map();
  for (let i = 0; i < n; i++) free.set(`${spots[i * 2].toFixed(1)},${spots[i * 2 + 1].toFixed(1)}`, i);
  const idle = [];
  for (let i = 0; i < N; i++) { const k = was ? `${u[i].toFixed(1)},${v[i].toFixed(1)}` : ""; if (was && free.has(k)) free.delete(k); else idle.push(i); }
  const left = [...free.values()]; for (let i = left.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [left[i], left[j]] = [left[j], left[i]]; }
  // Whoever finds no place of its own flies around near the others, and a few of them far.
  for (const i of idle) { const s = left.pop(); if (s !== undefined) { u[i] = spots[s * 2]; v[i] = spots[s * 2 + 1]; } else { const o = (rnd() * n) | 0; const far = rnd() < .3; u[i] = spots[o * 2] + (rnd() - .5) * (far ? 90 : 22); v[i] = far ? spots[o * 2 + 1] * rnd() - rnd() * h * .7 : spots[o * 2 + 1] + (rnd() - .5) * 22; } }
  places.set(el, { u, v, step, key, n: cells.length });
};
const digits = $(".digits"), total = $(".total"), court = $(".court"), waves = $(".waves"), hive = $(".hive"), home = $(".bar [data-wa]");
const ring = { u: new Float32Array(N), v: new Float32Array(N) }, frames = { u: new Float32Array(N), v: new Float32Array(N) };
{ // Around a queen they stand in circles, heads towards her.
  let i = 0, r = 0;
  while (i < N) { r++; const rad = .25 + r * .0305, n = Math.round(rad * 118); for (let k = 0; k < n && i < N; k++, i++) { const a = (k / n) * TAU + r * .7, far = rad * (1 + (rnd() - .5) * .05); ring.u[i] = Math.cos(a) * far; ring.v[i] = Math.sin(a) * far; } }
  const most = .25 + r * .0305; for (let k = 0; k < N; k++) { ring.u[k] /= most; ring.v[k] /= most; }
  const at = [57, 99, 141, 183, 239, 281, 323]; for (let k = 0; k < N; k++) { const f = k % 7, edge = 1 - Math.abs(f - 3) * .1, side = rnd() < .5 ? -1 : 1; frames.u[k] = (at[f] + side * (2 + rnd() ** 1.4 * 14)) / 400; frames.v[k] = (70 + (1 - (1 - rnd() * edge)) * 218) / 372; }
}
const wave = [(u) => Math.sin(TAU * (u * 7 - T * .55)) * .22, (u) => Math.sin(TAU * (u * u * 15 - T * .9)) * (.1 + u * .3), (u) => Math.sin(u * 9 - T * 1.1) * Math.sin(u * 31 + T * 1.7) * .3 + Math.sin(u * 53 - T * 2.3) * .11];

const rows = ["calm", "leave", "lost"], big = [1, 1, 1];
let mood = "", tremble = 0;
let T = 0, gone = 0, taken = false, shape = "live", awake = 9, finger = null;
const spots = { live: digits, court, waves, hive, price: total, home: null };
const nearest = () => { const mid = innerHeight * .5; let best = "live", far = 1e9; for (const s of $$("section[data-f]")) { const b = s.getBoundingClientRect(), d = mid < b.top ? b.top - mid : mid > b.bottom ? mid - b.bottom : 0; if (d < far) { far = d; best = s.dataset.f; } } return best; };

const swarm = kit.loop(cv, (dt) => {
  T += dt; awake -= dt; shape = nearest();
  const calm = clamp((awake + 1) / 3), el = spots[shape], b = el?.getBoundingClientRect(), p = shape === "live" ? places.get(digits) : shape === "price" ? places.get(total) : shape === "court" ? ring : shape === "hive" ? frames : null;
  const panic = shape === "court" ? gone : 0, R = shape === "court" ? Math.min(b.width, b.height) * .5 : 0, cx = b ? b.left + b.width / 2 : 0, cy = b ? b.top + b.height / 2 : 0, h = home.getBoundingClientRect(), hx = h.left + h.width / 2, hy = h.top + h.height / 2;
  const qb = shape === "court" ? queen.getBoundingClientRect() : null, qx = qb ? qb.left + qb.width / 2 : 0, qy = qb ? qb.top + qb.height / 2 : 0;
  const low = innerWidth > innerHeight ? .5 : .62; for (let r = 0; r < 3; r++) big[r] = mix(big[r], (low > .55 ? .82 : 1) * (mood === rows[r] ? 1.3 : mood && shape === "waves" ? .35 : 1), 1 - .002 ** dt);
  tremble = mix(tremble, mood && shape === "live" ? 1 : 0, 1 - .01 ** dt); if (mood) awake = Math.max(awake, 1);
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  // In the panic they fly around the words, not through them.
  const says = panic > .02 ? $(".say.out").getBoundingClientRect() : null, sx = says ? says.left + says.width / 2 : 0, sy = says ? says.top + says.height / 2 : 0, sw = says ? says.width / 2 + 16 : 0, sh = says ? says.height / 2 + 14 : 0;
  let moving = 0;
  for (let i = 0; i < N; i++) {
    let tx, ty, turn = 0;
    if (shape === "home") { tx = hx; ty = hy; }
    else if (shape === "waves") { const row = i % 3, u = CX[i]; tx = b.left + u * b.width; ty = b.top + b.height * ((row + low) / 3 + (wave[row](1 - u) * big[row] + (CY[i] - .5) * .09) / 3); }
    else if (shape === "court") { tx = cx + ring.u[i] * R; ty = cy + ring.v[i] * R; turn = 1; }
    else if (shape === "hive") { tx = b.left + p.u[i] * b.width; ty = b.top + p.v[i] * b.height; }
    else if (p) { tx = b.left + p.u[i]; ty = b.top + p.v[i]; }
    else { tx = X[i]; ty = Y[i]; }
    let k = K[i], swing = (shape === "hive" ? 16 : 9) * calm + tremble * 26;
    if (panic > .02) { // Without her nobody has a place.
      const s = T * (.35 + Q[i] * .3) + P[i], wx = (CX[i] + Math.sin(s * 1.3) * .34 + .5) % 1.2 - .1, wy = (CY[i] + Math.cos(s) * .3 + .5) % 1.2 - .1;
      tx = mix(tx, wx * W, panic); ty = mix(ty, wy * innerHeight, panic); k = mix(k, 15, panic); swing += 120 * panic; turn *= 1 - panic;
      if (Math.abs(tx - sx) < sw && Math.abs(ty - sy) < sh) ty += ty > sy || says.top < 90 ? sh * 2 + 10 : -sh * 2 - 10;
      const ox = X[i] - sx, oy = Y[i] - sy; if (Math.abs(ox) < sw && Math.abs(oy) < sh) { if (sw - Math.abs(ox) < sh - Math.abs(oy)) VX[i] += Math.sign(ox) * 9000 * dt * panic; else VY[i] += Math.sign(oy) * 9000 * dt * panic; }
    }
    const c = 2 * Math.sqrt(k) * .72, a = P[i] + T * Q[i] * 3.1;
    VX[i] += ((tx - X[i]) * k - VX[i] * c + Math.cos(a) * swing * 9) * dt; VY[i] += ((ty - Y[i]) * k - VY[i] * c + Math.sin(a * 1.3) * swing * 9) * dt;
    if (finger) { const dx = X[i] - finger.x, dy = Y[i] - finger.y, d2 = dx * dx + dy * dy; if (d2 < 5600) { const f = (1 - d2 / 5600) * 5200 * dt / (Math.sqrt(d2) + 6); VX[i] += dx * f; VY[i] += dy * f; } }
    X[i] += VX[i] * dt; Y[i] += VY[i] * dt;
    const sp = VX[i] * VX[i] + VY[i] * VY[i]; moving += sp;
    if (shape === "home" && Math.abs(X[i] - hx) + Math.abs(Y[i] - hy) < 26) continue;
    if (X[i] < -12 || X[i] > W + 12 || Y[i] < -12 || Y[i] > H + 12) continue;
    let dir = D[i]; if (turn > .5) dir = Math.atan2(qy - Y[i], qx - X[i]); else if (sp > 2600) dir = D[i] = Math.atan2(VY[i], VX[i]);
    const m = bees[i % 11 === 0 ? 2 : i % 3 ? 0 : 1], z = ((Math.round((dir / TAU) * ANG) % ANG) + ANG) % ANG;
    g.drawImage(m.c, z * m.q, 0, m.q, m.q, X[i] - m.w / 2, Y[i] - m.w / 2, m.w, m.w);
  }
  // Nobody touches the page and nobody scrolls: the swarm settles, and the phone rests.
  return awake > -2 || moving / N > 30 || gone > .02;
});
const wake = (s = 9) => { awake = Math.max(awake, s); swarm.wake(); };
addEventListener("scroll", () => wake(), { passive: true });
addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" || e.buttons) { finger = { x: e.clientX, y: e.clientY }; wake(5); } }, { passive: true });
for (const t of ["pointerup", "pointercancel", "pointerleave"]) addEventListener(t, (e) => { if (e.pointerType !== "mouse" || t === "pointerleave") finger = null; }, { passive: true });
document.documentElement.addEventListener("mouseleave", () => (finger = null));

// The live reading: it breathes around 250 for as long as somebody is looking at it.
let hz = 250;
const read = () => { write(digits, String(hz)); };
const price = SITE.services[0].amount, month = SITE.services[1].amount, money = (n) => n.toLocaleString("en-US") + " ₪";
const sign = (n) => "₪ " + n.toLocaleString("en-US");
let hives = 1;
const count = () => { write(total, sign(price * hives)); };
kit.letters.then(() => document.fonts.load('700 100px "Google Sans"', "0123456789₪")).then(() => {
  read(); count(); wake(12);
  setInterval(() => { if (shape !== "live" || awake < 0 || document.hidden) return; hz = 250 + [1, 0, 2, 1, 0, 3, 1, 2][Math.floor(T / 2.4) % 8]; read(); }, 2400);
});
let wide = innerWidth; addEventListener("resize", () => { if (size() || innerWidth !== wide) { wide = innerWidth; read(); count(); wake(4); } });

// Take the queen away.
const honey = [255, 186, 31], cold = [203, 205, 214];
const drain = kit.soften((v) => { gone = v; const c = honey.map((h, i) => Math.round(mix(h, cold[i], v))).join(","); document.documentElement.style.setProperty("--honey", `rgb(${c})`); }, 700);
let qx = 0, qy = 0, held = false, later = 0;
const set = (x, y) => { qx = x; qy = y; queen.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${clamp(x * .12, -40, 40).toFixed(1)}deg)`; };
const take = (yes) => { if (yes === taken) return; taken = yes; body.classList.toggle("gone", yes); if (mood) listen(yes ? "lost" : "calm", spoke); drain(yes ? 1 : 0); wake(6); clearTimeout(later); if (yes) later = setTimeout(() => note.classList.add("on"), 900); else later = setTimeout(() => note.classList.remove("on"), 1900); };
const back = () => { const [x, y] = [qx, qy]; kit.run(650, (k) => set(x * (1 - k), y * (1 - k)), kit.ease).then(() => take(false)); };
const far = () => Math.hypot(qx, qy) > Math.min(innerWidth, innerHeight) * .2;
kit.hand(queen, {
  down: () => { held = true; queen.style.cursor = "grabbing"; },
  move: (e) => { if (!e.held) return; wake(6); set(qx + e.event.movementX * 0 + (e.event.clientX - from.x), qy + (e.event.clientY - from.y)); from = { x: e.event.clientX, y: e.event.clientY }; if (far()) take(true); },
  up: () => { held = false; queen.style.cursor = ""; if (Math.hypot(qx, qy) > 6) setTimeout(back, taken ? 2600 : 0); },
});
let from = { x: 0, y: 0 }, slid = false;
queen.addEventListener("pointerdown", (e) => { from = { x: e.clientX, y: e.clientY }; slid = false; }, true);
queen.addEventListener("pointermove", (e) => { if (held && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 1) slid = true; });
// A tap does the same without dragging.
queen.addEventListener("click", () => { if (slid || taken) return; const x = -Math.min(innerWidth, innerHeight) * .34, y = Math.min(innerWidth, innerHeight) * .3; wake(8); kit.run(600, (k) => { set(x * k, y * k); if (k > .5) take(true); }).then(() => setTimeout(back, 3800)); });
new IntersectionObserver((x) => { if (!x.at(-1).isIntersecting && !taken) note.classList.remove("on"); }).observe(two);

// How many hives: the swarm writes the sum.
const out = $(".pick output"), sum = $(".sum"), per = $(".month"), send = $(".send");
const pick = (d) => { hives = clamp(hives + d, 1, 99); out.textContent = hives; sum.textContent = money(price * hives); per.textContent = money(month * hives); send.href = kit.wa(`היי דנה, יש לי ${hives === 1 ? "כוורת אחת" : hives + " כוורות"} ורציתי לשמוע על מלכה`); count(); wake(6); };
const hold = (b, d) => { let id = 0; const go = (ms) => { id = setTimeout(() => { pick(d); go(Math.max(60, ms * .8)); }, ms); }; b.addEventListener("click", () => pick(d)); b.addEventListener("pointerdown", () => go(420)); for (const t of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(t, () => clearTimeout(id)); };
hold($(".more"), 1); hold($(".less"), -1);

// The hive as a sound: forty bees, each with its own pitch. Nothing is heard before somebody asks for it.
let ear = null, spoke = null, hush = 0, since = 0;
const voices = () => {
  if (ear) { ear.ctx.resume(); return ear; }
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return null;
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
  const ctx = new C(), room = ctx.createBiquadFilter(), out = ctx.createGain(), safe = ctx.createDynamicsCompressor();
  room.type = "lowpass"; room.frequency.value = 900; room.Q.value = .5; out.gain.value = 0; room.connect(out); out.connect(safe); safe.connect(ctx.destination);
  const all = Array.from({ length: 40 }, () => { const o = ctx.createOscillator(), v = ctx.createGain(); o.type = "sawtooth"; o.frequency.value = 250; v.gain.value = .05; o.connect(v); v.connect(room); o.start(); return { o, v, k: rnd() + rnd() - 1, p: rnd() * TAU, s: .6 + rnd() * 2 }; });
  return (ear = { ctx, room, out, all });
};
const sounds = {
  calm: (t, v) => [250 + v.k * 14 + Math.sin(t * v.s + v.p) * 3, 1, 900],
  leave: (t, v) => { const rise = clamp((t % 6) / 4.6); return [262 + rise * 170 + v.k * (16 + rise * 30) + Math.sin(t * v.s * 3 + v.p) * 7, .8 + rise * .7, 1100 + rise * 900]; },
  lost: (t, v) => { const cry = Math.sin(t * 1.9) * .5 + Math.sin(t * .73) * .5; return [236 + cry * 34 + v.k * 74 + Math.sin(t * v.s * 1.6 + v.p) * 16, .85 + cry * .5, 1250]; },
};
const tune = () => { if (!mood || !ear) return; const now = ear.ctx.currentTime, t = (performance.now() - since) / 1000; let open = 900; for (const v of ear.all) { const [f, loud, r] = sounds[mood](t, v); open = r; v.o.frequency.setTargetAtTime(f, now, .06); v.v.gain.setTargetAtTime(.05 * loud * (.7 + .3 * Math.sin(t * v.s * 5 + v.p)), now, .06); } ear.room.frequency.setTargetAtTime(open, now, .1); };
const press = () => { for (const b of $$(".play")) b.setAttribute("aria-pressed", String(b === spoke && !!mood)); };
const listen = (m, by) => { const e = voices(); if (!e) return; if (mood !== m) since = performance.now(); mood = m; spoke = by; clearTimeout(hush); e.out.gain.setTargetAtTime(.55, e.ctx.currentTime, .25); tune(); press(); wake(4); if (by.closest(".three")) hush = setTimeout(quiet, 6000); };
const quiet = () => { if (!mood) return; mood = ""; clearTimeout(hush); ear.out.gain.setTargetAtTime(0, ear.ctx.currentTime, .22); press(); hush = setTimeout(() => ear.ctx.suspend(), 1500); };
setInterval(() => { if (!mood) return; tune(); const here = nearest(); if (document.hidden || (spoke.closest(".three") ? here !== "waves" : here !== "live" && here !== "court")) quiet(); }, 90);
for (const b of $$(".play")) b.addEventListener("click", () => (spoke === b && mood ? quiet() : listen(b.closest(".one") && taken ? "lost" : b.dataset.mood, b)));
