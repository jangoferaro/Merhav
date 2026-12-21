// Swim, direction 3 (conceptual motion design): the sentence is the grip.
// "אני מחזיק ביד של אמא." → "...ביד של רוני." → the camera tilts down to the pool wall: "אני מחזיק"
// hangs from the edge, the top of every letter folded over it like a finger. The five letters of
// "מחזיק" let go one by one (each unfolds and slips into the water); the word breaks into bubbles
// that build "שוחה"; "אני" lets go last. "אני שוחה." Then down into the water for the promise.
// Colour logic: the warm dark room is the land (Mom, amber); the glowing water is Roni's (aqua).
window.scene = (() => {
  const W = 1080, H = 1920;
  const CREAM = "#fff4e2", AMBER = "#ffbe73", AQUA = "#8ff0e6";
  const F = (w, px) => `${w} ${px}px "Fredoka"`;
  const BIG = 226;
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const ease = (a, b, t) => { const p = clamp((t - a) / (b - a)); return p * p * (3 - 2 * p); };
  const easeOut = (a, b, t) => { const p = clamp((t - a) / (b - a)); return 1 - Math.pow(1 - p, 3); };
  const lerp = (a, b, p) => a + (b - a) * p;
  let ctx, octx, R;

  function layout(text, font) {
    ctx.font = font;
    const ws = [...text].map((c) => ctx.measureText(c).width);
    const total = ws.reduce((a, b) => a + b, 0);
    let x = total / 2;
    return { total, letters: [...text].map((ch, i) => { const cx = x - ws[i] / 2; x -= ws[i]; return { ch, dx: cx, w: ws[i] }; }) };
  }
  // One letter on its own canvas, with where its ink starts and ends (for the fold).
  function sprite(ch, font, color) {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    g.font = font;
    const m = g.measureText(ch);
    c.width = Math.ceil(m.width + 60); c.height = 420;
    g.font = font; g.fillStyle = color; g.textBaseline = "alphabetic"; g.textAlign = "center";
    g.fillText(ch, c.width / 2, 300);
    // The same letter in the shade, for the part that lies folded over the edge.
    const d = document.createElement("canvas"); d.width = c.width; d.height = c.height;
    const h = d.getContext("2d"); h.drawImage(c, 0, 0); h.globalCompositeOperation = "source-atop"; h.fillStyle = "rgba(150,110,75,0.5)"; h.fillRect(0, 0, d.width, d.height);
    return { c, shade: d, base: 300, top: 300 - m.actualBoundingBoxAscent, bottom: 300 + m.actualBoundingBoxDescent };
  }

  // Coping geometry (world y: the water surface is 0, up is negative).
  const LIP = -64, TOPFACE = 34; // the front face runs from LIP to +10; the top face, seen from a little above, is TOPFACE tall
  const releaseAt = [6.65, 6.35, 6.05, 5.72, 5.35]; // מ ח ז י ק: the last letter lets go first, then faster and faster
  const ANI = 7.95;
  let A, BAma, BRoni, FINAL, sprites, swPts, burst = [], relBubbles = [], drops = [];

  function waterY(t) {
    const y = lerp(0.79, 0.47, ease(3.2, 4.5, t));
    return lerp(y, 0.05, ease(9.6, 11.0, t));
  }

  return {
    seconds: 13.2,
    async setup(c, _w, o) {
      ctx = c; octx = o; R = Cinema.rng(7);
      A = layout("אני מחזיק", F(700, BIG));
      BAma = layout("ביד של אמא.", F(600, 124));
      BRoni = layout("ביד של רוני.", F(600, 124));
      FINAL = layout("אני שוחה.", F(700, BIG));
      sprites = A.letters.map((L) => (L.ch === " " ? null : sprite(L.ch, F(700, BIG), CREAM)));
      const sw = FINAL.letters.slice(4);
      const swCenter = (sw[0].dx + sw[sw.length - 1].dx) / 2;
      swPts = Cinema.glyphPoints("שוחה.", F(700, BIG), 540 + swCenter, 1000, 7, 3).map(([x, y]) => [x - 540, y - 1000]);
      const per = [];
      for (let k = 4; k <= 8; k++) per.push(Cinema.glyphPoints(A.letters[k].ch, F(700, BIG), 540, 1000, 7, 10 + k).map(([x, y]) => [x - 540, y - 1000]));
      swPts.forEach((p, i) => {
        const k = i % 5, src = per[k][Math.floor(R() * per[k].length)] || [0, 0];
        burst.push({ k: k + 4, src, dst: p, delay: R() * 0.35, swirl: (R() - 0.5) * 240, r: 2.6 + R() * 3 });
      });
      for (let k = 4; k <= 8; k++) for (let j = 0; j < 10; j++) relBubbles.push({ k, dx: (R() - 0.5) * A.letters[k].w * 0.8, delay: R() * 0.45, speed: 260 + R() * 260, r: 3 + R() * 6, wob: R() * 6 });
      for (let j = 0; j < 26; j++) drops.push({ vx: (R() - 0.5) * 620, vy: -(520 + R() * 760), r: 2.5 + R() * 6 });
    },
    frame(t) {
      const wy = waterY(t), wl = wy * H, Y = (y) => wl + y;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.filter = "none"; ctx.globalAlpha = 1;

      // ── The room: warm and dark, lamps far away and out of focus.
      const g = ctx.createLinearGradient(0, Y(-1700), 0, wl);
      g.addColorStop(0, "#120d0a"); g.addColorStop(0.7, "#2a1d15"); g.addColorStop(1, "#3d2b1f");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, Math.max(0, wl));
      ctx.filter = "blur(30px)";
      const r0 = Cinema.rng(11);
      for (let i = 0; i < 16; i++) {
        const x = r0() * W, y = Y(-240 - r0() * 1500), rad = 26 + r0() * 80, a = 0.25 + r0() * 0.45;
        ctx.fillStyle = `rgba(255,${170 + Math.floor(r0() * 50)},${90 + Math.floor(r0() * 50)},${a})`;
        ctx.beginPath(); ctx.arc(x + Math.sin(t * 0.25 + i) * 5, y, rad, 0, 7); ctx.fill();
      }
      ctx.filter = "none";

      // ── The wall under water: deep, quiet tiles; a pool lamp glowing in it.
      const wg = ctx.createLinearGradient(0, Y(0), 0, Y(1800));
      wg.addColorStop(0, "#3aa3a6"); wg.addColorStop(0.45, "#1d6f78"); wg.addColorStop(1, "#0b3a46");
      ctx.fillStyle = wg; ctx.fillRect(0, Y(0), W, H);
      ctx.filter = "blur(1.6px)";
      ctx.strokeStyle = "rgba(8,50,60,0.28)"; ctx.lineWidth = 4;
      for (let x = 14; x < W + 120; x += 124) { ctx.beginPath(); ctx.moveTo(x, Y(10)); ctx.lineTo(x, H + 2000); ctx.stroke(); }
      for (let y = 10 + 124; Y(y) < H + 124; y += 124) { ctx.beginPath(); ctx.moveTo(0, Y(y)); ctx.lineTo(W, Y(y)); ctx.stroke(); }
      ctx.filter = "none";
      const lx = 860, ly = Y(560);
      const halo = ctx.createRadialGradient(lx, ly, 10, lx, ly, 420);
      halo.addColorStop(0, "rgba(255,246,214,0.95)"); halo.addColorStop(0.12, "rgba(255,236,190,0.6)"); halo.addColorStop(0.45, "rgba(160,240,230,0.18)"); halo.addColorStop(1, "rgba(160,240,230,0)");
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(lx, ly, 420, 0, 7); ctx.fill();
      ctx.fillStyle = "rgba(255,250,235,0.95)"; ctx.beginPath(); ctx.arc(lx, ly, 46, 0, 7); ctx.fill();
      const sh = ctx.createLinearGradient(0, Y(10), 0, Y(110));
      sh.addColorStop(0, "rgba(4,30,38,0.45)"); sh.addColorStop(1, "rgba(4,30,38,0)");
      ctx.fillStyle = sh; ctx.fillRect(0, Y(10), W, 100);

      // ── The edge: a stone top in the lamp light, its front face in shade.
      const top = ctx.createLinearGradient(0, Y(LIP - TOPFACE), 0, Y(LIP));
      top.addColorStop(0, "#5c4a3b"); top.addColorStop(1, "#8a7560");
      ctx.fillStyle = top; ctx.fillRect(0, Y(LIP - TOPFACE), W, TOPFACE);
      const face = ctx.createLinearGradient(0, Y(LIP), 0, Y(10));
      face.addColorStop(0, "#4a3b2f"); face.addColorStop(1, "#2e241c");
      ctx.fillStyle = face; ctx.fillRect(0, Y(LIP), W, 10 - LIP);
      ctx.fillStyle = "rgba(255,214,160,0.55)"; ctx.fillRect(0, Y(LIP) - 2, W, 3);

      // ── Line B: "ביד של אמא." → "ביד של רוני." (Mom up to the warm room; Roni up out of the water), then it goes.
      const swap = ease(1.7, 2.6, t), out = ease(3.2, 3.9, t), intro = ease(0.15, 0.7, t);
      const by = Y(-470) + lerp(0, -40, out);
      ctx.font = F(600, 124); ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
      for (let i = 0; i < 6; i++) {
        const L = BAma.letters[i], L2 = BRoni.letters[i];
        ctx.globalAlpha = (1 - out) * intro; ctx.fillStyle = CREAM;
        ctx.fillText(L.ch, 540 + lerp(L.dx, L2.dx, swap) - out * 1100, by + (1 - intro) * 24);
      }
      BAma.letters.slice(6).forEach((L, j) => {
        const up = easeOut(1.7 + j * 0.06, 2.6 + j * 0.06, t);
        ctx.globalAlpha = (1 - up) * intro; ctx.fillStyle = AMBER;
        ctx.save(); ctx.translate(540 + L.dx, by - up * 560 + (1 - intro) * 24); ctx.rotate(-up * 0.22); ctx.fillText(L.ch, 0, 0); ctx.restore();
      });
      BRoni.letters.slice(6).forEach((L, j) => {
        const p = easeOut(2.0 + j * 0.07, 3.0 + j * 0.07, t);
        if (p <= 0) return;
        ctx.globalAlpha = 1 - out; ctx.fillStyle = AQUA;
        ctx.fillText(L.ch, 540 + L.dx - out * 1100, lerp(Y(260), by, p));
      });
      ctx.globalAlpha = 1;

      // ── Line A: in the air; then hanging from the edge, the top of each letter folded over it; then letting go.
      const down = ease(3.3, 4.6, t), fear = ease(4.6, 5.25, t), glide = ease(8.8, 9.8, t);
      const ripples = [];
      const fy = Y(360);
      A.letters.forEach((L, k) => {
        const S = sprites[k];
        if (!S) return;
        const rel = k >= 4 ? releaseAt[k - 4] : ANI;
        const inkH = S.bottom - S.top;
        const foldAt = S.top + inkH * 0.3; // the fold line, in the sprite
        // Where the fold line sits: in the air (no fold), then on the edge's lip.
        let x = 540 + L.dx, fold = 0, rot = 0, alpha = ease(0, 0.5, t);
        let yFold = lerp(Y(-700) - (S.base - foldAt), Y(LIP), down) + (down >= 1 ? 2.5 * Math.sin(t * 2.1 + k * 0.8) : 0);
        fold = ease(4.1, 4.6, t);
        if (t < rel && t > 4.6) { const a = 3.0 * fear * (1 + 0.6 * Math.sin(t * 3)); x += a * Math.sin(t * 47 + k * 3.1); yFold += a * 0.5 * Math.cos(t * 53 + k); }
        if (t >= rel) {
          const dt = t - rel;
          fold *= 1 - easeOut(rel, rel + 0.28, t); // the finger straightens as it slips
          ripples.push({ x: (540 + L.dx) / W, t0: rel + 0.12, amp: k >= 4 ? 0.006 : 0.012, speed: 0.33 });
          if (k >= 4) {
            yFold += 210 * (1 - Math.exp(-dt * 1.9)) + 30 * easeOut(rel, rel + 0.25, t);
            rot = (k % 2 ? 1 : -1) * 0.28 * (1 - Math.exp(-dt * 1.3));
            x += (k - 6) * 14 * (1 - Math.exp(-dt));
            alpha = 1 - ease(7.1, 7.4, t);
          } else {
            const p = easeOut(rel + 0.1, rel + 1.0, t);
            const fk = FINAL.letters[k];
            x = lerp(x, 540 + fk.dx, p);
            yFold = lerp(yFold, fy - (S.base - foldAt), p) + Math.sin(dt * 2) * 4 * (1 - p);
          }
        }
        if (glide > 0 && k < 3) x -= glide * 70;
        if (alpha <= 0) return;
        L.now = { x, y: yFold + (S.base - foldAt), rot };
        ctx.globalAlpha = alpha;
        ctx.save(); ctx.translate(x, yFold); ctx.rotate(rot);
        const cx = -S.c.width / 2;
        // The hanging part, from the fold down.
        ctx.drawImage(S.c, 0, foldAt, S.c.width, S.c.height - foldAt, cx, 0, S.c.width, S.c.height - foldAt);
        // The folded part: lies on the top face (squashed and shaded), or stands up again as it straightens.
        const hTop = foldAt - (S.top - 10);
        const squash = lerp(1, TOPFACE / hTop, fold);
        ctx.drawImage(fold > 0.5 ? S.shade : S.c, 0, S.top - 10, S.c.width, hTop, cx, -hTop * squash, S.c.width, hTop * squash);
        ctx.restore();
      });
      ctx.globalAlpha = 1;

      relBubbles.forEach((b) => {
        const rel = releaseAt[b.k - 4], dt = t - rel - 0.15 - b.delay;
        if (dt < 0 || dt > 2.2) return;
        const L = A.letters[b.k];
        const y = Y(150) - b.speed * dt;
        if (y < Y(6)) return;
        bubble(540 + L.dx + b.dx + Math.sin(dt * 7 + b.wob) * 6, y, b.r * (1 - dt * 0.15), 0.8);
      });

      // ── "מחזיק" breaks into bubbles that build "שוחה."
      burst.forEach((p) => {
        const a = 7.1 + p.delay, b = 8.4 + p.delay * 0.6;
        if (t < a) return;
        const L = A.letters[p.k], n = L.now || { x: 540 + L.dx, y: Y(250), rot: 0 };
        const c = Math.cos(n.rot), s = Math.sin(n.rot);
        const sx = n.x + p.src[0] * c - p.src[1] * s, sy = n.y + p.src[0] * s + p.src[1] * c;
        const q = ease(a, b, t);
        const x = lerp(sx, 540 + p.dst[0] - glide * 70, q) + Math.sin(q * Math.PI) * p.swirl;
        const y = lerp(sy, fy + p.dst[1], q) - Math.sin(q * Math.PI) * 90 + (q >= 1 ? Math.sin(t * 5 + p.swirl) * 1.2 : 0);
        const fade = 1 - ease(8.8, 9.25, t);
        if (fade > 0) bubble(x, y, p.r * (0.9 + 0.3 * (1 - q)), 0.85 * fade);
      });
      const solid = ease(8.75, 9.2, t);
      if (solid > 0) {
        ctx.globalAlpha = solid; ctx.fillStyle = CREAM; ctx.font = F(700, BIG); ctx.textAlign = "center";
        FINAL.letters.slice(4).forEach((L) => ctx.fillText(L.ch, 540 + L.dx - glide * 70, fy));
        ctx.globalAlpha = 1;
      }
      if (glide > 0 && glide < 1) for (let i = 0; i < 28; i++) {
        const r1 = Cinema.rng(100 + i);
        bubble(540 + FINAL.total / 2 - glide * 70 + 20 + r1() * 170, fy - 140 + r1() * 160 - (t - 8.8) * 70 * r1(), 2 + r1() * 4, 0.6 * (1 - glide));
      }

      const sd = t - ANI - 0.1;
      if (sd > 0 && sd < 1.2) drops.forEach((d) => {
        const x = 540 + A.letters[1].dx + d.vx * sd, y = Y(-8) + d.vy * sd + 0.5 * 2700 * sd * sd;
        if (y < Y(-4)) { ctx.fillStyle = "rgba(235,250,255,0.85)"; ctx.beginPath(); ctx.arc(x, y, d.r, 0, 7); ctx.fill(); }
      });

      // ── The end, deep in the water: the promise and the name.
      const end = ease(10.5, 11.2, t);
      if (end > 0) { // on the overlay: the words stay crisp and clear of the water
        const o = octx;
        o.globalAlpha = end; o.fillStyle = CREAM; o.textAlign = "center"; o.direction = "rtl"; o.textBaseline = "alphabetic";
        o.shadowColor = "rgba(2,20,26,0.55)"; o.shadowBlur = 24;
        o.font = F(500, 64); o.fillText("בהדרגה, עד שהם שוחים לבד.", 540, 0.56 * H + (1 - end) * 20);
        o.font = F(700, 136); o.fillText("שחייה עם רוני", 540, 0.69 * H + (1 - end) * 30);
        o.globalAlpha = ease(10.9, 11.6, t); o.font = F(500, 44); o.fillStyle = AQUA;
        o.fillText("ילדים בני 4 עד 10 · בריכה מקורה ומחוממת", 540, 0.76 * H);
        o.shadowBlur = 0; o.globalAlpha = 1;
      }

      return {
        waterY: wy, ripples,
        caustic: 0.30 + 0.30 * ease(8.6, 10.2, t) - 0.25 * ease(10.2, 11.2, t), rays: 0.05 + 0.10 * ease(8.6, 10.8, t),
        depthTint: 0.8, deep: "#06303c", shallow: "#7ad2cf", causticCol: "#f2fff6",
        swell: 0.8 + 0.6 * ease(7.9, 8.2, t) * (1 - ease(8.6, 10, t)), grain: 0.035, vignette: 0.7,
      };
    },
  };

  function bubble(x, y, r, a) {
    if (r <= 0.5) return;
    ctx.globalAlpha = a;
    ctx.strokeStyle = "rgba(235,255,252,0.95)"; ctx.lineWidth = Math.max(1, r * 0.26);
    ctx.fillStyle = "rgba(200,245,240,0.18)";
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.95)";
    ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.28, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }
})();
