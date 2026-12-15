/**
 * 7D.12: dry harness for the agents outside the studio. For each role and channel, one real agent turn
 * (server/modules/agents.ts runAgentTurn: the product's own system prompt, tools, history rules and model choice)
 * with a fake model: no key, no network, no money. It proves
 *   1. which model each role's turn runs on today, and with the product's only lever (CUSTOMER_MODEL / PHONE_MODEL);
 *   2. a per-role assignment (the experiment's switch, Claude candidates by model id) reaches the request;
 *   3. what one turn costs per candidate, from the request the product really builds (its input measured in characters,
 *      at 2.5 chars/token for the safe side and 3.5 for the likely side) and an assumed answer length per task.
 * OpenAI candidates are not routed here: the agent turn is a tool loop (Messages API tools + streaming); a translation
 * to OpenAI tools is not built, and gpt-6-luna on Chat Completions allows function calling only with reasoning "none".
 *
 *   npx tsx scripts/studio-lab/phase7d12/routing/run-tasks.mts <out dir> [--assign=frontdesk:haiku,care:sonnet]
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const OUT = path.resolve(args.find((a) => !a.startsWith("--")) ?? "tasks-out");
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ASSIGN = Object.fromEntries(
  flag("assign", "frontdesk:haiku,setter:sonnet,qualifier:haiku,care:sonnet,kb:haiku,reminders:haiku,collections:sonnet,followup:sonnet,analyst:sonnet,proposals:sonnet")
    .split(",")
    .map((x) => x.split(":") as [string, string])
);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.CUSTOMER_MODEL;
delete process.env.PHONE_MODEL;
globalThis.fetch = (async (u: unknown) => {
  throw new Error(`dry run: network call refused (${String(u).slice(0, 80)})`);
}) as typeof fetch;

const { ENV } = await import("../../../../server/env");
Object.assign(ENV, { dataDir: path.join(OUT, "data"), market: null });
fs.mkdirSync(ENV.dataDir, { recursive: true });
const { openDb, setDb, db } = await import("../../../../server/db");
setDb(openDb(path.join(OUT, "tasks.db")));
const { llm } = await import("../../../../server/llm");
const { installTeam } = await import("../../../../server/modules/team");
const { listAgents, runAgentTurn } = await import("../../../../server/modules/agents");
const { installFake } = await import("../../phase7d4ad/fake");
const { priceOf, usdOf } = await import("./prices");

installFake(llm());
type Seen = { tag: string; askedModel: string; sentModel: string; chars: number; tools: number; maxTokens: number; effort?: string };
const seen: Seen[] = [];
let tag = "";
let assignTo: string | null = null;
for (const t of [llm().messages, llm().beta.messages] as unknown as Record<string, (p: Record<string, unknown>) => unknown>[]) {
  for (const fn of ["stream", "create"] as const) {
    const inner = t[fn];
    t[fn] = (p: Record<string, unknown>) => {
      const sent = assignTo ? priceOf(assignTo).model : String(p.model);
      seen.push({ tag, askedModel: String(p.model), sentModel: sent, chars: JSON.stringify([p.system, p.tools, p.messages]).length, tools: ((p.tools as unknown[]) ?? []).length, maxTokens: Number(p.max_tokens), effort: (p.output_config as { effort?: string } | undefined)?.effort });
      return inner({ ...p, model: sent });
    };
  }
}

/** The tasks: role, channel, what is asked, and the answer length assumed for pricing (tokens, thinking included). */
const TASKS = [
  { role: "frontdesk", channel: "widget", text: { he: "היי, יש לכם תור פנוי מחר אחרי 17:00? כמה עולה תספורת?", it: "Ciao, avete posto domani dopo le 17? Quanto costa un taglio?" }, out: 600, what: "customer service, booking question" },
  { role: "frontdesk", channel: "whatsapp", text: { he: "אני צריכה לבטל את התור של יום חמישי", it: "Devo disdire l'appuntamento di giovedì" }, out: 600, what: "cancellation" },
  { role: "frontdesk", channel: "phone", text: { he: "שלום, רציתי לקבוע תור", it: "Buongiorno, vorrei prenotare" }, out: 300, what: "phone booking (live)" },
  { role: "setter", channel: "widget", text: { he: "אפשר לקבוע פגישת היכרות ביום ראשון?", it: "Possiamo fissare un incontro domenica?" }, out: 600, what: "booking a meeting" },
  { role: "qualifier", channel: "widget", text: { he: "אני מחפש מישהו לשיפוץ מטבח, תקציב בערך 40 אלף", it: "Cerco qualcuno per rifare la cucina, budget circa 15 mila" }, out: 600, what: "lead qualification" },
  { role: "care", channel: "email", text: { he: "קיבלתי חשבונית כפולה, מה עושים?", it: "Ho ricevuto due fatture uguali, cosa faccio?" }, out: 700, what: "complaint / billing service" },
  { role: "kb", channel: "widget", text: { he: "יש לכם חניה? ומה שעות הפתיחה?", it: "Avete parcheggio? Che orari fate?" }, out: 400, what: "knowledge answer" },
  { role: "reminders", channel: "team", text: { he: "הכן תזכורות לכל התורים של מחר, וסכם.", it: "Prepara i promemoria per gli appuntamenti di domani e riassumi." }, out: 1500, what: "routine: reminders" },
  { role: "collections", channel: "team", text: { he: "הכן תזכורות לתשלומים שעבר מועדם, וסכם כמה כסף פתוח.", it: "Prepara i solleciti per i pagamenti scaduti e riassumi quanto è aperto." }, out: 1500, what: "routine: collections" },
  { role: "followup", channel: "team", text: { he: "הכן הודעות מעקב ללידים שהגיע מועד המעקב שלהם, וסכם.", it: "Prepara i messaggi di follow-up per i lead in scadenza e riassumi." }, out: 1500, what: "routine: lead follow-up" },
  { role: "proposals", channel: "team", text: { he: "הכן הצעת מחיר לשיפוץ חדר רחצה לפי המחירון", it: "Prepara un preventivo per un bagno secondo il listino" }, out: 2500, what: "quote" },
  { role: "analyst", channel: "team", text: { he: "הכן דוח שבועי קצר על הלידים, התורים והלקוחות, עם 3 תובנות.", it: "Prepara un breve report settimanale su lead, appuntamenti e clienti, con 3 spunti." }, out: 2500, what: "routine: weekly report" },
  { role: "ceo", channel: "team", text: { he: "בוקר טוב, מה מחכה לי היום לאישור?", it: "Buongiorno, cosa devo approvare oggi?" }, out: 1500, what: "owner chat (manager)" },
] as const;

