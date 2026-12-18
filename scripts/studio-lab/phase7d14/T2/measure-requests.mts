/**
 * 7D.14 T2: what one agent request really carries, assembled by the product's own code (agents.ts runTurn ->
 * llm.ts runToolLoop), measured locally with a fake model. No paid call, no network, no key.
 *
 * The fake model records every request the product sends (system, tools, messages) and answers from a script:
 * a tool call (the real tool runs against the local database) or a final text. So the request sizes below are
 * MEASURED (characters of the real assembled request); tokens are ESTIMATED from characters (no Claude tokenizer
 * offline; count_tokens is an API call and is not allowed here): ASCII at 3.5-4 chars/token, other scripts
 * (Hebrew, accented Italian letters) at 1.5-2.5 chars/token; E's forecast used 2.5 chars/token for everything.
 *
 * Usage: npx tsx scripts/studio-lab/phase7d14/T2/measure-requests.mts [out.json]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.resolve(import.meta.dirname, "../../../..");
const OUT = path.resolve(process.argv[2] ?? path.join(REPO, "docs/agents-audit/7d14/T2/requests.json"));
const srv = (p: string) => import(path.join(REPO, "server", p));

// Dry: no key, no network.
process.env.ANTHROPIC_API_KEY = "dry-run-not-a-key";
delete process.env.OPENAI_API_KEY;
delete process.env.ELEVENLABS_API_KEY;
globalThis.fetch = (async (u: unknown) => {
  throw new Error(`measure: network refused (${String(u).slice(0, 80)})`);
}) as typeof fetch;

/** Characters split by script; token estimate as a band. */
export function charsOf(s: string) {
  let ascii = 0;
  let other = 0;
  for (const ch of s) (ch.charCodeAt(0) < 128 ? ascii++ : other++);
  return { chars: ascii + other, ascii, other };
}
export function tokensBand(c: { ascii: number; other: number }) {
  return { low: Math.round(c.ascii / 4 + c.other / 2.5), high: Math.round(c.ascii / 3.5 + c.other / 1.5), e25: Math.round((c.ascii + c.other) / 2.5) };
}

