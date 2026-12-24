const TAU = Math.PI * 2;
const wide = () => innerWidth >= innerHeight;
const RATIO = 871 / 1738, BODY = .741, LONG = .952;   // the cut-out, and the car's width and length inside it

/* one red car on one ground: it steers, and leaves tracks */
class Car {
  constructor(stage, el) {
    this.el = el || stage.querySelector(".car");
    this.imgs = [...this.el.querySelectorAll("img")]; this.lm = this.el.querySelector(".lm");
    this.x = this.y = this.a = this.v = 0; this.marks = []; this.last = null; this.wet = true;
    const c = stage.querySelector(".tracks");
    if (c) this.cv = kit.canvas(c, (x, w, h) => { this.g = x; x.clearRect(0, 0, w, h); for (const m of this.marks) this.ink(m); });
  }
  size(w) { this.w = w; this.long = w / RATIO * LONG; this.el.style.setProperty("--w", w + "px"); this.put(); }
  put() {
    const h = this.w / RATIO, o = this.w * .055;
    this.el.style.transform = `translate(${this.x}px,${this.y}px)`;
    const r = `translate(${-this.w / 2}px,${-h / 2}px) rotate(${this.a}rad)`;
    this.imgs[0].style.transform = `translate(${o}px,${o * 1.2}px) ` + r;
    this.imgs[1].style.transform = r; this.lm.style.transform = r;
  }
  ink(m) {
    const x = this.g; if (!x) return;
    x.strokeStyle = "rgba(20,18,16,.42)"; x.lineWidth = m[4]; x.lineCap = "butt";
    x.beginPath(); x.moveTo(m[0], m[1]); x.lineTo(m[2], m[3]); x.stroke();
  }
  to(x, y, a) {
    this.x = x; this.y = y; this.a = a; this.put();
    if (!this.cv) return;
    const s = Math.sin(a), c = Math.cos(a), b = this.long * .3, t = this.w * BODY * .4;
    const rear = [[-t, b], [t, b]].map(([u, v]) => [x + u * c - v * s, y + u * s + v * c]);
    if (!this.last || !this.wet) { this.last = rear; return; }
    const d = Math.hypot(rear[0][0] - this.last[0][0], rear[0][1] - this.last[0][1]) + Math.hypot(rear[1][0] - this.last[1][0], rear[1][1] - this.last[1][1]);
    if (d < 7) return;
    if (d < 260) for (const i of [0, 1]) {
      const p = this.last[i], q = rear[i], m = [p[0], p[1], mix(p[0], q[0], .72), mix(p[1], q[1], .72), this.w * .066];
      this.marks.push(m); this.ink(m);
    }
    if (this.marks.length > 2600) this.marks.splice(0, 400);
    this.last = rear;
  }
  wipe() { this.marks = []; this.last = null; this.cv.draw(); }
  at(pts, k) {                                        // a smooth curve through points
    const n = pts.length - 1, f = clamp(k, 0, .9999) * n, i = Math.floor(f), t = f - i;
    const p = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(n, i + 2)]];
    const D = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])), a = D(p[0], p[1]), b = D(p[1], p[2]) || 1, c = D(p[2], p[3]), t2 = t * t, t3 = t2 * t;
    return [0, 1].map(j => {
      const s = p[2][j] - p[1][j];
      const u = a ? b * ((p[1][j] - p[0][j]) / a - (p[2][j] - p[0][j]) / (a + b)) + s : s, v = c ? s + b * ((p[3][j] - p[2][j]) / c - (p[3][j] - p[1][j]) / (b + c)) : s;
      return (2 * t3 - 3 * t2 + 1) * p[1][j] + (t3 - 2 * t2 + t) * u + (3 * t2 - 2 * t3) * p[2][j] + (t3 - t2) * v;
    });
  }
  step(pts, k, back) {
    const p = this.at(pts, k), q = this.at(pts, Math.min(k + .004, .9999)), o = this.at(pts, Math.min(k, .9958));
    const a = Math.atan2(q[0] - o[0], o[1] - q[1]);
    this.to(p[0], p[1], back ? a + Math.PI : a);
  }
  jump(pts, from, to) { for (let i = 0; i <= 160; i++) this.step(pts, mix(from, to, i / 160)); }
  walk(pts, was, now, back) { const n = Math.max(1, Math.ceil(Math.abs(now - was) / .008)); for (let i = 1; i <= n; i++) this.step(pts, mix(was, now, i / n), back); }
  drive(pts, ms, from = 0, ease = kit.ease, back = false) {
    let was = from;
    return kit.run(ms, k => { const now = mix(from, 1, ease(k)); this.walk(pts, was, now, back); was = now; });
  }
  /* once around and back to the same spot, the way the nose points; side 1 turns right */
  round(ahead, R, behind, side = 1) {
    const s = Math.sin(this.a), c = Math.cos(this.a), out = [], put = (f, r) => out.push([this.x + s * f + c * r * side, this.y - c * f + s * r * side]);
    const arc = Math.PI * R, line = ahead + behind, all = 2 * (arc + line);
    for (let i = 0; i <= 24; i++) {                   // even steps: straight, half a turn, straight, half a turn
      let d = all * i / 24;
      if (d <= ahead) { put(d, 0); continue; } d -= ahead;
      if (d <= arc) { put(ahead + R * Math.sin(d / R), R - R * Math.cos(d / R)); continue; } d -= arc;
      if (d <= line) { put(ahead - d, 2 * R); continue; } d -= line;
      if (d <= arc) { put(-behind - R * Math.sin(d / R), R + R * Math.cos(d / R)); continue; } d -= arc;
      put(d - behind, 0);
    }
    return out;
  }
  chase(dt, tx, ty, held) {                           // follows a finger, or goes where it was sent
    const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy), stop = held ? this.long * .16 : 8;
    let da = Math.atan2(dx, -dy) - this.a; da = ((da + Math.PI) % TAU + TAU) % TAU - Math.PI;
    const top = this.long * (held ? 5.5 : 3.2);
    const near = d < stop || (d < this.long * .5 && Math.abs(da) > .8);
    let want = near ? 0 : Math.min(top, (d - stop) * 5 + 30);
    want *= Math.max(.22, Math.cos(clamp(Math.abs(da), 0, 1.4)));
    this.v += (want - this.v) * Math.min(1, dt * 7);
    if (near && this.v < 8) { this.v = 0; return false; }
    const turn = clamp(da, -1, 1) * Math.min(6, this.v / (this.long * .3)) * dt * 1.5;
    const a = this.a + (near ? 0 : turn);
    this.to(this.x + Math.sin(a) * this.v * dt, this.y - Math.cos(a) * this.v * dt, a);
    return true;
  }
}

