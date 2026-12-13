import fs from "node:fs";
const S = process.env.AD_DIR ?? ".";
const { CASES } = await import(`${S}/scenes.mts`);
const { auditPair } = await import("../../../server/modules/studio/artDirection");
const { renderAnimation } = await import("../../../server/modules/studio/render");
fs.mkdirSync(`${S}/films`, { recursive: true });
for (const c of CASES) {
  const { faults } = await auditPair(c);
  if (faults.length) { console.log(c.id, faults); process.exit(1); }
  for (const [i, l] of c.levels.entries()) {
    const f = `${S}/films/${c.id}-${i}.mp4`;
    await renderAnimation(c.html(l), 900, 1600, 6, f, 30);
    console.log("rendered", f);
  }
}
process.exit(0);
