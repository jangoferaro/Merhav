/**
 * What every page made in the workshop starts with: a handful of helpers, and a few rules that keep a page from
 * breaking. None of it has a look of its own: whatever a visitor sees comes from the designer. The helpers are the
 * parts that are easy to get wrong (a scene that follows the scroll without jumping when a phone's address bar hides,
 * a drawing that works under a finger while the page still scrolls, words sized to the window), so the designer's code
 * can be about the idea.
 */

/** Before the page's own CSS, so anything in it can be changed there. */
export const BASE_CSS = `*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;overflow-x:clip;-webkit-font-smoothing:antialiased}
h1,h2,h3,p,ul,ol,figure,fieldset{margin:0;padding:0;border:0;min-width:0}
ul,ol{list-style:none}
img,canvas,svg,video{display:block;max-width:100%}
img{height:auto}
a{color:inherit}
button,input,textarea,select{font:inherit;color:inherit;letter-spacing:inherit}
button{cursor:pointer}
:where(a[data-small]){display:inline-block;margin-inline-end:1.4em}
:where([data-ai]){display:inline-block}
[hidden]{display:none!important}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition:none!important;scroll-behavior:auto!important}}`;

/**
 * Runs before the page's own code. Its description for the designer is KIT_GUIDE below: change both together.
 * Scenes glide after the scroll by the clock, not by the frame, so a slow phone is not late for longer; and one that is
 * out of sight is at its end at once, because what it moved over the whole page would lie over the next one.
 */
