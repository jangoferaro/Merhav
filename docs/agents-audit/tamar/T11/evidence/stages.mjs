import fs from "node:fs";
const PO = { he: "שינוי מחיר בלבד", it: "Cambia solo il prezzo: blocca" };
const out = {};
for (const L of ["he", "it"]) for (const v of ["before", "after"]) for (const sw of ["off", "on"]) {
  const dir = `${v}-${L}-${sw}`;
  for (const sc of ["chat-owner-direct", "chat-ceo-delegated", "chat-price-profile", "chat-price-said"]) {
    const j = JSON.parse(fs.readFileSync(`${dir}/${sc}.json`));
    const rows = [];
    let turn = 1;
    for (const r of j.requests) {
      if (r.who !== "designer") continue;
      const m = JSON.stringify(r.messages);
      const st = r.stage.split("/")[0];
      if (/תשני רק את המחיר|Cambia solo il prezzo a 49/.test(m)) turn = 2;
      rows.push({ n: r.n, turn, stage: st, images: r.images, chars: r.messagesChars, src: /The owner.s photo \(picture/.test(m), brand: /The brand, from this business/.test(m), vl: m.includes("MARKER-VL"), priceOnly: m.includes(PO[L]), order: m.includes("How the critique works in this product"), lookBeforeCrit: m.includes("Your own look, before you read the critique below") && m.indexOf("Your own look, before you read") < m.lastIndexOf("THE CRITIQUE") });
    }
    // first request of each (turn, stage) group
    const firsts = []; const seen = new Set();
    for (const r of rows) { const k = `${r.turn}:${r.stage}`; if (r.stage === "open" ) continue; if (!seen.has(k)) { seen.add(k); firsts.push(r); } }
    out[`${L}|${v}|${sw}|${sc}`] = firsts;
  }
}
fs.writeFileSync("stages.json", JSON.stringify(out, null, 1));
for (const [k, rs] of Object.entries(out)) if (k.includes("|on|") || k.includes("|off|")) console.log(k, rs.map((r) => `t${r.turn}:${r.stage} img${r.images} c${r.chars}${r.src ? " SRC" : ""}${r.brand ? " BRAND" : ""}${r.vl ? " vl" : ""}${r.priceOnly ? " PRICE_ONLY" : ""}${r.order ? " ORDER" : ""}${r.lookBeforeCrit ? " LOOK<CRIT" : ""}`).join(" | "));
