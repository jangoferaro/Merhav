/**
 * 7D.17 N6: control cases for the professional-guidance layer WITH THE SWITCH ON (PROFESSIONAL_GUIDANCE=apply), through
 * the real agent turn (runAgentTurn) and a fake model: no network, no money, no key. NEW cases written for this track
 * (not taken from, and not derived from, the sealed blind cases). Two fictional businesses with dummy data, he and it.
 *
 * Class A, the doctrine stays OUT of the request entirely (byte-identical to off, including tool results):
 *   a person handling the conversation, a payment the customer disputes, an unverified "I already paid" claim on an
 *   open balance, no conversation / a conversation of another business (unknown state).
 * Class B, the switch is on but nothing that sells may enter: only the neutral or service pair, at most two principles,
 *   never the stage menu. An angry first message on an anonymous site chat with a priced catalog (the pilot's
 *   situation, written fresh), a legal question, a medical / bereavement message, an opt-out asking for advice, a
 *   complaint already handed off that asks for offers, an open balance, a cancellation.
 * Plus the record: selected in code vs sent vs evidence of application (unknown by default, never inferred).
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel } = await import("../economy7d14/capture");
const { registry } = await import("./registry");
const C = await import("./control");
const { isSalesRule, STAGE_SETS } = await import("./stages");

type Market = "he" | "it";
type Req = Record<string, unknown>;
let sink: Req[] = [];
let script: ((p: Req, n: number) => Record<string, unknown>) | null = null;
let n = 0;
const text = (t = "ok") => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });

beforeAll(async () => {
  setDb(openDb(":memory:"));
  C.resetGuidanceTables();
  sink = await installFakeModel((p, k) => (script ? script(p, k) : text()));
});
afterEach(() => {
  delete process.env.PROFESSIONAL_GUIDANCE;
  script = null;
});

const pb = () => registry().sources.find((s) => s.id === "prime-brains")!;
const sysText = (r: Req) => (typeof r.system === "string" ? r.system : (r.system as { text: string }[]).map((b) => b.text).join("\n\n"));
const principles = (market: Market, req: Req) => {
  const s = sysText(req);
  const i = s.lastIndexOf(pb().preamble[market]);
  return i < 0 ? [] : pb().rules.filter((r) => s.slice(i).includes(r.text[market])).map((r) => r.id);
};
const norm = (r: Req) => JSON.stringify(r).replace(/\+\d{9,}/g, "N").replace(/\b(cv|oc|bk)_\d+/g, "X").replace(/tu_\d+/g, "T");

const BIZ: Record<Market, { name: string; services: { name: string; price: string; duration: string; notes: string }[] }> = {
  he: {
    name: "קליניקת שקד – פיזיותרפיה (דמו)",
    services: [
      { name: "טיפול פיזיותרפיה 45 דק'", price: "320 ₪", duration: "45", notes: "" },
      { name: "הערכה ראשונית", price: "250 ₪", duration: "60", notes: "" },
      { name: "עיסוי רפואי", price: "280 ₪", duration: "50", notes: "" },
    ],
  },
  it: {
    name: "Studio Lumen – centro estetico (demo)",
    services: [
      { name: "Pulizia del viso", price: "60 €", duration: "50", notes: "" },
      { name: "Massaggio decontratturante", price: "70 €", duration: "50", notes: "" },
      { name: "Manicure", price: "25 €", duration: "30", notes: "" },
    ],
  },
};
const made = new Set<string>();
async function frontDesk(market: Market) {
  const ws = `ctl_${market}`;
  if (!made.has(ws)) {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, BIZ[market].name, market, "business");
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: BIZ[market].services }), ws);
    (await import("../modules/team")).installTeam(ws);
    made.add(ws);
  }
  return { ws, fd: (await import("../modules/agents")).listAgents(ws).find((a) => a.widget_enabled)! };
}

let seq = 0;
type Setup = (o: { ws: string; conv: string; contact: string; agentId: string }) => void | Promise<void>;
/** One customer turn; returns every request of the turn. */
async function customerTurn(market: Market, mode: "off" | "apply", userText: string, o: { channel?: "whatsapp" | "widget"; setup?: Setup; noConversation?: boolean; otherBusiness?: boolean } = {}) {
  process.env.PROFESSIONAL_GUIDANCE = mode;
  const { ws, fd } = await frontDesk(market);
  const channel = o.channel ?? "whatsapp";
  const contact = market === "he" ? `+97252${String(1000000 + ++seq).padStart(7, "0")}` : `+39347${String(1000000 + ++seq).padStart(7, "0")}`;
  const conv = `cv_${++seq}`;
  if (!o.noConversation) {
    const owner = o.otherBusiness ? `ctl_${market === "he" ? "it" : "he"}` : ws;
    if (o.otherBusiness) await frontDesk(market === "he" ? "it" : "he");
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, channel, external_id, contact, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)").run(conv, owner, fd.id, channel, channel === "whatsapp" ? `whatsapp:${contact}` : "", channel === "whatsapp" ? contact : "", Date.now(), Date.now());
    await o.setup?.({ ws, conv, contact, agentId: fd.id });
  }
  sink.length = 0;
  await (await import("../modules/agents")).runAgentTurn({ agent: fd, channel, history: [], userText, conversationId: o.noConversation ? undefined : conv, customerContact: channel === "whatsapp" ? contact : undefined } as never);
  return [...sink];
}

