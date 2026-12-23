// Every line of the chart is exactly as wide as the one above it, so only the size of the letters changes.
for (const s of [".r2 b", ".r3 b", ".r4 b", ".r5 b", ".r6 b"]) kit.fit($(s), { wide: .98 });

// The shekel sign of this typeface reads like two letters: a plainer one stands in for it.
for (const e of $$("bdi")) e.innerHTML = e.innerHTML.replace("₪", '<span class="nis">₪</span>');

// "One, or two?" The first lens is a little soft, the second is sharp, and it always ends on the sharp one.
const room = $(".lens"), eyes = $$(".eye"), say = $(".say");
let turn = 0;
const lens = (i) => { eyes.forEach((e, n) => e.classList.toggle("on", n === i)); room.classList.toggle("soft", i === 0); };
const ask = () => { const me = ++turn; lens(0); setTimeout(() => { if (me === turn) lens(1); }, 1300); };
// A visitor who answers gets an answer.
eyes.forEach((e, i) => e.onclick = () => { turn++; lens(i); say.textContent = i ? "שתיים. רשמתי." : "אחת? בטוחים?"; });
kit.seen($(".specs"), ask);

// At the red and the green, the green half is the button: the bar makes way for it.
new IntersectionObserver((x) => $(".bar").classList.toggle("off", x.at(-1).isIntersecting), { rootMargin: "0px 0px -30% 0px" }).observe($(".half.green"));
