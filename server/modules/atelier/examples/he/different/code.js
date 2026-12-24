const pile = $(".pile"), books = $$(".b"), field = $("#t"), bar = $(".bar"), say = $(".bar span"), bird = $(".bird"), fly = $(".fl"), head = $(".hd"), shade = $(".shade");

// Every title fills its spine: a short one is set huge, and its book is thick.
for (const t of $$(".b .t:not(input)")) kit.fit(t, { wide: t.closest(".go:not(.tel)") ? 1 : .98 });

// The first screen ends between two books and not through a title: the wall above the pile gives or takes the difference.
const wall = $(".wall"), settle = () => {
  wall.style.height = "";
  const fold = kit.tall() - 58, h = wall.offsetHeight, ends = books.map((b) => b.getBoundingClientRect().bottom + scrollY + 10 - fold);
  const by = ends.filter((e) => h - e >= 118).reduce((a, e) => (Math.abs(e) < Math.abs(a) ? e : a), 1e9);
  if (by < 1e9) wall.style.height = h - by + "px";
};
kit.letters.then(() => requestAnimationFrame(settle));
let wide = innerWidth; addEventListener("resize", () => { if (innerWidth !== wide) { wide = innerWidth; requestAnimationFrame(settle); } });

// The pile is only a pile. Whoever goes down it quickly sees the books slip out of line and settle.
let push = 0, speed = 0, y0 = scrollY;
const loose = kit.loop(pile, (dt) => {
  speed += (-push * 210 - speed * 15) * dt; push += speed * dt;
  for (const b of books) b.style.setProperty("--s", (push * b.dataset.w).toFixed(2) + "px");
  return Math.abs(push) > .05 || Math.abs(speed) > .6;
});
const shake = (n) => { speed = clamp(speed + n, -420, 420); loose.wake(); };
addEventListener("scroll", () => { const d = scrollY - y0; y0 = scrollY; shake(clamp(d, -60, 60) * 4.4); }, { passive: true });

// The pigeon. It comes with the page, tilts its head at every letter, and carries the question away.
const wings = $$(".near, .far");
const flight = (ms, from, to, bend) => {
  bird.classList.add("up");
  return kit.run(ms, (k) => {
    fly.style.transform = `translate(${mix(from[0], to[0], k)}px, ${mix(from[1], to[1], k) - Math.sin(k * Math.PI) * bend}px)`;
    const f = Math.cos(k * ms / 26); wings.forEach((w, i) => (w.style.transform = `scaleY(${(f * .85 + .15).toFixed(3)}) rotate(${i ? 8 : 0}deg)`));
  }, (t) => t).then(() => { bird.classList.remove("up"); });
};
const mail = $(".ml");
let away = false;
const land = () => { mail.style.visibility = "hidden"; return flight(1000, [-260, -240], [0, 0], -30).then(() => { mail.style.visibility = ""; fly.style.transform = ""; shake(230); }); };
fly.style.transform = "translate(-900px,-900px)";
kit.letters.then(land);

const plain = say.textContent, first = bar.href;
const size = () => { const n = field.value.length; field.style.fontSize = n > 17 ? `calc(var(--u) * ${Math.max(3.9, 8.6 * 17 / n).toFixed(2)})` : ""; };
field.addEventListener("input", () => {
  const title = field.value.trim();
  size(); head.classList.toggle("a"); head.classList.toggle("b", !head.classList.contains("a")); shake(60);
  bar.href = title ? kit.wa(`היי יונה, יש לך את "${title}"?`) : first;
  say.textContent = title ? `לשאול אם יש את "${title}"` : plain;
});
field.addEventListener("keydown", (e) => { if (e.key === "Enter") { field.blur(); shake(300); } });
bar.addEventListener("click", () => { if (away) return; away = true; flight(1300, [0, 0], [520, -620], 60).then(() => { fly.style.transform = "translate(-900px,-900px)"; setTimeout(() => land().then(() => (away = false)), 1600); }); });

// What was left inside: a slip hangs out of the pages, comes out, and goes back to where it was found.
let open = null;
const place = (o, k) => {
  const a = kit.ease(part(k, 0, .5)), b = kit.ease(part(k, .38, 1)), s = o.el.style;
  s.zIndex = k > .45 ? 5 : -1;
  s.clipPath = `inset(${((1 - a) * o.hid * 100).toFixed(2)}% -12% -12% -12%)`;
  s.transform = `translate(${(o.x * b).toFixed(1)}px, ${mix(o.drop * a, o.y, b).toFixed(1)}px) rotate(${mix(o.tilt, o.tilt * -.5, b).toFixed(2)}deg) scale(${mix(o.k, o.big, b).toFixed(3)})`;
};
const close = () => { const o = open; if (!o) return; open = null; shade.classList.remove("on"); o.by.setAttribute("aria-expanded", "false"); o.el.setAttribute("aria-hidden", "true"); kit.run(620, (k) => place(o, 1 - k), (t) => t).then(() => { o.el.removeAttribute("style"); o.el.style.cssText = o.css; o.book.style.zIndex = ""; shake(-160); }); };
const pull = (by) => {
  close();
  const el = by.parentElement.querySelector(".slip"), book = el.closest(".b"), css = el.style.cssText, st = getComputedStyle(el), u = book.offsetWidth ? parseFloat(getComputedStyle(pile).width) / 100 : 1, w = el.offsetWidth, h = el.offsetHeight, k = parseFloat(st.getPropertyValue("--k")), peek = parseFloat(el.style.getPropertyValue("--peek")) * u;
  const box = book.getBoundingClientRect(), left = box.left + el.offsetLeft, foot = box.bottom + peek, room = innerHeight - 58, big = Math.min(innerWidth > innerHeight ? 1.7 : 1.08, room * .88 / h);
  const o = open = { el, by, book, css, k, tilt: parseFloat(el.style.getPropertyValue("--tilt")), hid: 1 - (peek + 4 * u) / k / h, drop: h * k - peek, x: innerWidth / 2 - (left + w / 2), y: room / 2 + h * big / 2 - foot, big };
  book.style.zIndex = 30; shade.classList.add("on"); by.setAttribute("aria-expanded", "true"); el.setAttribute("aria-hidden", "false"); shake(260);
  kit.run(900, (t) => { if (open === o) place(o, t); }, (t) => t);
};
for (const by of $$(".grab")) by.onclick = () => (open?.by === by ? close() : pull(by));
shade.onclick = close;
addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
addEventListener("scroll", () => { if (open && Math.abs(scrollY - (open.at ??= scrollY)) > innerHeight * .22) close(); }, { passive: true });