export const KIT_JS = `const kit = (() => {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const part = (p, a, b) => clamp((p - a) / (b - a));
  const ease = (t) => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const out = (t) => 1 - (1 - t) ** 3;
  // The height of the screen that does not change while a phone's address bar comes and goes.
  const gauge = document.createElement("div"); gauge.style.cssText = "position:fixed;top:0;height:100svh;width:0;visibility:hidden;pointer-events:none"; document.documentElement.append(gauge);
  const tall = () => gauge.offsetHeight || innerHeight;
  // Pictures further down may wait until the page itself has loaded, but not longer: one that is parked off the screen would never come, least of all inside a frame, and whatever waits for it would never start.
  addEventListener("load", () => { for (const i of $$("img[loading=lazy]")) i.loading = "eager"; });
  const rows = []; let asked = false, then = 0;
  const step = (now) => {
    asked = false; const h = tall(), late = then ? Math.min(100, now - then) / 16.7 : 1; let more = false; then = now;
    for (const r of rows) { const b = r.el.getBoundingClientRect(); r.to = r.pin ? clamp(-b.top / Math.max(1, b.height - h)) : clamp((h - b.top) / (h + b.height)); r.away = b.bottom <= 0 || b.top >= innerHeight; }
    for (const r of rows) {
      const first = r.at === null; r.at = first || calm || !r.soft || r.away || Math.abs(r.to - r.at) < .0004 ? r.to : mix(r.at, r.to, 1 - (1 - r.soft) ** late);
      if (first || r.at !== r.was) { r.was = r.at; r.fn(r.at, r.el); }
      if (r.at !== r.to) more = true;
    }
    if (more) ask(); else then = 0;
  };
  const ask = () => { if (!asked) { asked = true; requestAnimationFrame(step); } };
  addEventListener("scroll", ask, { passive: true }); addEventListener("resize", ask);
  const follow = (pin) => (el, fn, o = {}) => { for (const e of typeof el === "string" ? $$(el) : [el]) if (e) rows.push({ el: e, fn, pin, soft: o.soft ?? .18, at: null, to: 0, was: null }); ask(); };
  const seen = (el, fn, share = .35) => { for (const e of typeof el === "string" ? $$(el) : [el]) { const w = new IntersectionObserver((x) => { if (x.some((i) => i.isIntersecting)) { w.disconnect(); fn(e); } }, { threshold: share, rootMargin: "0px 0px -4% 0px" }); w.observe(e); } };
  const hand = (el, on) => {
    el = typeof el === "string" ? $(el) : el; if (!el) return; if (!el.style.touchAction) el.style.touchAction = "pan-y"; el.style.userSelect = el.style.webkitUserSelect = "none";
    let held = false, last = null; const own = (e) => { const c = e.target.closest?.("a,button,input,textarea,select,label"); return !!c && c !== el && el.contains(c); };
    const at = (e) => { const b = el.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, p = { x, y, u: x / b.width, v: y / b.height, w: b.width, h: b.height, dx: last ? x - last.x : 0, dy: last ? y - last.y : 0, held, mouse: e.pointerType === "mouse", event: e }; last = p; return p; };
    const end = (e) => { if (!held) return; held = false; on.up?.(at(e)); last = null; };
    el.addEventListener("pointerdown", (e) => { if (own(e) || e.button) return; held = true; last = null; on.down?.(at(e)); });
    el.addEventListener("pointermove", (e) => { if (own(e) && !held) { last = null; return; } if (held || e.pointerType === "mouse") on.move?.(at(e)); });
    el.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !held) { last = null; on.leave?.(); } });
    addEventListener("pointerup", end); addEventListener("pointercancel", end);
  };
  const canvas = (c, draw) => {
    c = typeof c === "string" ? $(c) : c; const x = c.getContext("2d"), me = { c, x, w: 0, h: 0, d: 1, draw: () => { x.setTransform(me.d, 0, 0, me.d, 0, 0); draw?.(x, me.w, me.h, me); } };
    const size = () => { const w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio || 1, 2); if (!w || !h || (w === me.w && h === me.h && d === me.d)) return; Object.assign(me, { w, h, d }); c.width = Math.round(w * d); c.height = Math.round(h * d); me.draw(); };
    new ResizeObserver(size).observe(c); size(); return me;
  };
  const loop = (el, fn) => {
    el = typeof el === "string" ? $(el) : el; let on = false, live = true, was = 0, id = 0;
    const go = (t) => { id = 0; if (!on || !live) return; const dt = clamp(was ? t - was : 16, 1, 48); was = t; if (fn(dt / 1000, t / 1000) === false) { live = false; return; } id = requestAnimationFrame(go); };
    const start = () => { if (!id && on && live) { was = 0; id = requestAnimationFrame(go); } };
    new IntersectionObserver((e) => { on = e.at(-1).isIntersecting; start(); }).observe(el);
    return { wake: () => { live = true; start(); }, stop: () => { live = false; } };
  };
  const run = (ms, fn, curve = out) => new Promise((ok) => { if (calm || ms <= 0) { fn(1); return ok(); } const a = performance.now(); const go = (t) => { const k = clamp((t - a) / ms); fn(curve(k)); k < 1 ? requestAnimationFrame(go) : ok(); }; requestAnimationFrame(go); });
  const photos = {}; const photo = (name) => (photos[name] ??= new Promise((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => no(new Error("no picture: " + name)); i.src = SITE.img[name]; }));
  const letters = document.fonts.ready;
  const split = (el, by = "letter") => {
    el = typeof el === "string" ? $(el) : el; const text = el.textContent.replace(/\\s+/g, " ").trim(); if (!/^(H[1-6]|P|A|BUTTON|LI)$/.test(el.tagName)) el.setAttribute("role", "text"); el.setAttribute("aria-label", text); el.textContent = "";
    const all = []; for (const [n, w] of text.split(" ").entries()) { if (n) el.append(" "); const word = document.createElement("span"); word.setAttribute("aria-hidden", "true"); word.style.cssText = "display:inline-block;white-space:nowrap"; el.append(word); if (by === "word") { word.textContent = w; all.push(word); } else for (const ch of w) { const s = document.createElement("span"); s.style.display = "inline-block"; s.textContent = ch; word.append(s); all.push(s); } }
    return all;
  };
  const fit = (el, o = {}) => {
    el = typeof el === "string" ? $(el) : el; const go = () => { const p = getComputedStyle(el.parentElement), room = (el.parentElement.clientWidth - parseFloat(p.paddingLeft) - parseFloat(p.paddingRight)) * (o.wide ?? 1); if (!(room > 0)) return; const was = el.style.cssText; el.style.cssText = was + ";transition:none!important;font-size:100px;width:max-content;max-width:none;white-space:" + (o.lines ? "normal" : "nowrap"); const q = el.getBoundingClientRect(), turned = Math.abs(q.width - el.offsetWidth) > 1 || Math.abs(q.height - el.offsetHeight) > 1, w = turned ? el.offsetWidth : q.width, h = turned ? el.offsetHeight : q.height; el.style.cssText = was; const size = Math.min(100 * room / w, o.tall ? 100 * o.tall * tall() / h : 1e9, o.max ?? 1e9); el.style.fontSize = size.toFixed(2) + "px"; o.done?.(size); };
    letters.then(go); go(); let w = innerWidth; addEventListener("resize", () => { if (innerWidth !== w || !matchMedia("(pointer:coarse)").matches) { w = innerWidth; go(); } }); return go;
  };
  const wa = (text) => SITE.wa.replace("%01", encodeURIComponent(text));
  addEventListener("click", (e) => { const a = e.target.closest?.('a[href^="https://wa.me/"]'); if (a) { a.target = "_blank"; a.rel = "noopener"; } }, true);
  const soften = (set, ms = 600) => { let at = null, to = null, id = 0; return (v, now) => {
    if (v === to && !(now && at !== to)) return; to = v; cancelAnimationFrame(id);
    if (at === null || now) return void set(at = v);
    const a = at, t0 = performance.now(), go = (t) => { const k = clamp((t - t0) / ms); set(at = k < 1 ? mix(a, v, ease(k)) : v); if (k < 1) id = requestAnimationFrame(go); };
    id = requestAnimationFrame(go);
  }; };
  return { calm, soften, $, $$, clamp, mix, part, ease, out, tall, pin: follow(true), pass: follow(false), seen, hand, canvas, loop, run, photo, letters, split, fit, wa };
})();
const { $, $$, clamp, mix, part } = kit;
`;