/* 1 and 2: the lot, and from it down into the last bay */
const yard = $("#yard"), lot = $("#lot"), foot = $(".foot"), shout = $(".shout"), spin = $("#spin"), car = new Car(yard);
let start = [], P = {}, target = null, held = false, busyLot = false, route = null;
function layLot() {
  const W = lot.clientWidth, H = lot.clientHeight, pad = parseFloat(getComputedStyle(shout).left) || 16, cw = W - pad * 2, big = wide();
  const what = $(".what span");
  if (!big) { what.style.fontSize = "40px"; what.style.fontSize = Math.min(H * .05, 40 * cw / what.offsetWidth) + "px"; } else what.style.fontSize = "";
  const [b1, b2] = $$(".shout .l b"), INK = .72, UP = .14, top = $(".who").offsetTop + $(".who").offsetHeight + (big ? 14 : 16);
  const box = (b, em, x, y, tall) => { b.style.fontSize = em + "px"; b.style.position = "absolute"; b.style.right = x + "px"; b.style.top = y - UP * em * tall + "px"; b.style.transform = `scaleY(${tall})`; };
  b1.style.fontSize = b2.style.fontSize = "200px";
  const r1 = b1.offsetWidth / 200, r2 = b2.offsetWidth / 200;
  let w, cx, cy;
  if (big) {
    const em = cw / (r1 + r2 + .2), tall = clamp((H - top) * .46 / (em * INK), .7, 1.6), end = top + em * INK * tall, left = H - end;
    box(b1, em, 0, top, tall); box(b2, em, (r1 + .2) * em, top, tall);
    w = Math.min(left * .56, W * .145); cx = W * .3; cy = end + left * .5;
    start = [[W * 1.15, cy + left * .45], [W * .8, cy + left * .12], [W * .55, cy + left * .02]]; car.a = -Math.PI / 2;
    foot.style.top = cy - foot.offsetHeight / 2 + "px";
    P = { ahead: w * .1, R: Math.min(w * .72, W * .12), behind: W * .3 };
  } else {
    const room = H - top, e1 = cw / r1, e2 = cw / r2, g = room * .025, tall = clamp((room * .5 - g) / ((e1 + e2) * INK), .5, 2), end = top + (e1 + e2) * INK * tall + g, left = H - end;
    box(b1, e1, 0, top, tall); box(b2, e2, 0, top + e1 * INK * tall + g, tall);
    w = Math.min(W * .31, (left - 40) / 2); cx = pad + w * .56; cy = end + left * .52;
    start = [[W * .13, H + w * 2.4], [W * .13, H + w * 1.4], [cx + w * .06, H + w * .4]]; car.a = 0;
    foot.style.top = cy - foot.offsetHeight / 2 + "px";
    P = { ahead: w * .3, R: Math.min(W * .27, w), behind: w * .1 };
  }
  car.size(w); car.x = cx; car.y = cy;
  start.push(...car.round(P.ahead, P.R, P.behind));    /* one round is already on the ground when they arrive */
  const last = $(".bays .last"), box2 = last.getBoundingClientRect(), y0 = yard.getBoundingClientRect().top;
  P.bx = big ? box2.left + box2.width * .47 : W * .235; P.by = box2.top - y0 + (big ? Math.min(box2.height * .43, car.long * .56) : box2.height * .52);
  P.aisle = big ? P.bx : W * .15;
}
function startLot(first) {
  layLot(); car.wipe(); target = route = null; car.v = 0; car.wet = true;
  if (first && scrollY < 30) { car.jump(start, 0, .66); busyLot = true; car.drive(start, 1400, .66, kit.out).then(() => busyLot = false); }
  else car.jump(start, 0, 1);
}
const go = kit.loop(lot, (dt) => {
  if (!target || busyLot || route) return false;
  const m = car.w * .3, on = car.chase(Math.min(dt, .04), clamp(target.x, m, lot.clientWidth - m), clamp(target.y, m, lot.clientHeight - car.long * .3), held);
  if (!on && !held) { target = null; return false; }
  return true;
});
const send = (e) => { const b = lot.getBoundingClientRect(); target = { x: e.clientX - b.left, y: e.clientY - b.top }; go.wake(); };
const grip = document.createElement("b"); grip.className = "grip"; car.el.append(grip);
grip.addEventListener("pointerdown", e => { if (route) return; held = true; grip.setPointerCapture(e.pointerId); send(e); });
grip.addEventListener("pointermove", e => { if (held) send(e); });
for (const t of ["pointerup", "pointercancel"]) grip.addEventListener(t, () => { held = false; go.wake(); });
lot.addEventListener("click", e => { if (!e.target.closest("button")) send(e); });
spin.addEventListener("click", async () => {
  if (busyLot || route) return;
  busyLot = true; target = null;
  await car.drive(car.round(P.ahead, P.R, P.behind), 3000); busyLot = false;
});
/* the scroll takes the car along the aisle and parks it */
kit.pass(yard, () => {
  const S = Math.max(0, scrollY), far = P.by - innerHeight * (wide() ? .6 : .78);
  if (!P.by || held) return;
  if (!route) {
    if (S < 6 || busyLot) return;
    const c = Math.cos(car.a), s = Math.sin(car.a), back = c > .35, L = car.long, d = back ? -1 : 1, y0 = car.y - c * d * L * .35, pts = [[car.x, car.y], [car.x + s * d * L * .35, y0]];
    for (let i = 1; i <= 5; i++) pts.push([mix(pts[1][0], i > 4 ? P.bx : P.aisle, i > 1 ? 1 : .75), mix(y0, P.by, i / 5)]);
    /* parked; and once she comes into sight, off to her: there is only one red car */
    const W = yard.clientWidth;
    pts.push([P.bx - W * .04, P.by + L * .25], [P.bx - W * .16, P.by + L * .5], [-L * .5, P.by + L * .6], [-L * 1.4, P.by + L * .6]);
    route = { pts, back, k: 0, most: 0 }; target = null;
  }
  const r = route, park = 6 / 10, k = S < far ? S / far * park : park + (1 - park) * clamp((S - far - innerHeight * .05) / (innerHeight * .19), 0, 1);
  car.wet = k > r.most; car.walk(r.pts, r.k, k, r.back); r.k = k; r.most = Math.max(r.most, k);
  if (S < 6 && k < .01) { route = null; car.wet = true; }
}, { soft: 0 });

