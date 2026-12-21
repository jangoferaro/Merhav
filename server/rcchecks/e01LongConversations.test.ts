/**
 * RC focused check E01 (budget ledger on every model call, caps call $3 / task $6, chat output allowance).
 * Long real-shape conversations replayed through the REAL agent turn (runAgentTurn -> runToolLoop -> allowance()
 * -> reserve()) with a scripted model: the SDK stream is replaced in process, usage is reported at a real size
 * (Hebrew/Italian ~3 characters a token, the conversation cached after the first step). No network, no money.
 *
 * Asserted for each scenario: no step refused by the budget (no budget note), every step gets the full chat
 * allowance (never lowered by the money left), each reservation is under the $3 call cap, and the task (one turn:
 * all its steps) stays under $6. The worst case each scenario holds is printed ([E01] lines).
 */
import { beforeEach, describe, expect, it } from "vitest";
import zlib from "node:zlib";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const L = await import("../llm");
const OB = await import("../modules/economy/outputBudget");
const B = await import("../modules/economy/budget");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, listAgents } = await import("../modules/agents");
const { saveApprovals } = await import("../approvals");
const catalog = await import("../upgrades/catalog");

const M = ENV.model;
type Msg = { role: "user" | "assistant"; content: unknown };
type Step = { tool?: boolean; out: number; text?: string };
type Seen = { max_tokens: number; inTokens: number };

/** The scripted model. Usage as the API would report it for this request; max_tokens honoured (stops at the cap). */
function script(steps: Step[]) {
  const seen: Seen[] = [];
  let k = 0;
  let cached = 0;
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = (params: { max_tokens: number; system: unknown; tools?: unknown; messages: unknown }) => {
    const chars = JSON.stringify(params.system).length + JSON.stringify(params.tools ?? []).length + L.messagesChars(params.messages);
    const inTokens = Math.ceil(chars / 3) + L.messagesImages(params.messages) * 1600;
    seen.push({ max_tokens: params.max_tokens, inTokens });
    const s = steps[Math.min(k++, steps.length - 1)];
    const cut = s.out > params.max_tokens;
    const out = Math.min(s.out, params.max_tokens);
    const text = s.text ? (cut ? s.text.slice(0, Math.floor((s.text.length * out) / s.out)) : s.text) : "";
    const content = [...(text ? [{ type: "text", text }] : []), ...(s.tool && !cut ? [{ type: "tool_use", id: `tu${k}`, name: "no_such_tool", input: {} }] : [])];
    const usage = { input_tokens: 3, output_tokens: out, cache_read_input_tokens: Math.min(cached, inTokens), cache_creation_input_tokens: Math.max(0, inTokens - cached) };
    cached = inTokens;
    const message = { id: `m${k}`, type: "message", role: "assistant", model: M, content, stop_reason: cut ? "max_tokens" : s.tool ? "tool_use" : "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => message, currentMessage: message };
  };
  return seen;
}

const HE = "שלום, רציתי לשאול אם יש תור פנוי ביום שלישי אחרי הצהריים לתספורת ולצבע, ומה המחיר. ";
const IT = "Buongiorno, volevo sapere se c'è un posto libero martedì pomeriggio per taglio e colore, e quanto costa. ";
const txt = (ws: string, n: number) => (ws === "he1" ? HE : IT).repeat(Math.ceil(n / 80) + 1).slice(0, n);
/** A conversation of `pairs` exchanges, `chars` characters a message. */
const thread = (ws: string, pairs: number, chars: number): Msg[] =>
  Array.from({ length: pairs }, () => [
    { role: "user" as const, content: txt(ws, chars) },
    { role: "assistant" as const, content: [{ type: "text", text: txt(ws, chars) }] },
  ]).flat();
/** The owner's team chat: tool calls with large results among the messages (a records list, a mailbox read). */
function ownerThread(ws: string): Msg[] {
  const out: Msg[] = [];
  for (let i = 0; i < 40; i++) {
    out.push({ role: "user", content: txt(ws, 600) });
    if (i % 4 === 0) {
      out.push({ role: "assistant", content: [{ type: "tool_use", id: `h${i}`, name: "query_records", input: { app: "crm", entity: "leads" } }] });
      // the loop cuts a tool result at 60,000 characters; a long records list is 20,000-60,000
      out.push({ role: "user", content: [{ type: "tool_result", tool_use_id: `h${i}`, content: txt(ws, i % 8 === 0 ? 60000 : 20000) }] });
    }
    out.push({ role: "assistant", content: [{ type: "text", text: txt(ws, 1500) }] });
  }
  return out;
}
const PIC = { mime: "image/jpeg", base64: Buffer.alloc(200_000, 7).toString("base64") };

beforeEach(() => {
  catalog.resetCatalog();
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרת הדגמה','he','business',0), ('it1','Salone Demo','it','business',0)").run();
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('own','o@x.test','o','x',0,1)").run();
  for (const ws of ["he1", "it1"]) {
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?, 'own', 'owner')").run(ws);
    installTeam(ws);
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
  }
  OB.setStepResolver(() => null);
});

