// T15: per scenario, the designer's first request of each stage (open = hand-off, make, fix): where offer/contact/learning are, pictures.
const fs = require("fs");
const dir = process.argv[2];
const rows = [];
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
  const r = JSON.parse(fs.readFileSync(`${dir}/${f}`));
  const ds = r.requests.filter((q) => q.who === "designer");
  const firsts = {};
  for (const q of ds) { const st = q.stage.split("/")[0]; if (!firsts[st]) firsts[st] = q; }
  const cell = (q) => q ? `offer:${q.facts.offer === "system" ? "sys" : "sys+msg"} contact:${q.facts.contact === "system" ? "sys" : "sys+msg"} learn:${q.brand.learning ? "Y" : "n"} img:[${q.images.map((i) => i.label.startsWith("owner") ? "owner" : "other").join(",")}]` : "-";
  const extra = {};
  if (r.openPieceResult !== undefined) { extra.opened = (r.openPieceResult || "").split("\n")[0].slice(0, 60); extra.revise = (r.reviseResult || "").slice(0, 50); }
  if (r.designerTask !== undefined) extra.taskHasMedia = /media:/.test(r.designerTask);
  const fixReply = ds.at(-1)?.lastUser?.match(/Nothing to revise|Rendered portrait|No layer document was kept/g);
  rows.push({ f: f.replace(".json", ""), open: cell(firsts.open), make: cell(firsts.make), fix: cell(firsts.fix), tools: ds[0]?.tools.includes("open_piece") ? "open_piece" : "", fixReply: fixReply ? [...new Set(fixReply)].join("|") : "", ...extra });
}
for (const r of rows) console.log(JSON.stringify(r));
