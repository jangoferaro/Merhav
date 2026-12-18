/**
 * Tamar track T23 (owner decisions 5, item 7): two review packs for Giada's Italian. Reads data, writes docs only;
 * no product code, no model, no network, no money.
 *
 *  1. The full Italian workbook (studio/refs/lab-it: 50 methods, 200 devices, 10 critique checks) for the external
 *     professional reviewer: every item, its family, its Italian text, the Hebrew item it parallels (same id), the
 *     recall needs that return it (T17's 14 parallel queries, re-run on this commit) and how it reaches Giada.
 *  2. A friendly pack for a native Italian speaker who is not a designer: what an Italian owner reads (closing
 *     messages, the studio's questions) and a sample of what guides Giada's writing (decision cards, workbook items).
 *
 * Inputs (regenerate both on the commit under review):
 *   npx tsx scripts/tamar/t17-recall.mts --root=. --out=<dir>/recall.json
 *   capture + giada-review.mts as in its header, giving <dir>/rev/items.json (the current Giada items, G-ids)
 *   npx tsx scripts/tamar/t23-review-packs.mts --recall=<dir>/recall.json --items=<dir>/rev/items.json [--out=docs/agents-audit/tamar/T23]
 *
 * Both pages export JSON in the reviewer's own structure (giada-review-comments.json: {pack, exported, items:[{id,
 * title, source, verdict, comment}]}; giada-revisions.json: {origine_sha256, uso, proposte:[{id, source, area, scope,
 * prima, dopo, nota}]}), so the answers can be applied by script (scripts/tamar/t23-apply-workbook.mts).
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const flag = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
// Both inputs are files. Without the flags, path.resolve("") is the current directory, which exists, and reading it
// failed with EISDIR (seen when run from the repo root with no arguments): check for a file, not for existence.
const RECALL = flag("recall") ? path.resolve(flag("recall")!) : "";
const ITEMS = flag("items") ? path.resolve(flag("items")!) : "";
const isFile = (p: string) => !!p && fs.existsSync(p) && fs.statSync(p).isFile();
const OUT = path.resolve(flag("out") ?? path.join(ROOT, "docs/agents-audit/tamar/T23"));
if (!isFile(RECALL) || !isFile(ITEMS)) {
  console.error("--recall=<t17 recall json> and --items=<giada-review items.json> are required (see the header)");
  process.exit(1);
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonForScript = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
const HE_RE = /[\u0590-\u05FF]/;

// ------------------------------------------------------------------------------------------------ 1. workbook
const LAB_IT = "server/modules/studio/refs/lab-it";
const LAB_HE = "server/modules/studio/refs/lab";
const FILES = ["methods", "devices", "critique"] as const;
type Raw = Record<string, string>;
const read = (rel: string) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8")) as Raw[];
const sha = crypto.createHash("sha256");
for (const f of FILES) sha.update(fs.readFileSync(path.join(ROOT, LAB_IT, `${f}.json`)));
const ORIGIN = sha.digest("hex");

const recall = JSON.parse(fs.readFileSync(RECALL, "utf8")) as { rows: { need: string; he: { query: string; handbook: string[] }; it: { query: string; handbook: string[] } }[] };
const usedBy = new Map<string, { need: string; query: string; rank: number }[]>();
const heUsedBy = new Map<string, string[]>();
for (const r of recall.rows) {
  r.it.handbook.forEach((h, i) => {
    const id = h.split(" ")[0];
    usedBy.set(id, [...(usedBy.get(id) ?? []), { need: r.need, query: r.it.query, rank: i + 1 }]);
  });
  r.he.handbook.forEach((h) => {
    const id = h.split(" ")[0];
    heUsedBy.set(id, [...(heUsedBy.get(id) ?? []), r.need]);
  });
}

const FIELD_IT: Record<string, string> = { family: "Famiglia", name: "Nome", question: "Domanda", steps: "Passi", output: "Risultato", example: "Esempio", action: "Azione", pitfall: "Trappola", fix: "Correzione" };
const KIND_IT: Record<string, string> = { methods: "Metodo", devices: "Espediente", critique: "Controllo critico" };
// What Giada is shown of each item, read from the product code itself (ita.ts; since T21 cut by field, not at 360).
const { itHandbookItems, SHOWN_MAX } = (await import(path.join(ROOT, "server/profession/design/ita.ts"))) as { itHandbookItems: () => { id: string; title: string; shown: string }[]; SHOWN_MAX: number };
const SHOWN = new Map(itHandbookItems().map((x) => [x.id, x]));
type WbItem = {
  id: string; kind: string; kindIt: string; family: string; name: string; fields: Record<string, string>; source: string;
  he: { id: string; family: string; name: string; fields: Record<string, string> };
  recall: { need: string; query: string; rank: number }[]; heRecall: string[];
  reach: string; shown: string; sentChars: number; cutAt: string | null;
};
const wb: WbItem[] = [];
for (const f of FILES) {
  const it = read(`${LAB_IT}/${f}.json`);
  const he = new Map(read(`${LAB_HE}/${f}.json`).map((x) => [x.id, x]));
  it.forEach((x) => {
    const h = he.get(x.id);
    if (!h) throw new Error(`no Hebrew item for ${x.id}`);
    if (HE_RE.test(JSON.stringify(x))) throw new Error(`Hebrew script in Italian ${x.id}`);
    const fields = Object.fromEntries(Object.entries(x).filter(([k]) => k !== "id"));
    // The text as ita.ts loadLab builds it: every string field but the id, in file order, joined by spaces.
    const sh = SHOWN.get(x.id);
    if (!sh) throw new Error(`ita.ts does not show ${x.id}`);
    // As recall.ts afterRecall writes it: "- <id> <title>: <shown>". The own fields (not family and name) in full:
    const own = Object.entries(fields).filter(([k]) => k !== "family" && k !== "name").map(([, v]) => v).join(" ").replace(/\s+/g, " ");
    const sent = `${sh.title}: ${sh.shown}`;
    wb.push({
      id: x.id, kind: f, kindIt: KIND_IT[f], family: x.family ?? "Controlli critici", name: x.name, fields,
      source: `${LAB_IT}/${f}.json#${x.id}`,
      he: { id: h.id, family: h.family ?? "", name: h.name, fields: Object.fromEntries(Object.entries(h).filter(([k]) => k !== "id")) },
      recall: usedBy.get(x.id) ?? [], heRecall: heUsedBy.get(x.id) ?? [],
      reach: "TAMAR_GUIDANCE=apply only; Italian businesses only (IT_HANDBOOK_SCOPE); only inside the answer of the recall_design_knowledge tool, when it is among the 3 best stem matches (at least 2 distinct query stems)",
      shown: sent, sentChars: sent.length, cutAt: sh.shown === own ? null : own.slice(sh.shown.replace(/…$/, "").length),
    });
  });
}
if (wb.length !== 260) throw new Error(`expected 260 workbook items, got ${wb.length}`);

const WB_DIR = path.join(OUT, "workbook-review");
fs.mkdirSync(WB_DIR, { recursive: true });
fs.writeFileSync(path.join(WB_DIR, "items.json"), JSON.stringify({
  pack: "giada-workbook-review-v1", generated: "scripts/tamar/t23-review-packs.mts (local, no model, no network)", origine_sha256: ORIGIN,
  counts: { methods: 50, devices: 200, critique: 10, returnedByTestNeeds: wb.filter((w) => w.recall.length).length, cutInShownText: wb.filter((w) => w.cutAt).length, shownMax: SHOWN_MAX },
  recallNeeds: recall.rows.map((r) => ({ need: r.need, it: r.it.query, he: r.he.query, itHandbook: r.it.handbook.map((h) => h.split(" ")[0]), heHandbook: r.he.handbook.map((h) => h.split(" ")[0]) })),
  items: wb,
}, null, 1));

const families = [...new Set(wb.map((w) => `${w.kindIt} · ${w.family}`))];
const wbHtml = `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Giada: quaderno di lavoro, revisione professionale</title>
<style>
:root{--bg:#fbfaf7;--fg:#1d1d1b;--mut:#6b6a66;--line:#e3e0d8;--acc:#2f5d50;--warn:#9a3b1c}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 -apple-system,system-ui,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--fg)}
header{padding:12px 14px;border-bottom:1px solid var(--line);background:#fff;position:sticky;top:0;z-index:2}
h1{font-size:18px;margin:0 0 2px}header p{margin:2px 0;color:var(--mut);font-size:13px}
.bar{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.bar button,.bar select,.bar input{font:inherit;font-size:14px;padding:6px 9px;border:1px solid var(--line);border-radius:8px;background:#fff;max-width:100%}
.bar button{background:var(--acc);color:#fff;border:0}
main{max-width:860px;margin:0 auto;padding:8px 12px 80px}
h2{font-size:16px;margin:24px 0 6px;color:var(--acc)}
details.item{background:#fff;border:1px solid var(--line);border-radius:10px;margin:8px 0;padding:10px 12px}
details.item summary{cursor:pointer;font-weight:600;font-size:15px}
summary .v{float:right;font-weight:400;font-size:12px;color:var(--mut)}
summary .s{display:block;font-weight:400;font-size:13px;color:var(--mut);margin:2px 0 0 18px}
dl{margin:8px 0}dt{font-size:12px;color:var(--mut);text-transform:uppercase;letter-spacing:.03em;margin-top:6px}dd{margin:0 0 2px}
.meta{font-size:13px;color:var(--mut);background:#f4f2ec;border-radius:8px;padding:8px 10px;margin:8px 0}.meta b{color:var(--fg);font-weight:600}
.cut{color:var(--warn)}
.he{direction:rtl;text-align:right;font-size:14px}
.verdict{display:flex;gap:10px;flex-wrap:wrap;margin:8px 0}.verdict label{font-size:14px;white-space:nowrap}
textarea,select.fld{width:100%;font:inherit;font-size:15px;padding:8px;border:1px solid var(--line);border-radius:8px;margin:4px 0}
textarea{min-height:60px}
.intro{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px;margin-top:10px;font-size:14px}
.count{font-size:13px;color:var(--mut)}
@media (max-width:600px){header{position:static}}
</style></head><body>
<header><h1>Giada · quaderno di lavoro (revisione professionale)</h1>
<p>${wb.length} voci: 50 metodi, 200 espedienti, 10 controlli critici · origine ${ORIGIN.slice(0, 12)}</p>
<div class="bar"><select id="f"><option value="">Tutte le voci</option><option value="used">Restituite dalle 14 ricerche di prova</option><option value="cut">Con testo tagliato</option><option value="todo">Senza giudizio</option><option value="done">Con giudizio</option></select>
<select id="fam"><option value="">Tutte le famiglie</option>${families.map((f) => `<option>${esc(f)}</option>`).join("")}</select>
<input id="q" placeholder="Cerca…" size="10"><button id="x">Esporta commenti</button><button id="y">Esporta proposte</button></div>
<p class="count" id="n"></p></header>
<main>
<div class="intro"><b>Come leggere.</b> Ogni voce del quaderno italiano (metodi, espedienti, controlli critici) è qui, tutta. Per ciascuna: l’identificativo stabile, la famiglia, il testo italiano, la voce ebraica parallela (stesso identificativo), le ricerche di prova che la restituiscono e come arriva a Giada. Il quaderno arriva a Giada solo con l’interruttore <i>TAMAR_GUIDANCE=apply</i>, solo per attività italiane, e solo dentro la risposta dello strumento di ricerca, quando la voce è tra le 3 più vicine alla domanda. Giada riceve la famiglia e il nome come titolo, poi tutti gli altri campi interi (limite di sicurezza ${SHOWN_MAX} caratteri): se una parte venisse tagliata, sarebbe segnata in rosso.<br>
Giudizio: <i>ok</i>, <i>da correggere</i> (piccola modifica), <i>da riscrivere</i>, <i>da eliminare</i>. Per una proposta di testo scegli il campo e scrivi il nuovo testo: il campo «prima» è compilato da solo. Tutto resta salvato in questo browser. Alla fine premi «Esporta commenti» (giada-review-comments.json) e «Esporta proposte» (giada-revisions.json) e invia i due file.<br>
<b>English.</b> Every item of the Italian workbook. Verdict: ok / small fix / rewrite / remove; a proposed wording per field. Saved in this browser; export both files at the end. The Hebrew parallel is shown for reference only; judge the Italian on its own (it was written natively, not translated). The examples use fictional businesses only.</div>
${FILES.map((f) => `<h2>${esc(KIND_IT[f])} (${wb.filter((w) => w.kind === f).length})</h2>
${wb.filter((w) => w.kind === f).map((w) => {
  const fam = `${w.kindIt} · ${w.family}`;
  const dl = Object.entries(w.fields).filter(([k]) => k !== "family" && k !== "name").map(([k, v]) => `<dt>${FIELD_IT[k] ?? k}</dt><dd lang="it">${esc(v)}</dd>`).join("");
  const sentHtml = w.cutAt ? `${esc(w.shown)} <span class="cut">[tagliato: ${esc(w.cutAt)}]</span>` : esc(w.shown);
  return `<details class="item" data-id="${w.id}" data-fam="${esc(fam)}" data-used="${w.recall.length ? 1 : 0}" data-cut="${w.cutAt ? 1 : 0}"><summary>${w.id} · ${esc(w.name)}<span class="v" id="v-${w.id}"></span><span class="s">${esc(fam)}${w.recall.length ? " · restituita da una ricerca di prova" : ""}</span></summary>
<dl><dt>Famiglia</dt><dd>${esc(w.family)}</dd><dt>Nome</dt><dd>${esc(w.name)}</dd>${dl}</dl>
<div class="meta"><b>Fonte:</b> ${esc(w.source)}<br>
<b>Voce ebraica parallela:</b> ${w.he.id} · <bdi class="he" dir="rtl" lang="he">${esc(w.he.family ? `${w.he.family} · ` : "")}${esc(w.he.name)}</bdi>
<details><summary>testo ebraico (solo riferimento)</summary><div class="he" dir="rtl" lang="he">${Object.entries(w.he.fields).map(([, v]) => esc(v)).join("<br>")}</div></details>
<b>Ricerche di prova che la restituiscono (T17, 14 bisogni):</b> ${w.recall.length ? w.recall.map((r) => `«${esc(r.query)}» (${esc(r.need)}, posizione ${r.rank})`).join("; ") : "nessuna"}${w.heRecall.length ? `<br><b>In ebraico, stesso id restituito per:</b> ${w.heRecall.map(esc).join("; ")}` : ""}<br>
<b>Come arriva a Giada:</b> solo con TAMAR_GUIDANCE=apply, solo attività italiane, dentro la risposta di recall_design_knowledge (le 3 voci più vicine, almeno 2 radici in comune).<br>
<b>Testo che Giada riceve (${w.sentChars} caratteri${w.cutAt ? ", tagliato" : ", completo"}):</b> ${sentHtml}</div>
<div class="verdict">${["ok", "da correggere", "da riscrivere", "da eliminare"].map((v) => `<label><input type="radio" name="r-${w.id}" value="${v}"> ${v}</label>`).join("")}</div>
<textarea placeholder="Commento…" data-c="${w.id}"></textarea>
<select class="fld" data-f="${w.id}"><option value="">Proposta di testo: scegli il campo…</option>${Object.keys(w.fields).map((k) => `<option value="${k}">${FIELD_IT[k] ?? k}</option>`).join("")}<option value="*">Voce intera</option></select>
<textarea placeholder="Nuovo testo proposto per il campo scelto…" data-p="${w.id}"></textarea></details>`;
}).join("\n")}`).join("\n")}
</main>
<script>
const KEY="giada-workbook-review-v1",ORIGIN=${jsonForScript(ORIGIN)};
const ITEMS=${jsonForScript(wb.map((w) => ({ id: w.id, title: `${w.kindIt} · ${w.family} · ${w.name}`, source: w.source, fields: w.fields })))};
const BY=Object.fromEntries(ITEMS.map(i=>[i.id,i]));
const st=JSON.parse(localStorage.getItem(KEY)||"{}");
function save(){localStorage.setItem(KEY,JSON.stringify(st))}
function show(id){const s=st[id]||{};const v=document.getElementById("v-"+id);if(v)v.textContent=s.verdict||(s.comment||s.dopo?"commento":"")}
function count(){const d=ITEMS.filter(i=>st[i.id]&&st[i.id].verdict).length;document.getElementById("n").textContent=d+" su "+ITEMS.length+" con giudizio"}
document.querySelectorAll("details.item").forEach(d=>{const id=d.dataset.id;const s=st[id]||{};
 if(s.verdict){const r=d.querySelector('input[value="'+s.verdict+'"]');if(r)r.checked=true}
 const t=d.querySelector("textarea[data-c]"),p=d.querySelector("textarea[data-p]"),fl=d.querySelector("select[data-f]");
 t.value=s.comment||"";p.value=s.dopo||"";fl.value=s.field||"";
 const set=(k,v)=>{st[id]={...(st[id]||{}),[k]:v};save();show(id);count()};
 d.querySelectorAll("input[type=radio]").forEach(r=>r.addEventListener("change",()=>set("verdict",r.value)));
 t.addEventListener("input",()=>set("comment",t.value));p.addEventListener("input",()=>set("dopo",p.value));fl.addEventListener("change",()=>set("field",fl.value));show(id)});
count();
function filt(){const f=document.getElementById("f").value,fam=document.getElementById("fam").value,q=document.getElementById("q").value.toLowerCase();
 document.querySelectorAll("details.item").forEach(d=>{const id=d.dataset.id;let ok=true;const has=!!(st[id]&&st[id].verdict);
  if(f==="used")ok=d.dataset.used==="1";if(f==="cut")ok=d.dataset.cut==="1";if(f==="todo")ok=!has;if(f==="done")ok=has;
  if(fam&&d.dataset.fam!==fam)ok=false;if(q&&!d.textContent.toLowerCase().includes(q))ok=false;d.style.display=ok?"":"none"})}
["f","fam"].forEach(k=>document.getElementById(k).onchange=filt);document.getElementById("q").oninput=filt;
function dl(obj,name){const b=new Blob([JSON.stringify(obj,null,1)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download=name;document.body.appendChild(a);a.click();a.remove()}
function comments(){return{pack:KEY,exported:new Date().toISOString(),origine_sha256:ORIGIN,items:ITEMS.map(i=>({id:i.id,title:i.title,source:i.source,verdict:(st[i.id]||{}).verdict||null,comment:(st[i.id]||{}).comment||""})).filter(i=>i.verdict||i.comment)}}
function revisions(){return{origine_sha256:ORIGIN,uso:"Revisione professionale del quaderno italiano (lab-it). Proposte per campo: «prima» è il testo attuale del campo, «dopo» la proposta. Da applicare con scripts/tamar/t23-apply-workbook.mts, che controlla «prima» sul file attuale.",
 proposte:ITEMS.map(i=>{const s=st[i.id]||{};if(!s.dopo||!s.dopo.trim())return null;const fld=s.field||"*";
  return{id:i.id,source:i.source,area:fld==="*"?"voce":fld,scope:fld==="*"?"voce intera (JSON dei campi o testo libero)":"campo",prima:fld==="*"?JSON.stringify(i.fields):(i.fields[fld]??""),dopo:s.dopo,nota:[s.verdict,s.comment].filter(Boolean).join(" · ")}}).filter(Boolean)}}
document.getElementById("x").onclick=()=>dl(comments(),"giada-review-comments.json");
document.getElementById("y").onclick=()=>dl(revisions(),"giada-revisions.json");
</script></body></html>`;
fs.writeFileSync(path.join(WB_DIR, "review.html"), wbHtml);

// ------------------------------------------------------------------------------------------------ 2. native speaker
type GItem = { id: string; section: string; title: string; text: string; source: string | null; switchState: string };
const G = new Map((JSON.parse(fs.readFileSync(ITEMS, "utf8")) as { items: GItem[] }).items.map((i) => [i.id, i]));
const byTitle = (re: RegExp) => [...G.values()].find((i) => re.test(i.title));
const { readabilityLine } = await import(path.join(ROOT, "server/modules/design/ownerMessage.ts"));
/** A captured template (`(n: number) => \`...\``) made callable, its TS annotations removed. */
const tpl = (src: string) => new Function(`return ${src.replace(/\((\w+): \w+(\[\])?\)/, "($1)")}`)() as (x: unknown) => string;

