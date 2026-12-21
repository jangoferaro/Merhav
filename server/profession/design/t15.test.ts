/**
 * T15: the hand-off gaps T14 measured (docs/agents-audit/tamar/T14/handoff/PROOF.he.md), closed behind
 * TAMAR_GUIDANCE=apply, in both markets (Tamar he, Giada it). Off: nothing changes (checked per fix here, and by the
 * request captures in docs/agents-audit/tamar/T15/). Scripted, no model: wiring only, never design quality.
 *  1. open_piece: a piece from an earlier task, by id: its picture, its layer document (revise_layers works on it),
 *     its last critique and the owner's reason. Another business's piece is refused.
 *  2. the offer the owner wrote in the business details is a verified fact of the job (quoted, field named).
 *  3. the number in the owner's booking field is the contact detail (structured field only, one number only).
 *  4. the owner's learned preference reaches make and fix; the N6 cap (at most 2 cards) is unchanged.
 *  5. the owner's photo of this turn reaches the designer by code on a hand-off, not by a model copying its id.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../../llm", async (orig) => {
  const real = (await orig()) as object;
  return { ...real, generateStructured: vi.fn(async () => { throw new Error("no model in this test"); }) };
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t15-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../../db");
const { buildDelivery, deliveryText, bookingNumber, contactChannels } = await import("../../modules/design/delivery");
const { contactGuard } = await import("../../modules/design/blindCritic");
const { ProfileSchema } = await import("../../../shared/profile");
const { chatCard } = await import("./chat");
const { LOCALES } = await import("./locale");
const { learn } = await import("../../modules/design/learnings");
const { buildTools } = await import("../../modules/tools");
const { saveUpload } = await import("../../modules/studio");
const { withOwnerWords } = await import("../../modules/design/ownerWords");
const { ownerPhotosForDesigner } = await import("../../modules/agents");
const J = await import("../../modules/design/adJob");
const sharp = (await import("sharp")).default;

afterEach(() => {
  delete process.env.TAMAR_GUIDANCE;
});

const BIZ = {
  he: {
    ws: "t15_he", other: "t15_he_o", name: "סדנת בדיקה", svc: "סדנה זוגית", price: "380 ₪ לזוג",
    offer: "מבצע חורף: 10% הנחה לזוג שנרשם עד 31.1", contact: "WhatsApp 050-0000000", number: "050-0000000",
    pref: "PREF-he: הבעלים מעדיף ידיים אמיתיות על פני מוצר גמור", otherPref: "OTHER-PREF-he", text: "ניסוי",
  },
  it: {
    ws: "t15_it", other: "t15_it_o", name: "Officina Prova", svc: "Tagliando bici", price: "45 €",
    offer: "sconto del 10% sul tagliando fino al 31 gennaio", contact: "WhatsApp +39 000 000 0000", number: "+39 000 000 0000",
    pref: "PREF-it: il titolare preferisce mani vere agli oggetti finiti", otherPref: "OTHER-PREF-it", text: "Prova",
  },
} as const;
const brief = { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" };
const run = async (tools: { name: string; run: (i: never) => Promise<string> }[], name: string, input: unknown) => tools.find((t) => t.name === name)!.run(input as never);
const P = (x: Record<string, unknown> = {}) => ProfileSchema.parse(x);

beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'pro',0,?)");
  for (const [loc, b] of Object.entries(BIZ)) {
    // The description (free text) names another discount and a number: never a source for either.
    const about = loc === "he" ? "סדנה קטנה. 25% הנחה לחברים, טלפון 052-9999999" : "Piccola officina. sconto 25% agli amici, telefono 333 9999999";
    const profile = { services: [{ name: b.svc, price: b.price }], hours: "10-19", otherPolicies: b.offer, bookingInfo: b.contact };
    ins.run(b.ws, b.name, about, loc, JSON.stringify(profile));
    ins.run(b.other, `${b.name} 2`, about, loc, JSON.stringify(profile));
    learn({ workspaceId: b.ws, layer: "owner_pref", statement: b.pref, source: "owner_feedback", confidence: 0.6, retest: "next ad" });
    learn({ workspaceId: b.other, layer: "owner_pref", statement: b.otherPref, source: "owner_feedback", confidence: 0.9, retest: "next ad" });
  }
});

describe.each(Object.keys(BIZ) as ("he" | "it")[])("market %s", (loc) => {
  const b = BIZ[loc];

  it("2+3. off: the same verified facts as apply (the offer, the booking field's number): equal access for both arms", () => {
    const off = buildDelivery(b.ws, { request: "ad" });
    process.env.TAMAR_GUIDANCE = "apply";
    const on = buildDelivery(b.ws, { request: "ad" });
    expect(off.facts).toEqual(on.facts);
    expect(off.business).toEqual(on.business);
    expect(off.facts).toContain(`offer: ${b.offer} [business details: other policies]`);
    expect(deliveryText(off)).toContain(`WhatsApp ${b.number} (as the owner wrote it in the business details`);
  });

  it("2. apply: the offer is a verified fact, quoted from the business details with its field; free text is not a source", () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const d = buildDelivery(b.ws, { request: loc === "he" ? "מודעה עם 30% הנחה" : "annuncio con sconto 30%" });
    expect(d.facts).toContain(`offer: ${b.offer} [business details: other policies]`);
    expect(d.facts.join(" ")).not.toMatch(/25%|30%/); // the description and the owner's words are not sources
    expect(deliveryText(d)).toContain(b.offer);
  });

  it("3. apply: the one number in the owner's booking field is the WhatsApp detail; the description's number is not", () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const d = buildDelivery(b.ws, { request: "ad" });
    const wa = d.business.channels!.find((c) => c.channel === "whatsapp")!;
    expect(wa).toEqual({ channel: "whatsapp", exists: true, source: "details_field", verifiedDetail: b.number, canSend: false });
    expect(deliveryText(d)).toContain(`WhatsApp ${b.number} (as the owner wrote it in the business details`);
    expect(deliveryText(d)).not.toMatch(/9999999/);
    // The critic may then ask for the WhatsApp number (it exists), as for a connected one.
    const j = { verdict: "fix_first", intentGap: "", topFixes: ["Add the WhatsApp number at the bottom"], dimensions: [] } as never;
    expect(contactGuard(j, d.business.contact).removed).toEqual([]);
  });

  it("3. the booking field rules: two numbers give no detail, the phone field and a connected line win, no WhatsApp word = phone", () => {
    expect(bookingNumber(`${b.contact} / ${loc === "he" ? "03-1234567" : "02 1234567"}`)).toBeNull();
    expect(bookingNumber(loc === "he" ? "הזמנות בוואטסאפ בלבד" : "solo su WhatsApp")).toBeNull();
    const on = { bookingDetail: true };
    expect(contactChannels(P({ bookingInfo: b.contact }), "instagram_feed", { ...on, whatsappFrom: "whatsapp:+972500000001" }).find((c) => c.channel === "whatsapp")!.verifiedDetail).toBe("+972500000001");
    const phone = contactChannels(P({ phone: "050-1111111", bookingInfo: `call ${b.number}` }), "instagram_feed", on).filter((c) => c.channel === "phone");
    expect(phone.map((c) => c.verifiedDetail)).toEqual(["050-1111111"]);
    expect(contactChannels(P({ bookingInfo: `call ${b.number}` }), "instagram_feed", on)[0]).toMatchObject({ channel: "phone", verifiedDetail: b.number, source: "details_field" });
    // Off (no flag): exactly the old answer.
    expect(contactChannels(P({ bookingInfo: b.contact }), "instagram_feed").find((c) => c.channel === "whatsapp")!.verifiedDetail).toBeNull();
  });

  it("4. the owner's preference reaches make and fix (apply), this business's only; off adds nothing; cards stay ≤ 2", async () => {
    const j0 = J.startJob(b.ws, { request: "ad", mediaId: "", brief });
    expect(await chatCard(b.ws, j0, "make")).toBe("");
    expect(await chatCard(b.ws, j0, "fix")).toBe("");
    J.finishJob(b.ws, j0.id);
    process.env.TAMAR_GUIDANCE = "apply";
    const j = J.startJob(b.ws, { request: "ad", mediaId: "", brief });
    for (const stage of ["make", "fix"] as const) {
      const card = await chatCard(b.ws, j, stage);
      expect(card).toContain(b.pref);
      expect(card).not.toContain(b.otherPref);
      const head = LOCALES[loc].heads.cards;
      const cards = card.includes(head) ? card.slice(card.indexOf(head)).split("\n\n")[0].split("\n").filter((l) => l.startsWith("- ")) : [];
      expect(cards.length).toBeLessThanOrEqual(2);
      expect(cards.join("\n")).not.toContain(b.pref); // data, not a card
    }
    J.finishJob(b.ws, j.id);
  });

  it("1. open_piece: off it does not exist; apply opens this business's piece so revise_layers works, refuses another's", async () => {
    const doc = { background: "#1d3b2a", layers: [{ id: "w", kind: "text", lang: loc, text: b.text, family: "Heebo", size: 150, x: 300, y: 80, w: 600, h: 200, fill: "#f3d9a4" }] };
    // An earlier task: the piece is composed (switch off; the layer document is kept with the piece either way).
    const earlier = buildTools(b.ws, ["knowledge", "studio", "design"], "designer") as never;
    expect((earlier as { name: string }[]).some((t) => t.name === "open_piece")).toBe(false);
    const made = await run(earlier, "compose_layers", { format: "portrait", subject: "workshop ad", request: "an ad for the workshop", rationale: "one word, earlier task", doc });
    expect(made, made).toMatch(/Rendered portrait/);
    const pid = /piece (p_[A-Za-z0-9_-]+|[A-Za-z0-9_-]{8,})/.exec(made)![1];
    const media = /picture ([A-Za-z0-9_-]+)/.exec(made)![1];
    db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(
      `dc15_${loc}`, b.ws, "workshop ad", 1, media, "[]", null, JSON.stringify({ verdict: "fix_first", intentGap: "GAP-15", topFixes: ["FIX-15: the price larger"], dimensions: [], commercial: null }), Date.now(),
    );
    J.recordDecision(b.ws, { productionId: pid, decision: "fix", reason: "OWNER-REASON-15", kind: "quality" });

    // A later task (the owner's fix handed on by the CEO): a fresh tool set.
    process.env.TAMAR_GUIDANCE = "apply";
    const later = buildTools(b.ws, ["knowledge", "studio", "design"], "designer") as never;
    expect(await run(later, "revise_layers", { subject: "workshop ad", rationale: "the price larger", changes: [{ set: { id: "w", size: 170 } }] })).toMatch(/Nothing to revise/);
    const opened = await run(later, "open_piece", { piece_id: pid });
    expect(opened).toContain(`⟦see:media:${media}⟧`); // the picture, resolved and reserved by the agent loop
    expect(opened).toContain('loaded as subject "workshop ad"');
    expect(opened, opened).toContain("FIX-15");
    expect(opened).toContain("OWNER-REASON-15");
    // V2 run 3: a revision of an opened earlier piece opens an adaptation job (so finish_ad_job can deliver it); its
    // critique is then asked for: here the money for it is refused (no model in this test), and the render is kept.
    const { generateStructured } = await import("../../llm");
    const { UserError } = await import("../../errors");
    vi.mocked(generateStructured).mockImplementationOnce(async () => { throw new UserError("err.budgetLimit", undefined, 402); });
    const revised = await run(later, "revise_layers", { subject: "workshop ad", rationale: "the owner's fix: the word larger", changes: [{ set: { id: "w", size: 170 } }] });
    expect(revised, revised).toMatch(/Rendered portrait/);
    const job = J.openJob(b.ws)!;
    expect(job.kind).toBe("adapt");
    expect(job.request).toMatch(/^Follow-up of job /);
    J.finishJob(b.ws, job.id);

    // Another business cannot open it, and this business cannot open the other's.
    const otherTools = buildTools(b.other, ["knowledge", "studio", "design"], "designer") as never;
    expect(await run(otherTools, "open_piece", { piece_id: pid })).toMatch(/^Not found: no piece/);
    expect(await run(later, "open_piece", { piece_id: "p_does_not_exist" })).toMatch(/^Not found/);
  }, 120_000);

  it("5. apply: the owner's photo of this turn is attached to the designer's task by code; off, others and foreign ids are not", async () => {
    const jpg = (await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 58, g: 123, b: 213 } } }).jpeg().toBuffer()).toString("base64");
    const mine = saveUpload(b.ws, "owner photo", jpg, { from: "owner" }).id;
    const foreign = saveUpload(b.other, "owner photo", jpg, { from: "owner" }).id;
    const designer = { catalog_key: "designer" } as never;
    const cmo = { catalog_key: "cmo" } as never;
    const task = loc === "he" ? "תכיני מודעה" : "Prepara un annuncio";
    // Switch separation (release candidate): a product fix (the owner's photo was lost on the way), on with the switch off too.
    expect(await withOwnerWords("x", () => ownerPhotosForDesigner(b.ws, designer, task), [mine, foreign])).toBe(`${task}\n[The owner's photo from this request, attached by the system: media:${mine}]`);
    process.env.TAMAR_GUIDANCE = "apply";
    expect(await withOwnerWords("x", () => ownerPhotosForDesigner(b.ws, designer, task), [mine, foreign])).toBe(`${task}\n[The owner's photo from this request, attached by the system: media:${mine}]`);
    expect(await withOwnerWords("x", () => ownerPhotosForDesigner(b.ws, cmo, task), [mine])).toBe(task);
    expect(await withOwnerWords("x", () => ownerPhotosForDesigner(b.ws, designer, `${task} media:${mine}`), [mine])).toBe(`${task} media:${mine}`);
    expect(await ownerPhotosForDesigner(b.ws, designer, task)).toBe(task); // outside an owner's turn
  });
});