const rows: Record<string, unknown>[] = [];
for (const market of ["he", "it"] as const) {
  const ws = `tasks_${market}`;
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, market === "he" ? "סטודיו ליאת" : "Studio Bella", "", market, Date.now(), "{}");
  installTeam(ws);
  const agents = listAgents(ws);
  for (const mode of ["today", "customer_lever", "per_role"] as const) {
    process.env.CUSTOMER_MODEL = mode === "customer_lever" ? "claude-haiku-5-5" : "";
    Object.assign(ENV, { customerModel: mode === "customer_lever" ? "claude-haiku-5-5" : ENV.model });
    for (const t of TASKS) {
      const a = agents.find((x) => x.catalog_key === t.role);
      if (!a) {
        rows.push({ market, mode, role: t.role, channel: t.channel, error: "no agent with this role" });
        continue;
      }
      tag = `${market}/${mode}/${t.role}/${t.channel}`;
      assignTo = mode === "per_role" ? (ASSIGN[t.role] ?? null) : null;
      const before = seen.length;
      let error = "";
      try {
        await runAgentTurn({ agent: a, channel: t.channel, history: [], userText: t.text[market], byOwner: t.channel === "team" });
      } catch (e) {
        error = String((e as Error).message ?? e).slice(0, 200);
      }
      const calls = seen.slice(before);
      const c = calls[0];
      const usd = (id: string, cpt: number) => (c ? usdOf(id, { input_tokens: Math.ceil(c.chars / cpt), output_tokens: t.out }) : 0);
      rows.push({
        market,
        mode,
        role: t.role,
        channel: t.channel,
        what: t.what,
        calls: calls.length,
        askedModel: c?.askedModel,
        sentModel: c?.sentModel,
        tools: c?.tools,
        effort: c?.effort,
        inputChars: c?.chars,
        error,
        perTurnUsd: c ? Object.fromEntries(["opus", "sonnet", "haiku"].map((id) => [id, `${usd(id, 3.5).toFixed(4)}-${usd(id, 2.5).toFixed(4)}`])) : null,
      });
    }
  }
}
process.env.CUSTOMER_MODEL = "";
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify({ assign: ASSIGN, prices: ["opus", "sonnet", "haiku"].map((id) => priceOf(id)), rows }, null, 2));
const line = (r: Record<string, unknown>) => `${r.market} ${String(r.mode).padEnd(14)} ${String(r.role).padEnd(11)} ${String(r.channel).padEnd(8)} calls=${r.calls} asked=${r.askedModel} sent=${r.sentModel} tools=${r.tools} chars=${r.inputChars} ${r.error ? `ERR ${r.error}` : ""}`;
console.log(rows.map(line).join("\n"));
process.exit(0);