type NItem = { id: string; group: string; context: string; text: string; source: string; reader: "titolare" | "designer"; origin: string };
const native: NItem[] = [];
const add = (n: NItem) => {
  if (HE_RE.test(n.text)) throw new Error(`Hebrew script in native item ${n.id}`);
  native.push(n);
};
const CLOSING: [string, string][] = [
  ["none", "Il lavoro è appena iniziato e non c’è ancora nessuna immagine."],
  ["ready", "L’annuncio è stato controllato ed è pronto: il titolare deve solo approvarlo."],
  ["draft", "L’annuncio esiste ma non è ancora pronto."],
  ["blocked", "C’è un problema tecnico nell’immagine."],
  ["notCritiqued", "Nessuno ha ancora valutato l’annuncio."],
  ["critic", "Prima del commento del revisore (il commento segue sulla stessa riga)."],
  ["unpublishable", "Il revisore ha giudicato l’annuncio non pubblicabile."],
  ["budget", "I soldi previsti per questo lavoro sono finiti."],
  ["error", "Un passaggio è fallito."],
  ["saved", "Dopo un arresto, quando esiste già qualcosa."],
  ["canContinue", "Dopo un arresto, quando il lavoro è ancora aperto."],
  ["nothingSent", "Alla fine, quando l’annuncio è pronto: che cosa può fare il titolare."],
  ["nothingSentDraft", "Alla fine, quando l’annuncio è ancora in bozza: che cosa può fare il titolare."],
  ["left", "Prima di un elenco di cose che mancano."],
  ["noneReady", "Sono state fatte due versioni e nessuna è pronta."],
  ["keptOriginal", "È stata provata una correzione, ma la versione di prima era migliore."],
  ["tookFix", "È stata provata una correzione ed è migliore."],
  ["ideaFails", "Il revisore pensa che l’idea stessa non funzioni."],
];
for (const [k, ctx] of CLOSING) {
  const g = byTitle(new RegExp(`^closing message: ${k}$`));
  if (!g) throw new Error(`closing message ${k} not found`);
  add({ id: g.id, group: "fine", context: ctx, text: g.text.replace(/^"|"$/g, ""), source: g.source ?? "", reader: "titolare", origin: `closing message: ${k}` });
}
{
  const g = byTitle(/^closing message: fixes$/)!;
  const f = tpl(g.text);
  add({ id: g.id, group: "fine", context: "Il revisore chiede correzioni prima di pubblicare (con una correzione e con tre).", text: `${f(1)}\n${f(3)}`, source: g.source ?? "", reader: "titolare", origin: "closing message: fixes (n=1, n=3)" });
  const n = byTitle(/^closing message: next$/)!, nl = byTitle(/^closing message: nextLine$/)!;
  const next = new Function(`return ${n.text.replace(/\s+as Record<[^>]+>\s*$/, "")}`)() as Record<string, string>;
  const line = tpl(nl.text);
  add({ id: `${n.id}+${nl.id}`, group: "fine", context: "L’ultimo consiglio al titolare: una sola di queste frasi, secondo il caso.", text: Object.values(next).filter(Boolean).map((s) => line(s)).join("\n"), source: `${n.source}; ${nl.source}`, reader: "titolare", origin: "closing message: nextLine(next[*])" });
  const r = byTitle(/^readability gate: draft explanation/)!;
  add({ id: r.id, group: "fine", context: "Alcune scritte sono troppo piccole da leggere sul telefono (con due scritte e con una).", text: `${readabilityLine("it", ["Prenota al banco", "45 €"])}\n${readabilityLine("it", ["Tagliando completo"])}`, source: r.source ?? "", reader: "titolare", origin: "readabilityLine('it', ...)" });
  for (const [re, ctx] of [
    [/^unmet requirement: an AI picture/, "Dopo «Cosa resta:», quando il titolare aveva chiesto un’immagine creata con l’AI."],
    [/^unmet requirement: the visual check/, "Dopo «Cosa resta:», quando un controllo non è stato fatto."],
    [/^pipeline end without a piece/, "Il lavoro finisce senza nessun annuncio."],
  ] as [RegExp, string][]) {
    const g2 = byTitle(re)!;
    add({ id: g2.id, group: "fine", context: ctx, text: g2.text, source: g2.source ?? "", reader: "titolare", origin: g2.title });
  }
  for (const g2 of [...G.values()].filter((i) => /^captured closing message/.test(i.title)))
    add({ id: g2.id, group: "fine", context: "Un messaggio completo come arriva al titolare (esempio di prova: un’officina di biciclette inventata; la frase dopo «Il revisore:» è un segnaposto di prova).", text: g2.text, source: g2.source ?? "", reader: "titolare", origin: g2.title });
}
// The studio's questions and prompts to the owner (shared/i18n/it.ts), the ones on the design path.
const I18N = fs.readFileSync(path.join(ROOT, "shared/i18n/it.ts"), "utf8");
const key = (k: string) => {
  const m = new RegExp(`^\\s*"${k.replace(/\./g, "\\.")}":\\s*"((?:[^"\\\\]|\\\\.)*)"`, "m").exec(I18N);
  if (!m) throw new Error(`i18n key ${k} not found`);
  return { text: JSON.parse(`"${m[1]}"`) as string, source: `shared/i18n/it.ts:${I18N.slice(0, m.index).split("\n").length}` };
};
const QUESTIONS: [string[], string][] = [
  [["studio.format", "studio.format.post", "studio.format.story", "studio.format.reel"], "Lo studio chiede al titolare che cosa preparare."],
  [["studio.topic", "studio.topicPh"], "Lo studio chiede l’argomento (con l’esempio scritto in grigio nel campo)."],
  [["studio.photos", "studio.photosHint.one", "studio.noPhotos"], "La scelta delle foto."],
  [["studio.cta"], "Il campo per la frase finale dell’annuncio."],
  [["studio.generate", "studio.generatePh"], "Creare un’immagine da zero (con l’esempio in grigio)."],
  [["studio.tip"], "Un consiglio sotto il modulo."],
  [["profile.ask.about", "profile.ask.prices", "profile.ask.contact", "profile.ask.booking"], "Domande al titolare sulla sua attività: da qui vengono i fatti (prezzi, contatti) che la designer può usare."],
  [["siteEditor.brief.praise", "siteEditor.brief.different"], "Domande al titolare per capire che cosa rende unica l’attività."],
];
QUESTIONS.forEach(([keys, ctx], i) => {
  const v = keys.map(key);
  add({ id: `Q${String(i + 1).padStart(2, "0")}`, group: "domande", context: ctx, text: v.map((x) => x.text).join("\n"), source: v.map((x) => x.source).join("; "), reader: "titolare", origin: keys.join(", ") });
});
// A sample of the decision cards (what guides how Giada thinks and writes; the owner does not read them).
const CARDS = ["design.brief.no_photo", "design.brief.new_work", "design.choose.similar_routes", "design.compose.price_only", "design.compose.price_fact", "design.compose.many_prices", "design.compose.vertical_format", "design.compose.first_piece", "design.revise.material", "design.revise.not_owned", "design.revise.compare", "design.revise.typography"];
const CARD_CTX: Record<string, string> = {
  "design.brief.no_photo": "All’inizio, quando l’attività non ha foto.",
  "design.brief.new_work": "All’inizio di un annuncio nuovo.",
  "design.choose.similar_routes": "Quando le idee proposte si somigliano troppo.",
  "design.compose.price_only": "Quando il titolare vuole cambiare solo il prezzo.",
  "design.compose.price_fact": "Quando l’annuncio mostra un prezzo.",
  "design.compose.many_prices": "Quando ci sono tanti prezzi, come in un listino.",
  "design.compose.vertical_format": "Per una storia verticale (Instagram, TikTok).",
  "design.compose.first_piece": "Il primo annuncio di questa attività.",
  "design.revise.material": "Quando c’è un errore importante da correggere.",
  "design.revise.not_owned": "Quando l’annuncio potrebbe essere di chiunque.",
  "design.revise.compare": "Quando si confrontano due versioni.",
  "design.revise.typography": "Quando bisogna correggere le scritte.",
};
for (const c of CARDS) {
  const g = byTitle(new RegExp(`^${c.replace(/\./g, "\\.")} \\(`));
  if (!g) throw new Error(`card ${c} not found`);
  add({ id: g.id, group: "schede", context: CARD_CTX[c], text: g.text, source: g.source ?? "", reader: "designer", origin: c });
}
// A sample of the workbook: what the test needs return, and the critique checks; varied families.
const WB_SAMPLE = ["M001", "M013", "M017", "M025", "M026", "M032", "M044", "M048", "M050", "D001", "D018", "D029", "D049", "D093", "D130", "C001", "C005", "C006", "C007"];
for (const id of WB_SAMPLE) {
  const w = wb.find((x) => x.id === id)!;
  const body = Object.entries(w.fields).filter(([k]) => k !== "family").map(([k, v]) => (k === "name" ? v : `${FIELD_IT[k]}: ${v}`)).join("\n");
  add({ id: w.id, group: "quaderno", context: `${w.kindIt}, dalla parte «${w.family}».`, text: body, source: w.source, reader: "designer", origin: `${w.kind} ${w.id}` });
}
const NA_DIR = path.join(OUT, "native-review");
fs.mkdirSync(NA_DIR, { recursive: true });
const GROUPS: [string, string, string][] = [
  ["fine", "Messaggi al titolare, alla fine di un lavoro", "Il titolare di un’attività italiana legge queste frasi nella chat, quando la designer finisce un annuncio. Le parole tra «» e i prezzi sono esempi."],
  ["domande", "Domande e campi per il titolare", "Quello che il titolare vede sullo schermo quando chiede un contenuto o racconta la sua attività."],
  ["schede", "Istruzioni per la designer", "Il titolare non le legge: sono indicazioni che guidano la designer. Ma influenzano il modo in cui scrive, quindi devono suonare naturali anche loro."],
  ["quaderno", "Dal quaderno di lavoro della designer", "Esercizi e controlli che la designer consulta. Le attività negli esempi sono inventate."],
];
fs.writeFileSync(path.join(NA_DIR, "items.json"), JSON.stringify({
  pack: "giada-native-review-v1", generated: "scripts/tamar/t23-review-packs.mts (local, no model, no network)",
  note: "Ids are G-ids of the T7 review pack (current capture), workbook ids, or Qnn for the studio questions (sources in shared/i18n/it.ts). Demo data only: a fictional bicycle workshop.",
  groups: GROUPS.map(([g, t]) => ({ group: g, title: t, count: native.filter((n) => n.group === g).length })), items: native,
}, null, 1));