$(".hrs").innerHTML = SITE.hours.split(/,\s*/).map(s => { const i = document.createElement("span"); i.textContent = s; return i.outerHTML; }).join("");
$$(".pr bdi").forEach(b => { b.innerHTML = b.textContent.replace(/\s*₪/, "<small>₪</small>"); });
kit.fit($(".me .fit"), { wide: 1, tall: wide() ? .3 : .42 });

/* 4 down from the sky, through the windscreen, to her side of the car */
const zoom = $(".zoom"), view = $(".view"), vimg = $(".view img"), sweet = $(".in p");
const GLASS = [[-.35, -.15], [0, -.205], [.345, -.165], [.27, .15], [-.255, .155]];
kit.pin($("#in"), p => {
  const W = innerWidth, H = view.clientHeight, big = wide(), w0 = big ? H * .27 : Math.min(W * .44, H * .22), w1 = Math.max(W * 2.1, H * 3.6);
  const e = kit.ease(part(p, 0, .55)), w = w0 * Math.pow(w1 / w0, e), x = mix(big ? W * .24 : W * .5, W * .5, e), y = mix(big ? H * .4 : H * .47, H * .5, e);
  zoom.style.transform = `translate(${x}px,${y}px) scale(${w / 520})`;
  zoom.style.visibility = p > .56 ? "hidden" : "visible";
  view.style.opacity = part(p, .04, .2);
  view.style.clipPath = p > .55 ? "none" : `polygon(${GLASS.map(g => `${x + g[0] * w}px ${y + g[1] * w}px`).join(",")})`;
  /* on a wide screen the eyes go from the pedal up to the glove box */
  const sc = mix(big ? 1.12 : 1.3, 1, kit.out(part(p, .1, .95))), up = big ? -mix(.6, .41, kit.ease(part(p, .4, .85))) * (W * 2048 / 1360 * sc - H) : 0;
  vimg.style.transform = `translateY(${up}px) scale(${sc})`;
  sweet.style.opacity = part(p, .4, .52);
});

