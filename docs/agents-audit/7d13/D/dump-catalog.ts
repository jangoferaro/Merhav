import { catalogKeys, catalogEntry, catalogContent, latestVersion } from "../../../../server/upgrades/catalog";
const out: unknown[] = [];
for (const k of catalogKeys()) {
  const e = catalogEntry(k)!;
  for (const l of ["he", "it"] as const) {
    const v = latestVersion(k);
    const c = catalogContent(k, l, v);
    if (!c) continue;
    const v1 = catalogContent(k, l, 1)!;
    out.push({ key: k, layer: e.layer, market: l, version: v, name: c.name, description: c.description, description_v1: v1.description, tools: c.tools, tools_v1: v1.tools, template: e.template?.key ?? null });
  }
}
console.log(JSON.stringify(out));
