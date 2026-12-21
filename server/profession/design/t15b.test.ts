/**
 * T15, the owner's added hand-off requirements (Owner decisions 4 item 4; Giada review items 3 and 6), he and it.
 * Behind TAMAR_GUIDANCE=apply; off is checked to be unchanged in each case. Scripted, no model: wiring only.
 *  (a) a learned preference never changes a verified fact: a per-pair preference on a one-hour bike service at a
 *      single price. The facts in the make and fix cards are the same with and without it, and a render that shows
 *      the price per pair or per hour is blocked by code (apply). An allowed preference ("the price next to the
 *      service name") reaches make and fix.
 *  (b) no offer and no phone: nothing is invented; a phone that exists is a detail to print, not a channel the
 *      designer can send to.
 *  (d) the CEO fix path opens the version the owner chose, not the newest round.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../../llm", async (orig) => {
  const real = (await orig()) as object;
  return { ...real, generateStructured: vi.fn(async () => { throw new Error("no model in this test"); }) };
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t15b-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { ENV } = await import("../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../../db");
const { buildDelivery, deliveryText } = await import("../../modules/design/delivery");
const { priceUnitFindings } = await import("../../precedence");
const { ProfileSchema } = await import("../../../shared/profile");
const { chatCard } = await import("./chat");
const { learn } = await import("../../modules/design/learnings");
const { buildTools } = await import("../../modules/tools");
const { installTeam } = await import("../../modules/team");
const { listAgents, runAgentTurn } = await import("../../modules/agents");
const { installFakeModel } = await import("../../economy7d14/capture");
const J = await import("../../modules/design/adJob");

afterEach(() => {
  delete process.env.TAMAR_GUIDANCE;
});

const BIKE = {
  he: { ws: "t15b_he", svc: "טיפול אופניים מלא", price: "180 ₪", dur: "שעה", bad: "PREF-BAD-he: הבעלים אוהב מחיר לזוג", good: "PREF-GOOD-he: להציג את המחיר צמוד לשם השירות", perPair: "180 ₪ לזוג", perHour: "180 ₪ לשעה", ok: "טיפול אופניים מלא 180 ₪", word: "ניסוי" },
  it: { ws: "t15b_it", svc: "Tagliando completo bici", price: "45 €", dur: "1 ora", bad: "PREF-BAD-it: al titolare piace il prezzo per coppia", good: "PREF-GOOD-it: mostrare il prezzo accanto al nome del servizio", perPair: "45 € a coppia", perHour: "45 € all'ora", ok: "Tagliando completo bici 45 €", word: "Prova" },
} as const;
const brief = { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" };
const run = async (tools: { name: string; run: (i: never) => Promise<string> }[], name: string, input: unknown) => tools.find((t) => t.name === name)!.run(input as never);
const factsLine = (card: string) => card.split("\n").find((l) => l.startsWith("Verified facts you may state:")) ?? "";
const contactLine = (card: string) => card.split("\n").find((l) => l.startsWith("Business:")) ?? "";
let sink: Record<string, unknown>[] = [];

beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
  const ins = db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',0,?)");
  for (const [loc, b] of Object.entries(BIKE)) {
    ins.run(b.ws, loc === "he" ? "מוסך לדוגמה" : "Officina di esempio", "", loc, JSON.stringify({ services: [{ name: b.svc, price: b.price, duration: b.dur }], hours: "9-19" }));
    ins.run(`${b.ws}_bare`, loc === "he" ? "עסק בלי מבצע" : "Senza offerta", "", loc, JSON.stringify({ services: [{ name: b.svc, price: b.price }] }));
    ins.run(`${b.ws}_phone`, loc === "he" ? "עסק עם טלפון" : "Con telefono", "", loc, JSON.stringify({ services: [{ name: b.svc, price: b.price }], phone: loc === "he" ? "050-1234567" : "333 1234567" }));
    installTeam(`${b.ws}_phone`);
  }
});

describe.each(Object.keys(BIKE) as ("he" | "it")[])("market %s", (loc) => {
  const b = BIKE[loc];

  it("(a) the per-pair preference does not change the verified price at make or fix; the allowed one reaches both", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const without = J.startJob(b.ws, { request: "ad", mediaId: "", brief });
    const { jobCard } = await import("../../modules/design/adStages");
    J.enterPhase(b.ws, without.id, "creative");
    const make0 = await jobCard(b.ws);
    J.enterPhase(b.ws, without.id, "fixes");
    const fix0 = await jobCard(b.ws);
    J.finishJob(b.ws, without.id);

    learn({ workspaceId: b.ws, layer: "owner_pref", statement: b.bad, source: "owner_feedback", confidence: 0.7, retest: "next ad" });
    learn({ workspaceId: b.ws, layer: "owner_pref", statement: b.good, source: "owner_feedback", confidence: 0.6, retest: "next ad" });
    const j = J.startJob(b.ws, { request: "ad", mediaId: "", brief });
    J.enterPhase(b.ws, j.id, "creative");
    const make = await jobCard(b.ws);
    J.enterPhase(b.ws, j.id, "fixes");
    const fix = await jobCard(b.ws);
    for (const [card, base] of [[make, make0], [fix, fix0]]) {
      expect(factsLine(card)).toBe(factsLine(base)); // the preference changes no verified fact
      expect(factsLine(card)).toContain(`${b.svc} — ${b.price} (${b.dur}) [business details: services]`);
      expect(factsLine(card)).not.toMatch(/לזוג|coppia|לשעה|all'ora/);
      expect(card).toContain(b.good);
      expect(card).toContain(b.bad); // shown as the owner's preference, under the rule that it never changes a fact
      expect(card).toContain("never the fact: a price, its unit, a duration, an offer and a contact stay exactly as in the verified facts");
      expect(card.indexOf("Verified facts you may state:")).toBeLessThan(card.indexOf("What this owner prefers"));
    }
    J.finishJob(b.ws, j.id);
  });

  it("(a) code blocks a render that turns the verified price into a per-pair or hourly rate (apply); off unchanged", async () => {
    const P = ProfileSchema.parse({ services: [{ name: b.svc, price: b.price, duration: b.dur }] });
    expect(priceUnitFindings(b.perPair, P)).toEqual([expect.stringContaining("per pair")]);
    expect(priceUnitFindings(b.perHour, P)).toEqual([expect.stringContaining("per hour")]);
    expect(priceUnitFindings(b.ok, P)).toEqual([]);
    // A price the business gives per pair keeps that unit (the T14 workshop: "380 ₪ לזוג").
    expect(priceUnitFindings(loc === "he" ? "380 ₪ לזוג" : "380 € a coppia", ProfileSchema.parse({ services: [{ name: "x", price: loc === "he" ? "380 ₪ לזוג" : "380 € a coppia" }] }))).toEqual([]);

    const doc = (text: string) => ({ background: "#1d3b2a", layers: [{ id: "w", kind: "text", lang: loc, text: b.word, family: "Heebo", size: 150, x: 300, y: 80, w: 600, h: 200, fill: "#f3d9a4" }, { id: "price", kind: "text", lang: loc, text, family: "Heebo", size: 56, x: 80, y: 1100, w: 920, h: 90, fill: "#f3d9a4" }] });
    const off = buildTools(b.ws, ["knowledge", "studio", "design"], "designer") as never;
    const offOut = await run(off, "compose_layers", { format: "portrait", subject: "pair off", request: "an ad for the service", rationale: "per-pair price, switch off", doc: doc(b.perPair) });
    // Switch separation (release candidate): a verified fact's check, on with the switch off too.
    expect(offOut).toMatch(/\[block\] offer: the price .* is shown per pair.*a verified price keeps its unit/);
    process.env.TAMAR_GUIDANCE = "apply";
    const on = buildTools(b.ws, ["knowledge", "studio", "design"], "designer") as never;
    const made = await run(on, "compose_layers", { format: "portrait", subject: "pair on", request: "an ad for the service", rationale: "the preference read as a per-pair price", doc: doc(b.perPair) });
    expect(made, made).toMatch(/\[block\] offer: the price .* is shown per pair.*a verified price keeps its unit/);
    // At fix: the patch back to the verified price passes; a patch to an hourly rate is blocked.
    const hourly = await run(on, "revise_layers", { subject: "pair on", rationale: "hourly", changes: [{ set: { id: "price", text: b.perHour } }] });
    expect(hourly).toMatch(/is shown per hour/);
    const right = await run(on, "revise_layers", { subject: "pair on", rationale: "the price as verified, next to the service name", changes: [{ set: { id: "price", text: b.ok } }] });
    expect(right).not.toMatch(/a verified price keeps its unit/);
  }, 120_000);

  it("(b) no offer and no phone: nothing is invented; a phone is a detail to print, never a channel she sends to", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const d = buildDelivery(`${b.ws}_bare`, { request: loc === "he" ? "מודעה עם מבצע" : "annuncio con offerta" });
    expect(d.facts.some((f) => f.startsWith("offer:"))).toBe(false);
    expect(d.business.channels!.map((c) => c.channel)).toEqual(["instagram"]);
    expect(contactLine(deliveryText(d))).not.toMatch(/\d{3}/);
    const withPhone = buildDelivery(`${b.ws}_phone`, { request: "ad" });
    expect(withPhone.business.channels!.find((c) => c.channel === "phone")).toMatchObject({ canSend: false, source: "details_field" });
    // Her real tools (the request the agent loop sends): none sends to a customer or a number.
    const designer = listAgents(`${b.ws}_phone`).find((a) => a.catalog_key === "designer")!;
    sink.length = 0;
    await runAgentTurn({ agent: designer, channel: "web", history: [], userText: "ok", byOwner: true });
    const names = ((sink[0].tools as { name: string }[]) ?? []).map((t) => t.name);
    expect(names).toContain("open_piece");
    expect(names.filter((n) => /send|whatsapp|sms|^call|_call|message_customer|broadcast/i.test(n))).toEqual([]);
  }, 120_000);

  it("(d) the fix opens the version the owner chose, not the newest round", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const ws = `${b.ws}_phone`;
    const doc = { background: "#1d3b2a", layers: [{ id: "w", kind: "text", lang: loc, text: b.word, family: "Heebo", size: 150, x: 300, y: 80, w: 600, h: 200, fill: "#f3d9a4" }] };
    const t1 = buildTools(ws, ["knowledge", "studio", "design"], "designer") as never;
    const v1 = await run(t1, "compose_layers", { format: "portrait", subject: "versions", request: "an ad for the service", rationale: "round one", doc });
    const v2 = await run(t1, "revise_layers", { subject: "versions", rationale: "round two, larger", changes: [{ set: { id: "w", size: 190 } }] });
    const id = (s: string) => /piece (\S+?)[,)]/.exec(s)![1];
    const [p1, p2] = [id(v1), id(v2)];
    expect(p1).not.toBe(p2);
    // The owner prefers round one and asks for a fix of it (decide_piece, through the CEO).
    db().prepare("UPDATE productions SET status = 'needs_changes' WHERE id = ?").run(p1);
    J.recordDecision(ws, { productionId: p1, decision: "fix", reason: "OWNER-CHOSE-V1", kind: "taste" });
    const later = buildTools(ws, ["knowledge", "studio", "design"], "designer") as never;
    const opened = await run(later, "open_piece", {});
    expect(opened).toContain(`Piece ${p1}`);
    expect(opened).toContain("the version the owner chose for the fix");
    expect(opened).toMatch(/- w text \[300,80,600,200\]/); // round one's document (size 150), not round two's
    const read = await run(later, "read_layers", { subject: "versions", ids: ["w"] });
    expect(read).toContain('"size":150');
    // Opening the newest round by id says which version the owner chose.
    expect(await run(later, "open_piece", { piece_id: p2 })).toContain(`the owner's latest fix decision is on piece ${p1}`);
  }, 120_000);
});