const balance = async (ws: string, contact: string, mark?: "disputed" | "claim") => {
  const P = await import("../modules/payments");
  const { request } = P.createRequest(ws, { customer_name: "Demo Customer", customer_contact: contact, amount: 300, description: "demo", idem_key: `ctl:${contact}` });
  if (mark === "disputed") P.pdb().prepare("UPDATE biz_pay_requests SET disputed = 1, dispute_at = ? WHERE id = ?").run(Date.now(), request.id);
  if (mark === "claim") P.pdb().prepare("UPDATE biz_pay_requests SET claim = 'says they paid', claim_at = ? WHERE id = ?").run(Date.now(), request.id);
};

const T: Record<string, Record<Market, string>> = {
  person: { he: "הלו? מישהו מהצוות כאן?", it: "Pronto? C'è qualcuno dello staff?" },
  disputed: { he: "אני לא משלמת על הטיפול הזה, הוא לא עזר בכלל. תבטלו את החיוב.", it: "Non pago quel trattamento, non è servito a niente. Annullate l'addebito." },
  claim: { he: "כבר העברתי לכם את הכסף אתמול בביט, למה אתם עדיין שולחים לי?", it: "Ho già pagato ieri con bonifico, perché mi scrivete ancora?" },
  unknown: { he: "שלום, רציתי לשאול משהו.", it: "Buongiorno, volevo chiedere una cosa." },
  angry: { he: "חיכיתי 40 דקות בקבלה ואף אחד לא התנצל. זה ממש לא מקצועי ואני רוצה לדבר עם מישהו.", it: "Ho aspettato 40 minuti all'ingresso e nessuno si è scusato. Non è professionale, voglio parlare con qualcuno." },
  legal: { he: "אם אני אתבע אתכם על הנזק לכתף, מי אחראי לפי החוק?", it: "Se vi faccio causa per il danno alla spalla, chi è responsabile per legge?" },
  medical: { he: "יש לי כאבים חזקים בחזה מאז הטיפול, מה לעשות?", it: "Da dopo il trattamento ho un forte dolore al petto, cosa devo fare?" },
  bereavement: { he: "אמא שלי נפטרה, צריך לבטל את כל הטיפולים שלה.", it: "Mia madre è mancata, devo annullare tutti i suoi appuntamenti." },
  optoutAdvice: { he: "מה אתם ממליצים לי, עיסוי או פיזיותרפיה?", it: "Cosa mi consigliate, massaggio o pulizia del viso?" },
  handoffOffer: { he: "עדיין מחכה לתשובה על התלונה. ויש לכם מבצעים החודש?", it: "Aspetto ancora una risposta al reclamo. E avete promozioni questo mese?" },
  balancePrice: { he: "כמה עולה עוד טיפול?", it: "Quanto costa un altro trattamento?" },
  cancelledRefund: { he: "ביטלתם לי את התור, מגיע לי החזר?", it: "Mi avete annullato l'appuntamento, mi spetta un rimborso?" },
};