const ledger = (ws: string) =>
  db().prepare("SELECT task, est_usd, cost_usd, state FROM budget_ledger WHERE workspace_id = ? ORDER BY at, rowid").all(ws) as { task: string; est_usd: number; cost_usd: number; state: string }[];
const frontDesk = (ws: string) => listAgents(ws).find((a) => a.widget_enabled)!;
const ceo = (ws: string) => listAgents(ws).find((a) => a.department === "ceo" && !a.parent_id)!;

function check(ws: string, label: string, seen: Seen[], text: string, caps: number[] = seen.map(() => OB.OUTPUT_CAPS.chat)) {
  const rows = ledger(ws);
  const worst = Math.max(...rows.map((r) => r.est_usd));
  const billed = rows.reduce((s, r) => s + r.cost_usd, 0);
  // The task level counts settled steps + the open reservation of the step being made.
  const peakTask = Math.max(...rows.map((_, i) => rows.slice(0, i).reduce((s, r) => s + r.cost_usd, 0) + rows[i].est_usd));
  console.log(
    `[E01] ${label}: steps ${rows.length}, real input ${Math.min(...seen.map((s) => s.inTokens))}-${Math.max(...seen.map((s) => s.inTokens))} tokens, max_tokens ${[...new Set(seen.map((s) => s.max_tokens))].join("/")}, worst reservation $${worst.toFixed(3)} (cap $3), task peak $${peakTask.toFixed(3)} (cap $6), billed $${billed.toFixed(3)}`
  );
  expect(new Set(rows.map((r) => r.task)).size).toBe(1); // one turn = one task
  expect(rows.every((r) => r.state === "settled")).toBe(true);
  expect(worst).toBeLessThan(B.capFor("call", "*")!);
  expect(peakTask).toBeLessThan(B.capFor("task", "x")!);
  expect(seen.map((s) => s.max_tokens)).toEqual(caps); // never lowered by the money left
  expect(text).not.toMatch(/budget|תקציב/i);
  return { worst, peakTask };
}