/* 5 the way out: only when they say. 6 the same car, on the road */
const exit = $("#exit"), ans = $(".ans"), ec = new Car(exit), road = $("#write"), wc = new Car(road, $("#wcar"));
let E = {}, busy = false, gone = false, moving = false;
function layExit() {
  const W = exit.clientWidth, w = wide(), y = $(".road").offsetTop, h2 = $("#exit h2");
  ec.size(w ? Math.min(W * .125, exit.clientHeight * .3) : Math.min(W * .3, (y - h2.offsetTop - h2.offsetHeight + 30) / 2)); wc.size(ec.w);
  const L = ec.long, cx = w ? W * .092 : W * .15, cy = y - L * .5 - 22, g = ec.w * .56;
  exit.style.setProperty("--gl", Math.max(0, cx - g) + "px"); exit.style.setProperty("--gr", cx + g + "px");
  E = { cx, cy, L, R: Math.min(L * .62, W * .3), come: [[cx + W * .16, -L], [cx + W * .06, cy - L * 1.3], [cx, cy - L * .6], [cx, cy]] };
  $(".lane").style.height = (w ? road.clientHeight : $(".end").offsetTop) + "px"; $(".lane").style.bottom = "auto";
  busy = gone = false; ans.textContent = ""; ec.el.style.visibility = ""; ec.wipe(); ec.jump(E.come, 0, 1); wc.el.style.visibility = "hidden";
}
const lane = () => {                                   // where on the road the car is, for this place of the scroll
  const top = road.getBoundingClientRect().top, end = wide() ? $("footer").offsetTop : $(".end").offsetTop;
  return clamp(innerHeight * .4 - top, wc.long * .56, end - wc.long * .56);
};
kit.pass(road, () => { if (gone && !moving) wc.to(E.cx, lane(), Math.PI); }, { soft: .1 });
$("#again").addEventListener("click", async () => {
  if (busy) return; busy = true; ans.textContent = "לא ממהרים";
  if (gone) { gone = false; wc.el.style.visibility = "hidden"; ec.el.style.visibility = ""; ec.last = null; await ec.drive(E.come, 1700); }
  else {
    const { cx, cy, L } = E;
    await ec.drive([[cx, cy], [cx, cy - L * .35], [cx, cy - L * .7]], 800, 0, kit.ease, true);
    await ec.drive(ec.round(L * .12, E.R, L * .12, -1), 2900);
    await ec.drive([[cx, cy - L * .7], [cx, cy - L * .35], [cx, cy]], 700);
  }
  busy = false;
});
async function leave(follow) {
  if (busy || gone) return; busy = moving = true; ans.textContent = "";
  const s0 = scrollY, s1 = Math.max(s0, road.getBoundingClientRect().top + s0 - innerHeight * .12), H = exit.clientHeight;
  wc.el.style.visibility = ""; let was = E.cy;
  await kit.run(follow ? 2300 : 1200, k => {
    const e = kit.ease(k); if (follow) scrollTo(0, mix(s0, s1, e));
    const y = follow ? mix(E.cy, H + lane(), e) : mix(H - E.L, H + lane(), e);
    if (follow) for (let q = was; q < y; q += 12) ec.to(E.cx, q, Math.PI);
    was = y; ec.to(E.cx, y, Math.PI); wc.to(E.cx, y - H, Math.PI);
  });
  ec.el.style.visibility = "hidden"; gone = true; busy = moving = false; wc.to(E.cx, lane(), Math.PI);
}
$("#out").addEventListener("click", () => {
  if (gone) { const s0 = scrollY, s1 = road.getBoundingClientRect().top + s0 - innerHeight * .12; kit.run(700, k => scrollTo(0, mix(s0, s1, kit.ease(k)))); } else leave(true);
});