/** The same helpers, told to the designer. */
export const KIT_GUIDE = `Your code runs after these are ready (no libraries, no network; everything else is plain browser JavaScript):
- SITE: the facts, for code. SITE.name, SITE.phone, SITE.hours, SITE.area, SITE.address, SITE.services[0].name / .price ("180 ₪") / .amount (180) / .duration / .notes, SITE.faq[0].q / .a, SITE.img.door (the address of a picture).
- $(selector), $$(selector), clamp(v, 0, 1), mix(a, b, t), part(p, .2, .5) (how far p has come between .2 and .5, from 0 to 1), kit.ease(t), kit.out(t).
- kit.pin(section, (p) => …): p goes 0 to 1 while a section taller than the screen passes. Give the section a height (260svh) and put in it a stage with position:sticky; top:0; height:100svh; overflow:clip. Set transform, opacity, clip-path or a CSS variable from p; nothing that makes the page lay itself out again.
- kit.pass(el, (p) => …): p goes 0 to 1 from the moment el enters at the bottom until it leaves at the top.
  Both glide a little after the wheel; { soft: 0 } makes them exact, { soft: .1 } softer.
- kit.seen(el, (el) => …, .35): once, when that share of it is on the screen.
- kit.hand(el, { down, move, up, leave }): mouse and finger alike, and the page still scrolls under a finger that moves up or down. Each gets { x, y, dx, dy, u, v (0 to 1 inside el), w, h, held, mouse }. With a mouse, move comes without pressing too (held says which).
- kit.canvas(canvas, (x, w, h) => …): a sharp canvas at any size, in CSS pixels; draws again when its size changes. Returns { x, w, h, d, draw() }.
- kit.loop(el, (dt, t) => …): every frame while el is on the screen (dt, t in seconds); return false when there is nothing left to move, and .wake() starts it again. Never leave one running for decoration.
- kit.run(600, (k) => …): one movement of 600 ms, k from 0 to 1; returns a promise.
- kit.photo("door"): a promise of the picture, for drawing on a canvas (its pixels can be read).
- kit.split(el) or kit.split(el, "word"): wraps every letter or word so it can move by itself; a screen reader still reads the line whole. Returns the spans.
- kit.fit(el, { wide: 1, tall: .4 }): sets the font size so that the line is exactly as wide as its column (the parent without its padding), and no taller than that share of the screen.
- kit.wa("the message"): the WhatsApp link with that message, for a message the visitor puts together: link.href = kit.wa(text).
- kit.calm: true when the visitor asked their device for less movement: show the end state, and nothing moves by itself or flies towards them. Css transitions do not run then, so nothing may wait for one to end. Many phones ask for this, so it is a page people really see: where a scene has several states, it passes from one to the next softly, never in a single frame, which looks broken. A scene that only stands needs less way than one that moves: in @media (prefers-reduced-motion: reduce) give its section some 60svh for each state and 100svh more, or a visitor scrolls and nothing happens.
- const to = kit.soften((v) => draw(v), 600); to(1): passes from the last value to this one in a short, soft passage, also with kit.calm. to(1, true): at once (the scene is out of sight). With kit.calm give it a few standing states as the scroll goes on, and let a fade take the place of a zoom or a flight.
- kit.letters: a promise that the typefaces are here (measure text only after it).
The page starts with: box-sizing border-box everywhere, no margins on body, headings, paragraphs and lists, pictures as blocks that never pass their column, links and buttons in the text's colour, and a class "sr" for words only a screen reader reads.`;