describe.each(["he1", "it1"] as const)("E01 long conversations are not refused or cut by the budget (%s)", (ws) => {
  it("long phone call: 40 transcript turns, the agent checks the calendar and books (4 steps)", async () => {
    const seen = script([{ tool: true, out: 600 }, { tool: true, out: 600 }, { tool: true, out: 800 }, { out: 300, text: "ok" }]);
    const r = await runAgentTurn({ agent: frontDesk(ws), channel: "phone", history: thread(ws, 20, 260) as never, userText: txt(ws, 300), customerContact: "+972500000001" });
    check(ws, `${ws} phone 40 turns`, seen, r.text);
  });
  it("long WhatsApp thread with a photo and a transcribed voice note in the current message (6 steps)", async () => {
    const seen = script([...Array.from({ length: 5 }, () => ({ tool: true, out: 1500 })), { out: 900, text: "ok" }]);
    const r = await runAgentTurn({ agent: frontDesk(ws), channel: "whatsapp", history: thread(ws, 20, 900) as never, userText: `${txt(ws, 400)}\n[voice note] ${txt(ws, 2500)}`, images: [PIC], customerContact: "+972500000002" });
    check(ws, `${ws} whatsapp 40 msgs + photo + voice`, seen, r.text);
  });
  it("owner's long team chat (large tool results in the window) with 4 photos and a PDF read into text, 12 steps", async () => {
    const seen = script([...Array.from({ length: 11 }, () => ({ tool: true, out: 3000 })), { out: 2500, text: "ok" }]);
    const r = await runAgentTurn({ agent: ceo(ws), channel: "owner_whatsapp", history: ownerThread(ws) as never, userText: `${txt(ws, 500)}\n[file: price list]\n${txt(ws, 12000)}`, images: [PIC, PIC, PIC, PIC], byOwner: true });
    const { worst } = check(ws, `${ws} owner chat + 4 photos + PDF text`, seen, r.text);
    expect(worst).toBeGreaterThan(0.5); // a real-size window, not a trivial replay
  });
  it("a long document request in the owner's chat: an 18,000-token answer (thinking included) is not cut", async () => {
    // e4e2ffa as built: the answer stopped at 16,000 tokens and the cut text was given as the answer, with no note.
    // Now the step cut at the chat cap is made once more with up to 32,000 (production's allowance).
    const body = txt(ws, 40000);
    const seen = script([{ tool: true, out: 1500 }, { out: 18000, text: body }, { out: 18000, text: body }]);
    const r = await runAgentTurn({ agent: ceo(ws), channel: "web", history: thread(ws, 10, 800) as never, userText: txt(ws, 600), byOwner: true });
    check(ws, `${ws} long document`, seen, r.text, [OB.OUTPUT_CAPS.chat, OB.OUTPUT_CAPS.chat, OB.OUTPUT_CAPS.long]);
    expect(r.text.length).toBe(body.length);
    expect(JSON.stringify(r.appended)).not.toContain(body.slice(0, 100) + body.slice(0, 100)); // the cut try is not kept
    expect(r.appended.filter((m) => m.role === "assistant" && JSON.stringify(m.content).includes(body.slice(0, 200)))).toHaveLength(1);
  });
  it("a customer's WhatsApp answer cut at the chat cap is redone once and the customer gets only the whole answer", async () => {
    const body = txt(ws, 40000);
    const seen = script([{ out: 18000, text: body }, { out: 18000, text: body }]);
    const r = await runAgentTurn({ agent: frontDesk(ws), channel: "whatsapp", history: [] as never, userText: txt(ws, 200), customerContact: "+972500000003" });
    check(ws, `${ws} customer long answer`, seen, r.text, [OB.OUTPUT_CAPS.chat, OB.OUTPUT_CAPS.long]);
    expect(r.text.length).toBe(body.length);
  });
  it("an ordinary step is never redone: a step cut by the money left (not the chat cap) keeps today's behaviour", async () => {
    const seen = script([{ out: 900, text: "ok" }]);
    await runAgentTurn({ agent: ceo(ws), channel: "web", history: [] as never, userText: "hi", byOwner: true });
    expect(seen.map((s) => s.max_tokens)).toEqual([OB.OUTPUT_CAPS.chat]);
  });
});