/* the message, in the visitor's own voice: it is written where it is sent */
const pick = {}, bar = $(".bar"), draft = $(".draft"), wa = $(".wa"), word = $(".wa span"), HI = word.textContent, href = wa.href;
const say = () => {
  const tail = [pick.from, pick.when].filter(Boolean).join(" ו");
  return "היי סיגל, " + (pick.who ? pick.who + ". " : "") + (tail ? tail + ". " : "") + "מתי אפשר לקבוע שיעור?";
};
$$(".set button").forEach(b => b.addEventListener("click", () => {
  const set = b.parentElement, was = b.getAttribute("aria-pressed") === "true";
  set.querySelectorAll("button").forEach(o => o.setAttribute("aria-pressed", "false"));
  pick[set.dataset.k] = was ? "" : b.dataset.t; if (!was) b.setAttribute("aria-pressed", "true");
  draft.textContent = say(); wa.href = kit.wa(say()); leave(false);
}));
let shown = null;
kit.pass(road, () => {
  const r = $(".msg").getBoundingClientRect(), H = innerHeight, any = pick.who || pick.from || pick.when;
  const on = r.top < H * .55 && r.bottom > H * .2;
  if (on === shown) return; shown = on;
  bar.classList.toggle("on", on);
  word.textContent = on || any ? "שלחו לי בוואטסאפ" : HI; wa.href = on || any ? kit.wa(say()) : href;
}, { soft: 0 });

kit.letters.then(() => {
  let w = innerWidth, h = innerHeight;
  layExit(); startLot(true);
  addEventListener("resize", () => { if (innerWidth !== w || Math.abs(innerHeight - h) > 140) { w = innerWidth; h = innerHeight; layExit(); startLot(false); } });
});
