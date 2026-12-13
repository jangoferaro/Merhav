import fs from "node:fs";
const S = process.env.AD_DIR ?? ".";
const { CASES } = await import(`${S}/scenes.mts`);
const { auditPair } = await import("../../../server/modules/studio/artDirection");
for (const c of CASES) {
  const { faults, frames } = await auditPair(c);
  console.log(c.id, faults.length ? faults : "OK");
  frames.forEach((vs: Buffer[], v: number) => vs.forEach((b, k) => fs.writeFileSync(`${S}/${c.id}-${v}-${k}.jpg`, b)));
}
process.exit(0);
