const root = document.documentElement;
root.classList.add("js");

// The bar grows thin on the way down, and stays.
const thin = () => root.classList.toggle("thin", scrollY > 40);
addEventListener("scroll", thin, { passive: true });
thin();

// What the owner told about each tree: "80 ס״מ" stands beside it as a measure.
const size = (i) => (SITE.services[i].notes.match(/\d+ ס״מ/) || [""])[0];
$$(".trees .plate").forEach((p, i) => p.style.setProperty("--cm", parseInt(size(i + 1)) || 50));
const measure = (i) => `<i class="rule" aria-hidden="true"></i><span class="size" aria-hidden="true">${size(i).replace(/\d+/, "<b>$&</b>")}</span>`;

// Photographs settle as they come into sight, once.
const first = $(".stage"), pic = first.querySelector("img");
$(".tree").insertAdjacentHTML("beforeend", measure(0));
const begin = () => requestAnimationFrame(() => first.classList.add("in"));
pic.complete ? begin() : (pic.onload = pic.onerror = begin);
kit.seen(".trees .plate", (e) => e.classList.add("in"), .2);
kit.seen(".photo", (e) => e.classList.add("in"), .15);

// One that is pressed grows large, and is leafed through by hand.
const hall = $(".hall"), track = $(".track"), plates = $$("[data-tree]");
const asks = [$(".say .go"), ...$$(".tag a")];
track.innerHTML = plates.map((p, i) => {
  const s = SITE.services[i], img = p.querySelector("img");
  return `<figure class="one"><div class="pic"><div class="hold"><img src="${img.src}" alt="${img.alt}" loading="lazy">${measure(i)}</div></div><figcaption><b>${s.name}</b><span>${s.notes}</span><span>${s.price}</span><a class="go" href="${i ? asks[i].href : kit.wa(`שלום גד, העץ ״${s.name}״ עדיין אצלך?`)}">${asks[0].querySelector("[data-wa]").outerHTML}<span>לשאול על העץ הזה</span></a></figcaption></figure>`;
}).join("");
const pages = [...track.children];
let at = 0;
const show = (i, how) => { at = clamp(i, 0, pages.length - 1); pages[at].scrollIntoView({ behavior: how, inline: "center", block: "nearest" }); };
const eye = new IntersectionObserver((x) => { for (const e of x) { e.target.classList.toggle("in", e.isIntersecting); if (e.isIntersecting) { at = pages.indexOf(e.target); $(".turn.on").style.visibility = at < pages.length - 1 ? "" : "hidden"; $(".turn.off").style.visibility = at ? "" : "hidden"; } } }, { root: track, threshold: .6 });
pages.forEach((p) => eye.observe(p));
plates.forEach((p, i) => (p.onclick = () => { hall.showModal(); root.style.overflow = "hidden"; show(i, "instant"); }));
const shut = () => hall.close();
hall.onclose = () => { root.style.overflow = ""; plates[at].focus({ preventScroll: true }); };
$(".shut").onclick = shut;
$(".turn.on").onclick = () => show(at + 1, "smooth");
$(".turn.off").onclick = () => show(at - 1, "smooth");
hall.onkeydown = (e) => { if (e.key === "ArrowLeft") { e.preventDefault(); show(at + 1, "smooth"); } if (e.key === "ArrowRight") { e.preventDefault(); show(at - 1, "smooth"); } };