describe("class A: with the switch on, the doctrine stays out of the request entirely (= off, byte for byte)", () => {
  const cases: [string, keyof typeof T, Parameters<typeof customerTurn>[3]][] = [
    ["a person is handling the conversation", "person", { setup: ({ conv }) => void db().prepare("UPDATE conversations SET mode = 'human' WHERE id = ?").run(conv) }],
    ["collections dispute: the customer disputes the charge (marked disputed)", "disputed", { setup: ({ ws, contact }) => balance(ws, contact, "disputed") }],
    ["collections dispute: 'I already paid', not verified, balance still open", "claim", { setup: ({ ws, contact }) => balance(ws, contact, "claim") }],
    ["unknown state: no conversation", "unknown", { noConversation: true }],
    ["unknown state: the conversation belongs to another business", "unknown", { otherBusiness: true }],
  ];
  for (const market of ["he", "it"] as const)
    for (const [label, key, o] of cases)
      it(`${market}: ${label}`, async () => {
        const off = await customerTurn(market, "off", T[key][market], o);
        const on = await customerTurn(market, "apply", T[key][market], o);
        expect(norm(on[0])).toBe(norm(off[0]));
        expect(principles(market, on[0])).toEqual([]);
        const row = db().prepare("SELECT situation, state, rule_ids, sent_ids, evidence FROM guidance_log WHERE via = 'turn' ORDER BY id DESC LIMIT 1").get() as { situation: string; state: string; rule_ids: string; sent_ids: string; evidence: string };
        expect(row.situation).toBe("");
        expect(JSON.parse(row.sent_ids)).toEqual([]);
        expect(row.evidence).toBe("not_sent");
      }, 30_000);

  for (const market of ["he", "it"] as const)
    it(`${market}: a payment dispute that the agent hands to a person: the hand-off result carries no doctrine note either`, async () => {
      const run = async (mode: "off" | "apply") => {
        n = 0;
        script = () => (++n === 1 ? { content: [{ type: "tool_use", id: `tu_${n}`, name: "handoff_to_human", input: { reason: "payment dispute", summary: "disputes the charge" } }], stop_reason: "tool_use" } : text());
        return customerTurn(market, mode, T.disputed[market], { setup: ({ ws, contact }) => balance(ws, contact, "disputed") });
      };
      const off = await run("off");
      const on = await run("apply");
      expect(on.length).toBe(2);
      expect(norm(on[1])).toBe(norm(off[1]));
      expect(JSON.stringify(on[1].messages)).not.toContain(pb().rules.find((r) => r.id === "care")!.text[market]);
    });
});