type Step = { tool: string; input: Record<string, unknown> } | { text: string };
type Req = { feature: string; model: string; effort: string; system: string; tools: unknown[]; messages: unknown[] };

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t2-measure-"));
  const { ENV } = await srv("env.ts");
  Object.assign(ENV, { dataDir: path.join(tmp, "data"), market: null });
  fs.mkdirSync(ENV.dataDir, { recursive: true });
  const { openDb, setDb, db } = await srv("db.ts");
  setDb(openDb(path.join(tmp, "m.db")));
  const { llm } = await srv("llm.ts");

  // The fake model: records each request, answers from the current script.
  const captured: Req[] = [];
  let script: Step[] = [];
  let n = 0;
  const reply = (p: Record<string, unknown>) => {
    captured.push({ feature: "", model: String(p.model), effort: String((p.output_config as { effort?: string })?.effort ?? ""), system: String(p.system ?? ""), tools: (p.tools as unknown[]) ?? [], messages: JSON.parse(JSON.stringify(p.messages)) });
    const step = script.shift() ?? { text: "בשמחה." };
    const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    if ("tool" in step) return { id: `m${++n}`, type: "message", role: "assistant", model: p.model, content: [{ type: "tool_use", id: `tu${n}`, name: step.tool, input: step.input }], stop_reason: "tool_use", usage };
    return { id: `m${++n}`, type: "message", role: "assistant", model: p.model, content: [{ type: "text", text: step.text }], stop_reason: "end_turn", usage };
  };
  const c = llm() as unknown as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
  const stream = (p: Record<string, unknown>) => {
    const m = reply(p);
    return { on: () => undefined, finalMessage: async () => m, abort: () => undefined };
  };
  c.beta.messages.stream = stream;
  c.messages.stream = stream;
  c.messages.create = async (p: Record<string, unknown>) => reply(p);
  c.beta.messages.create = c.messages.create;

  const { createUserWithWorkspace } = await srv("auth.ts");
  const { installTeam } = await srv("modules/team.ts");
  const { listAgents, runAgentTurn } = await srv("modules/agents.ts");
  const { saveBookingSettings, getBookingSettings } = await srv("modules/booking.ts");
  const { addMemory } = await srv("modules/memory.ts");

  /** The same test business as 7D.13 E1 (a hair salon), Business plan, booking on, the full team installed. */
  async function business(market: "he" | "it", memories: number) {
    const he = market === "he";
    const { workspaceId } = createUserWithWorkspace(`t2-${market}-${memories}-${Date.now()}@example.com`, he ? "ליאת" : "Giulia", "x-not-a-password-123", he ? "סטודיו ליאת" : "Studio Bella", market, { verified: true });
    const profile = he
      ? { services: [{ name: "תספורת אישה", price: "180 ₪", duration: "45 דקות" }, { name: "צבע שורש", price: "260 ₪", duration: "90 דקות" }, { name: "פן", price: "90 ₪", duration: "30 דקות" }], hours: "א'-ה' 9:00-19:00, ו' 8:00-14:00", address: "כצנלסון 40, גבעתיים", phone: "03-5550000" }
      : { services: [{ name: "Taglio donna", price: "35 €", duration: "45 min" }, { name: "Colore radice", price: "55 €", duration: "90 min" }, { name: "Piega", price: "20 €", duration: "30 min" }], hours: "mar-sab 9:00-19:00", address: "Via Roma 12, Bologna", phone: "051 555 0000" };
    db()
      .prepare("UPDATE workspaces SET plan = 'business', trial_ends_at = NULL, business_description = ?, profile = ? WHERE id = ?")
      .run(he ? "מספרה בגבעתיים: תספורות, צבע ופן לנשים." : "Parrucchiera a Bologna: taglio, colore e piega per donna.", JSON.stringify(profile), workspaceId);
    if (!(db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ?").get(workspaceId) as { n: number }).n) installTeam(workspaceId);
    const s = getBookingSettings(workspaceId).settings;
    saveBookingSettings(workspaceId, { ...s, enabled: true });
    for (let i = 0; i < memories; i++) addMemory(workspaceId, (he ? "העדפה קבועה של הבעלים מספר " : "Preferenza fissa del titolare numero ") + (i + 1) + (he ? ": תמיד להזכיר חניה חינם ברחוב הסמוך." : ": ricordare sempre il parcheggio gratuito nella via accanto."));
    return workspaceId as string;
  }

  /** Sizes of one captured request, by part. */
  const sizeOf = (r: Req) => {
    const sys = charsOf(r.system);
    const tools = charsOf(JSON.stringify(r.tools));
    const msgs = charsOf(JSON.stringify(r.messages));
    const all = { ascii: sys.ascii + tools.ascii + msgs.ascii, other: sys.other + tools.other + msgs.other };
    return {
      model: r.model,
      effort: r.effort,
      toolCount: r.tools.length,
      toolNames: (r.tools as { name: string }[]).map((t) => t.name),
      systemChars: sys.chars,
      toolChars: tools.chars,
      messageChars: msgs.chars,
      messages: r.messages.length,
      totalChars: sys.chars + tools.chars + msgs.chars,
      tokens: tokensBand(all),
      systemTokens: tokensBand(sys),
      toolTokens: tokensBand(tools),
      messageTokens: tokensBand(msgs),
    };
  };

  const out: Record<string, unknown> = { measuredAt: new Date().toISOString(), method: "fake model; the product's own runAgentTurn/runToolLoop assembled every request; tokens estimated from characters (band low/high, and E's 2.5 chars/token as e25)" };

  for (const market of ["he", "it"] as const) {
    const ws = await business(market, 0);
    const agents = listAgents(ws) as { id: string; catalog_key?: string; name: string; widget_enabled: boolean; parent_id: string | null; tools: string[] }[];
    // 1. The first call of a customer turn, every team member on the widget (who would answer customers is
    //    the front desk; the others show the range).
    const firstCalls: Record<string, unknown>[] = [];
    for (const a of agents) {
      captured.length = 0;
      script = [{ text: market === "he" ? "שלום! איך אפשר לעזור?" : "Ciao! Come posso aiutarti?" }];
      try {
        await runAgentTurn({ agent: a, channel: "widget", history: [], userText: market === "he" ? "היי, יש לכם תור פנוי מחר?" : "Ciao, avete un posto libero domani?" });
      } catch (e) {
        firstCalls.push({ key: a.catalog_key, error: String((e as Error).message).slice(0, 120) });
        continue;
      }
      firstCalls.push({ key: a.catalog_key, frontDesk: a.widget_enabled, ...sizeOf(captured[0]) });
    }
    // 2. A whole booking conversation with the front desk on WhatsApp (6 customer messages): the history grows,
    //    tools run for real against the local calendar.
    const fd = agents.find((a) => a.widget_enabled) ?? agents[0];
    const he = market === "he";
    const convo: { user: string; steps: Step[] }[] = [
      { user: he ? "היי, כמה עולה צבע שורש?" : "Ciao, quanto costa il colore radice?", steps: [{ text: he ? "צבע שורש עולה 260 ₪ ולוקח כשעה וחצי. רוצה לקבוע תור?" : "Il colore radice costa 55 € e dura circa un'ora e mezza. Vuoi prenotare?" }] },
      { user: he ? "כן, מה יש ביום חמישי?" : "Sì, cosa c'è giovedì?", steps: [{ tool: "check_availability", input: { days: 7, service: he ? "צבע שורש" : "Colore radice" } }, { text: he ? "ביום חמישי פנוי ב-10:00, 12:30 או 16:00. מה מתאים?" : "Giovedì ci sono le 10:00, le 12:30 o le 16:00. Quale preferisci?" }] },
      { user: he ? "12:30. אני דנה כהן 0501234567" : "12:30. Sono Anna Rossi 3331234567", steps: [{ tool: "check_availability", input: { days: 3, service: he ? "צבע שורש" : "Colore radice" } }, { tool: "book_appointment", input: { service: he ? "צבע שורש" : "Colore radice", date: "2027-01-07", time: "12:30", customer_name: he ? "דנה כהן" : "Anna Rossi", phone: he ? "0501234567" : "3331234567" } }, { text: he ? "קבעתי לך צבע שורש ביום חמישי 7.1 ב-12:30, דנה. נתראה!" : "Fatto: colore radice giovedì 7/1 alle 12:30, Anna. A presto!" }] },
      { user: he ? "יש חניה?" : "C'è parcheggio?", steps: [{ tool: "search_knowledge", input: { query: he ? "חניה" : "parcheggio" } }, { text: he ? "אין לי מידע על חניה, אבדוק עם הצוות." : "Non ho informazioni sul parcheggio, chiedo al team." }] },
      { user: he ? "ואפשר להוסיף גם פן?" : "Posso aggiungere anche la piega?", steps: [{ text: he ? "בטח, פן עולה 90 ₪. להוסיף לתור של יום חמישי?" : "Certo, la piega costa 20 €. La aggiungo a giovedì?" }] },
      { user: he ? "כן תודה" : "Sì grazie", steps: [{ tool: "find_booking", input: {} }, { text: he ? "רשמתי. תודה דנה!" : "Fatto. Grazie Anna!" }] },
    ];
    const turns: Record<string, unknown>[] = [];
    let history: unknown[] = [];
    for (const t of convo) {
      captured.length = 0;
      script = [...t.steps];
      const r = await runAgentTurn({ agent: fd, channel: "whatsapp", history, userText: t.user, customerContact: he ? "+972501234567" : "+393331234567" });
      history = [...history, ...r.appended];
      const calls = captured.map(sizeOf);
      turns.push({ user: t.user, calls: calls.length, toolsCalled: t.steps.filter((s) => "tool" in s).map((s) => (s as { tool: string }).tool), inputCharsAllCalls: calls.reduce((s, x) => s + x.totalChars, 0), tokensAllCalls: { low: calls.reduce((s, x) => s + x.tokens.low, 0), high: calls.reduce((s, x) => s + x.tokens.high, 0), e25: calls.reduce((s, x) => s + x.tokens.e25, 0) }, perCall: calls.map((x) => ({ totalChars: x.totalChars, messageChars: x.messageChars, tokens: x.tokens })) });
    }
    // 3. The same front desk with 25 saved owner preferences (the cap memoriesPrompt keeps), first call.
    const ws25 = await business(market, 25);
    const fd25 = (listAgents(ws25) as typeof agents).find((a) => a.widget_enabled)!;
    captured.length = 0;
    script = [{ text: "ok" }];
    await runAgentTurn({ agent: fd25, channel: "widget", history: [], userText: he ? "היי" : "Ciao" });
    const with25Memories = sizeOf(captured[0]);
    // 4. The owner's request to the CEO (dashboard, byOwner) and a routine (no person in the chat): first call.
    const ceo = agents.find((a) => !a.parent_id && !a.widget_enabled) ?? agents[0];
    captured.length = 0;
    script = [{ text: "ok" }];
    await runAgentTurn({ agent: ceo, channel: "web", history: [], userText: he ? "מה המצב השבוע?" : "Come va questa settimana?", byOwner: true });
    const ownerToCeo = sizeOf(captured[0]);
    captured.length = 0;
    script = [{ text: "ok" }];
    await runAgentTurn({ agent: ceo, channel: "routine", history: [], userText: he ? "הכן סיכום בוקר." : "Prepara il riepilogo del mattino." });
    const routineCeo = sizeOf(captured[0]);
    // 5. A phone reply (the front desk, effort low): first call.
    captured.length = 0;
    script = [{ text: "ok" }];
    let phone: unknown = null;
    try {
      await runAgentTurn({ agent: fd, channel: "phone", history: [], userText: he ? "שלום, אני רוצה לקבוע תור" : "Buongiorno, vorrei prenotare", customerContact: he ? "+972501234567" : "+393331234567" });
      phone = sizeOf(captured[0]);
    } catch (e) {
      phone = { error: String((e as Error).message).slice(0, 160) };
    }
    out[market] = { agents: agents.length, frontDesk: fd.catalog_key, firstCalls, conversation: turns, with25Memories, ownerToCeo, routineCeo, phone };
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`wrote ${OUT}`);
}

await main();
process.exit(0);