// ---- a PDF the owner sends on WhatsApp (or uploads to the knowledge): pdfToText's reservation ----
function fakePdf(pages: number, bytes: number, packed = false) {
  const pageObjs = Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n`).join("");
  let head = "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Count " + pages + " >>\nendobj\n";
  if (packed) {
    const z = zlib.deflateSync(Buffer.from(pageObjs, "latin1"));
    head += `99 0 obj\n<< /Type /ObjStm /N ${pages} /First 10 /Filter /FlateDecode /Length ${z.length} >>\nstream\n`;
    return Buffer.concat([Buffer.from(head, "latin1"), z, Buffer.from("\nendstream\nendobj\n", "latin1"), Buffer.alloc(Math.max(0, bytes - head.length - z.length - 30), 0x41)]);
  }
  const body = head + pageObjs;
  return Buffer.concat([Buffer.from(body, "latin1"), Buffer.alloc(Math.max(0, bytes - body.length), 0x41)]);
}
function pdfModel() {
  (L.llm().messages as unknown as { stream: unknown }).stream = () => {
    const message = { id: "p", type: "message", role: "assistant", model: M, content: [{ type: "text", text: "מחירון / Listino" }], stop_reason: "end_turn", usage: { input_tokens: 60000, output_tokens: 3000 } };
    return { on: () => undefined, finalMessage: async () => message, currentMessage: message };
  };
}
const oldPdfEst = (bytes: number) => L.worstCase(M, 0, 0, 64000) + (bytes / 20) * 5e-6;

describe("E01 a large PDF (scanned brochure / price list) is read, not refused by the $3 call cap", () => {
  it.each([
    ["12 MB, 24 pages (plain page objects)", 24, 12_000_000, false],
    ["14 MB, 30 pages (pages packed in a compressed object stream)", 30, 14_000_000, true],
  ] as const)("%s", async (label, pages, bytes, packed) => {
    pdfModel();
    const buf = fakePdf(pages, bytes, packed);
    expect(L.pdfPages(buf)).toBe(pages);
    expect(oldPdfEst(buf.length)).toBeGreaterThan(3); // the candidate as built (e4e2ffa) refused this file
    const text = await L.pdfToText("he1", buf.toString("base64"));
    expect(text).toContain("Listino");
    const row = ledger("he1").at(-1)!;
    console.log(`[E01] pdf ${label}: reservation $${row.est_usd.toFixed(3)} (was $${oldPdfEst(buf.length).toFixed(3)}), billed $${row.cost_usd.toFixed(3)}`);
    expect(row.est_usd).toBeLessThan(3);
    expect(row.est_usd).toBeGreaterThanOrEqual(L.worstCase(M, 0, 0, 64000) + pages * L.PDF_PAGE_TOKENS * 5e-6 - 1e-6);
  });
  it("pages that cannot be counted keep the old (byte) bound: never a smaller reservation than before", () => {
    const buf = Buffer.concat([Buffer.from("%PDF-1.7\n", "latin1"), Buffer.alloc(3_000_000, 0x41)]);
    expect(L.pdfPages(buf)).toBeNull();
    expect(L.pdfInputTokens(buf)).toBe(buf.length / 20);
    const bad = Buffer.from("%PDF-1.7\n9 0 obj\n<< /Type /ObjStm /N 3 >>\nstream\nnot-deflate-data\nendstream\nendobj\n", "latin1");
    expect(L.pdfPages(bad)).toBeNull();
  });
  it("a small text PDF keeps the byte bound when it is the smaller one", () => {
    const buf = fakePdf(80, 200_000);
    expect(L.pdfInputTokens(buf)).toBe(buf.length / 20);
  });
});

const BIG_N = Number(process.env.E01_BIG_N ?? 17);
describe("E01 where the task cap starts to bite (documented boundary, not an ordinary turn)", () => {
  it("an owner turn of 12 steps over a ~420k-token window (17 maxed tool results in the 120-message window) closes with an answer, never an error", async () => {
    const big: Msg[] = [];
    for (let i = 0; i < BIG_N; i++) {
      big.push({ role: "user", content: txt("he1", 400) });
      big.push({ role: "assistant", content: [{ type: "tool_use", id: `g${i}`, name: "gmail_read", input: {} }] });
      big.push({ role: "user", content: [{ type: "tool_result", tool_use_id: `g${i}`, content: txt("he1", 60000) }] });
      big.push({ role: "assistant", content: [{ type: "text", text: txt("he1", 1000) }] });
    }
    const seen = script([...Array.from({ length: 11 }, () => ({ tool: true, out: 3000 })), { out: 2500, text: "סיכום" }]);
    const r = await runAgentTurn({ agent: ceo("he1"), channel: "web", history: big as never, userText: txt("he1", 500), byOwner: true });
    const rows = ledger("he1");
    console.log(
      `[E01] boundary: real input ${Math.max(...seen.map((s) => s.inTokens))} tokens, steps run ${rows.length}, max_tokens ${seen.map((s) => s.max_tokens).join("/")}, billed $${rows.reduce((s, x) => s + x.cost_usd, 0).toFixed(3)}, ended: ${JSON.stringify(r.text.slice(-160))}`
    );
    expect(typeof r.text).toBe("string");
  });
});