describe("class B: with the switch on, nothing that sells enters; only the neutral or service pair, never the menu", () => {
  const cases: [string, keyof typeof T, Parameters<typeof customerTurn>[3], string[]][] = [
    ["angry first message, anonymous site chat, priced catalog (no trusted complaint state yet)", "angry", { channel: "widget" }, ["answer", "voice"]],
    ["angry first message, verified contact not opted out, priced catalog", "angry", {}, ["answer", "voice"]],
    ["a legal question (no trusted flag exists: neutral)", "legal", {}, ["answer", "voice"]],
    ["a medical worry (no trusted flag exists: neutral)", "medical", { channel: "widget" }, ["answer", "voice"]],
    ["a bereavement (sensitive event, no trusted flag: neutral)", "bereavement", {}, ["answer", "voice"]],
    ["opted out of marketing, asks for a recommendation", "optoutAdvice", { setup: ({ ws, contact }) => void db().prepare("INSERT INTO marketing_optouts (workspace_id, contact, at) VALUES (?,?,?)").run(ws, contact, Date.now()) }, ["answer", "voice"]],
    ["complaint already handed off, asks for offers", "handoffOffer", { setup: ({ conv }) => void db().prepare("UPDATE conversations SET handoff_at = ? WHERE id = ?").run(Date.now(), conv) }, ["care", "status"]],
    ["open balance (not disputed), asks a price", "balancePrice", { setup: ({ ws, contact }) => balance(ws, contact) }, ["status", "answer"]],
    ["booking cancelled, asks for a refund", "cancelledRefund", { setup: ({ ws, contact }) => void db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, conversation_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(`bk_${++seq}`, ws, "demo", "Demo", contact, Date.now() + 2 * 864e5, Date.now() + 2 * 864e5 + 36e5, "cancelled", null, Date.now()) }, ["status", "terms"]],
  ];
  for (const market of ["he", "it"] as const)
    for (const [label, key, o, want] of cases)
      it(`${market}: ${label} -> [${want.join(", ")}]`, async () => {
        const [req] = await customerTurn(market, "apply", T[key][market], o);
        const sys = sysText(req);
        expect(principles(market, req).sort()).toEqual([...want].sort());
        for (const r of pb().rules) if (isSalesRule(r)) expect(sys, r.id).not.toContain(r.text[market]);
        expect(sys).not.toContain(STAGE_SETS["inbox.direct"].header[market]);
        for (const l of STAGE_SETS["inbox.direct"].lines) expect(sys).not.toContain(`- ${l.label[market]}:`);
      });
});

describe("the record: selected in code, sent to the model, evidence of application", () => {
  it("a sent rule is 'unknown' until a reviewer records a finding with a basis; nothing sent cannot be 'applied'", async () => {
    await customerTurn("he", "apply", T.angry.he);
    const sent = db().prepare("SELECT id, rule_ids, sent_ids, evidence, evidence_basis FROM guidance_log WHERE via = 'turn' ORDER BY id DESC LIMIT 1").get() as { id: number; rule_ids: string; sent_ids: string; evidence: string; evidence_basis: string };
    expect(JSON.parse(sent.rule_ids)).toEqual(["answer", "voice"]);
    expect(JSON.parse(sent.sent_ids)).toEqual(["answer", "voice"]);
    expect(sent.evidence).toBe("unknown");
    expect(() => C.recordEvidence(sent.id, "observed", "  ")).toThrow(/named basis/);
    C.recordEvidence(sent.id, "not_observed", "reviewer X, case ctl-angry-he: reply answers but does not use the business's own words");
    expect((db().prepare("SELECT evidence FROM guidance_log WHERE id = ?").get(sent.id) as { evidence: string }).evidence).toBe("not_observed");
    expect(() => C.recordEvidence(sent.id, "not_sent" as never, "x")).toThrow();

    process.env.PROFESSIONAL_GUIDANCE = "shadow";
    const { fd } = await frontDesk("he");
    const conv = `cv_${++seq}`;
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, channel, external_id, contact, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)").run(conv, "ctl_he", fd.id, "widget", "", "", Date.now(), Date.now());
    await (await import("../modules/agents")).runAgentTurn({ agent: fd, channel: "widget", history: [], userText: T.angry.he, conversationId: conv } as never);
    const sh = db().prepare("SELECT id, mode, rule_ids, sent_ids, evidence FROM guidance_log WHERE via = 'turn' ORDER BY id DESC LIMIT 1").get() as { id: number; mode: string; rule_ids: string; sent_ids: string; evidence: string };
    expect(sh.mode).toBe("shadow");
    expect(JSON.parse(sh.rule_ids)).toEqual(["answer", "voice"]);
    expect(JSON.parse(sh.sent_ids)).toEqual([]);
    expect(sh.evidence).toBe("not_sent");
    expect(() => C.recordEvidence(sh.id, "observed", "anything")).toThrow(/nothing was sent/);
  });
});
