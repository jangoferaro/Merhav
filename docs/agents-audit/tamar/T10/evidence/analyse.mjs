// T10: flatten captured requests and probe for capability-relevant material. Usage: node analyse.mjs <capRoot> <out.json>
import fs from "node:fs"; import path from "node:path";
const [root, outFile] = process.argv.slice(2);
const P = {
  roleDesc: ["מעצבת רב־תחומית בכירה", "Designer multidisciplinare senior"],
  roleInstr: ["את המעצבת הבכירה של העסק", "Sei la designer senior dell'attività"],
  roleRules: ["אין וידאו AI ואין רצף", "Niente video generati con l'AI"],
  recallSchool: ["Design school:\n"],
  recallRefs: ["References (learn the principle"],
  cards: ["Criteri di una designer per questo passaggio"],
  units: ["Riferimenti di mestiere scelti dal codice"],
  local: ["Convenzioni locali (italiano, Italia):"],
  jobCard: ["JOB CARD"],
  critiqueFull: ["THE CRITIQUE, ordered by the biggest weakness", "Blind first impression"],
  measured: ["Measured findings:", "Technical findings"],
  selfLook: ["Your own look (self)", "Your own look, before you read the critique below"],
  ownerPhotoCard: ["The owner's photo (picture "], brandDigest: ["The brand, from this business's own brand kit"], realOrder: ["How the critique works in this product"],
  overrule: ["Independent judgement: you may", "You may overrule a teammate's concept"],
  ideaTest: ["Choosing one idea: in idea_test"],
  decisions: ["Your decisions in this job so far"],
  recallDigest: ["What your recall returned in this job"],
  postfixReview: ["THE RESULT OF YOUR LAST FIX"],
  renderSeen: ["Your last render ("],
  readabilityRule: ["Readability (blocks \"ready\")"],
  verifiedFacts: ["Verified facts you may state", "Verified facts:"],
  learn: ["MARKER-LEARNING"], vl: ["MARKER-VL"], memory: ["MARKER-MEMORY"],
  primeBrains: ["Prime Brains", "nine questions"],
  hebrewChars: [],
};
// Hebrew heads from the he locale file (read as text to avoid TS import)
const he = fs.readFileSync(new URL("../../../../../server/profession/design/locales/he.ts", import.meta.url), "utf8");
const heads = [...he.matchAll(/(cards|units|local): "([^"]{10,60})/g)].map((m) => [m[1], m[2].slice(0, 30)]);
for (const [k, v] of heads) P[k].push(v);
const flat = (m) => typeof m === "string" ? m : Array.isArray(m) ? m.map(flat).join("\n") : m && typeof m === "object" ? (m.type === "image" ? "" : [m.text, m.content, m.input && JSON.stringify(m.input)].filter(Boolean).map(flat).join("\n")) : "";
const out = {};
for (const run of fs.readdirSync(root)) {
  const dir = path.join(root, run); if (!fs.statSync(dir).isDirectory()) continue;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json") && !f.includes(".tools-") && f !== "matrix.json")) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const toolsF = path.join(dir, f.replace(".json", ".tools-designer.json"));
    const toolsTxt = fs.existsSync(toolsF) ? fs.readFileSync(toolsF, "utf8") : "";
    const rows = j.requests.map((r) => {
      const text = [r.system, flat(r.messages), typeof r.prompt === "string" ? r.prompt : ""].join("\n");
      const hits = {};
      for (const [k, ps] of Object.entries(P)) if (ps.some((p) => p && text.includes(p))) hits[k] = 1;
      if (r.who === "designer" && r.kind === "agent_turn" && toolsTxt.includes("Readability (blocks")) hits.readabilityRule = 1;
      if (/[\u0590-\u05FF]/.test(text)) hits.hebrewChars = 1;
      return { n: r.n, who: r.who, kind: r.kind, stage: r.stage, sys: r.systemChars, msg: r.messagesChars, images: r.imageBytes ?? [], hits: Object.keys(hits) };
    });
    out[`${run}/${j.scenario}`] = { notes: j.notes.filter((n) => /status|owner_message|post_fix|postfix|look|turn/.test(n)).map((n) => n.slice(0, 220)), rows };
  }
}
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out)) { console.log("##", k); for (const r of v.rows) if (r.who === "designer" || /look/.test(r.kind)) console.log(r.n, r.kind, r.stage, "img", JSON.stringify(r.images), r.hits.join(",")); }