const CHOICES: [string, string, string][] = [
  ["ok", "Suona naturale", "Sì, un italiano lo direbbe così."],
  ["da correggere", "Quasi", "Si capisce, ma qualcosa stona."],
  ["da riscrivere", "Non va", "Strano, troppo formale o sembra tradotto."],
];
const TAGS = ["troppo formale", "sembra tradotto", "non si capisce", "parola strana", "tono sbagliato"];
const naHtml = `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Suona italiano? Una lettura veloce</title>
<style>
:root{--bg:#fbfaf7;--fg:#1d1d1b;--mut:#6b6a66;--line:#e3e0d8;--acc:#2f5d50}
*{box-sizing:border-box}body{margin:0;font:17px/1.55 -apple-system,system-ui,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--fg)}
header{padding:12px 14px;background:#fff;border-bottom:1px solid var(--line)}
h1{font-size:20px;margin:0}header p{margin:4px 0;color:var(--mut);font-size:14px}
main{max-width:720px;margin:0 auto;padding:8px 12px 100px}
.intro{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:12px 0;font-size:16px}
.intro ol{margin:6px 0 0;padding-left:20px}
h2{font-size:18px;margin:28px 0 2px;color:var(--acc)}.gi{color:var(--mut);font-size:15px;margin:0 0 8px}
.card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin:10px 0}
.ctx{font-size:14px;color:var(--mut);margin-bottom:6px}
.txt{white-space:pre-wrap;font-size:17px;background:#f4f2ec;border-radius:8px;padding:10px 12px}
.q{font-size:15px;margin:10px 0 4px;font-weight:600}
.ch{display:flex;flex-direction:column;gap:6px}
.ch label{display:block;border:1px solid var(--line);border-radius:10px;padding:8px 10px;font-size:16px}
.ch label small{display:block;color:var(--mut);font-size:13px}
.ch input{margin-right:8px}
.tags{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.tags label{font-size:14px;border:1px solid var(--line);border-radius:14px;padding:3px 10px}
textarea{width:100%;min-height:56px;font:inherit;font-size:16px;padding:8px;border:1px solid var(--line);border-radius:8px;margin-top:6px}
.done{border-color:var(--acc)}
footer{position:fixed;bottom:0;left:0;right:0;background:#fff;border-top:1px solid var(--line);padding:10px 12px;display:flex;gap:8px;align-items:center;justify-content:space-between}
footer button{font:inherit;font-size:15px;background:var(--acc);color:#fff;border:0;border-radius:10px;padding:10px 14px}
#n{font-size:14px;color:var(--mut)}
</style></head><body>
<header><h1>Suona italiano?</h1><p>Una lettura veloce, senza bisogno di conoscere la grafica.</p></header>
<main>
<div class="intro">Stiamo preparando un’assistente che crea annunci per piccole attività italiane (bar, officine, parrucchieri…). Qui trovi le frasi che il titolare legge e alcune indicazioni che guidano l’assistente.
<ol><li>Leggi ogni frase come se fossi il titolare.</li><li>Rispondi: <b>suona naturale?</b> Un italiano lo direbbe così? C’è qualcosa di strano, troppo formale o straniero?</li><li>Se vuoi, scrivi come lo diresti tu.</li><li>Alla fine premi <b>«Invia le risposte»</b>: si scarica un file. Mandacelo.</li></ol>
Le risposte restano salvate su questo telefono o computer, anche se chiudi la pagina. Non serve rispondere a tutto: anche poche risposte ci aiutano. Le attività, i nomi e i prezzi negli esempi sono inventati.</div>
${GROUPS.map(([g, t, gi]) => `<h2>${esc(t)}</h2><p class="gi">${esc(gi)}</p>
${native.filter((n) => n.group === g).map((n) => `<div class="card" data-id="${esc(n.id)}" data-group="${g}" data-source="${esc(n.source)}">
<div class="ctx">${esc(n.context)}</div>
<div class="txt" lang="it">${esc(n.text)}</div>
<div class="q">Suona naturale? Un italiano lo direbbe così?</div>
<div class="ch">${CHOICES.map(([v, l, s]) => `<label><input type="radio" name="r-${esc(n.id)}" value="${v}">${l}<small>${s}</small></label>`).join("")}</div>
<div class="tags">${TAGS.map((tg) => `<label><input type="checkbox" value="${tg}"> ${tg}</label>`).join("")}</div>
<textarea data-c placeholder="Che cosa non va? (facoltativo)"></textarea>
<textarea data-p placeholder="Come lo diresti tu? (facoltativo)"></textarea>
</div>`).join("\n")}`).join("\n")}
</main>
<footer><span id="n"></span><button id="x">Invia le risposte</button></footer>
<script>
const KEY="giada-native-review-v1";
const ITEMS=${jsonForScript(native.map((n) => ({ id: n.id, title: n.origin, source: n.source, text: n.text, group: n.group })))};
const st=JSON.parse(localStorage.getItem(KEY)||"{}");
function save(){localStorage.setItem(KEY,JSON.stringify(st))}
function count(){const d=ITEMS.filter(i=>st[i.id]&&st[i.id].verdict).length;document.getElementById("n").textContent=d+" su "+ITEMS.length+" risposte"}
document.querySelectorAll(".card").forEach(c=>{const id=c.dataset.id;const s=st[id]||{};
 const set=(k,v)=>{st[id]={...(st[id]||{}),[k]:v};save();c.classList.toggle("done",!!st[id].verdict);count()};
 if(s.verdict){const r=c.querySelector('input[type=radio][value="'+s.verdict+'"]');if(r)r.checked=true;c.classList.add("done")}
 c.querySelectorAll("input[type=radio]").forEach(r=>r.addEventListener("change",()=>set("verdict",r.value)));
 c.querySelectorAll("input[type=checkbox]").forEach(b=>{b.checked=(s.tags||[]).includes(b.value);b.addEventListener("change",()=>set("tags",[...c.querySelectorAll("input[type=checkbox]:checked")].map(x=>x.value)))});
 const t=c.querySelector("textarea[data-c]"),p=c.querySelector("textarea[data-p]");t.value=s.comment||"";p.value=s.dopo||"";
 t.addEventListener("input",()=>set("comment",t.value));p.addEventListener("input",()=>set("dopo",p.value))});
count();
document.getElementById("x").onclick=()=>{const now=new Date().toISOString();
 const out={pack:KEY,exported:now,
  items:ITEMS.map(i=>{const s=st[i.id]||{};const comment=[(s.tags||[]).join(", "),s.comment||""].filter(Boolean).join(" · ");return{id:i.id,title:i.title,source:i.source,verdict:s.verdict||null,comment,tags:s.tags||[]}}).filter(i=>i.verdict||i.comment),
  revisions:{uso:"Proposte di un parlante nativo (non designer). Nessuna modifica automatica: chi mantiene il codice aggiorna la fonte una volta sola.",
   proposte:ITEMS.map(i=>{const s=st[i.id]||{};if(!s.dopo||!s.dopo.trim())return null;return{id:i.id,source:i.source,area:i.group,scope:"frase intera come mostrata",prima:i.text,dopo:s.dopo,nota:[s.verdict,(s.tags||[]).join(", "),s.comment].filter(Boolean).join(" · ")}}).filter(Boolean)}};
 const b=new Blob([JSON.stringify(out,null,1)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="giada-native-review.json";document.body.appendChild(a);a.click();a.remove()};
</script></body></html>`;
fs.writeFileSync(path.join(NA_DIR, "revisione.html"), naHtml);

// Nothing secret or personal may be in either pack: keys, emails, phone numbers, the real business names.
for (const f of [path.join(WB_DIR, "review.html"), path.join(WB_DIR, "items.json"), path.join(NA_DIR, "revisione.html"), path.join(NA_DIR, "items.json")]) {
  const t = fs.readFileSync(f, "utf8");
  const bad = [/sk-[A-Za-z0-9]{10}/, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/, /\+?\d[\d ]{8,}\d/, /ANTHROPIC_API_KEY|OPENAI_API_KEY|Bearer /, /Harsit|Fuori Orario/i].find((re) => re.test(t));
  if (bad) throw new Error(`${path.basename(f)} matches ${bad}`);
}
console.log(`workbook ${wb.length} items (returned by test needs ${wb.filter((w) => w.recall.length).length}, cut in what Giada is shown ${wb.filter((w) => w.cutAt).length}); native ${native.length} items`, Object.fromEntries(GROUPS.map(([g]) => [g, native.filter((n) => n.group === g).length])));
process.exit(0);
