const finds = $$(".finds li"), marks = $$(".mark"), way = $(".way"), reach = $(".reach"), me = $(".me"), sum = $(".sum"), digits = $(".sum b");
const STOPS = [0.0639,0.2572,0.3299,0.6454,0.8697,1];
const wide = () => innerWidth >= innerHeight;
const all = way.getTotalLength();
const costs = finds.map((li) => +li.dataset.s);

// He walks as far as the page has come: from the door to a fault, a moment beside it, and on to the next one.
kit.pass($(".tour"), () => {
  const H = innerHeight, floor = wide() ? H * .56 : H - 58 - (H * .46 - 58) * .42;   // where the words are read
  let at = 0, got = 0;
  finds.forEach((li, i) => {
    const r = li.getBoundingClientRect(), k = clamp((floor + r.height * .62 - (r.top + r.height * .5)) / (r.height * .62));   // 0: its words have just come, 1: they stand in the middle
    const go = part(k, 0, .7), ring = part(k, .62, .95), a = i ? STOPS[i - 1] : 0;
    if (k > 0) at = mix(a, STOPS[i], kit.ease(go));
    marks[i].style.setProperty("--o", 1 - ring); marks[i].style.setProperty("--t", ring > .5 ? 1 : 0);
    got += costs[i] * kit.ease(part(k, .7, 1));
  });
  const p = way.getPointAtLength(all * at);
  reach.style.setProperty("--left", 1 - at); me.setAttribute("cx", p.x); me.setAttribute("cy", p.y);
  sum.style.opacity = got > 0 ? 1 : 0; digits.textContent = Math.round(got / 100) * 100 >= 1000 ? (Math.round(got / 100) * 100).toLocaleString("en-US") : Math.round(got / 100) * 100;
}, { soft: .1 });
