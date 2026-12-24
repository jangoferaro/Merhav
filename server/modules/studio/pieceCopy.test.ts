/**
 * Owner decision (copy in the direct route): when the owner asks the creative lead (Alon / Luca) for a post, story or
 * reel directly, the words are written by the business's own copywriter (Adi in Hebrew, Noemi in Italian) in the SAME
 * one copy call that was anonymous before: her name, role, the owner's standing instructions and rules, the business's
 * voice and facts (contact details, service notes, what must not be promised), the creative lead's idea as he wrote it,
 * and on a revision the words of the version before. No new model call; her tool permissions are untouched; every
 * other route that writes social copy (create_social_content, the studio page, launch posts) is byte-identical.
 *
 * Fake model only: generateStructured is replaced by a recorder that checks its answer against the asked schema.
 * No key, no network, no money. Proves wiring, not writing quality.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "piece-copy-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
delete process.env.CREATIVE_FREEDOM;

type Call = { feature: string; system: string; prompt: string; schema: unknown };
const calls: Call[] = [];
let answer: Record<string, unknown> = {};
vi.mock("../../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: async (o: { feature: string; system: string; prompt: string; schema: z.ZodType }) => {
    calls.push({ feature: o.feature, system: o.system, prompt: o.prompt, schema: z.toJSONSchema(o.schema, { io: "input", unrepresentable: "any" }) });
    return o.schema.parse(answer);
  },
}));

const { ENV } = await import("../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { db, openDb, setDb } = await import("../../db");
setDb(openDb(":memory:"));
const { installTeam } = await import("../team");
const { listAgents } = await import("../agents");
const P = await import("./production");
const { productionTools } = await import("./productionTools");
const studio = await import("./index");
const { imageHtml } = await import("./templates");

type M = "he" | "it";
const HEB = /[\u0590-\u05FF]/;
const BIZ = {
  he: {
    name: "פסנתרים כהן",
    desc: "כיוון ותיקון פסנתרים בבית הלקוח",
    profile: {
      services: [{ name: "כיוון פסנתר", price: "₪420", duration: "שעה וחצי", notes: "כולל בדיקה כללית של המנגנון" }],
      phone: "052-6631874",
      hours: "א׳-ה׳ 9:00-18:00",
      address: "חיפה והקריות",
      bookingInfo: "בוואטסאפ 052-6631874",
      neverPromise: "לא מבטיחים תיקון באותו יום",
      tone: "warm",
      toneNotes: "פשוט, בגובה העיניים",
    },
    concept: "הפסנתר בסלון שחיכה שנים לכיוון",
    cta: "כתבו לי בוואטסאפ 052-6631874 ונתאם כיוון",
    words: { setup: "", headline: "הפסנתר מחכה לכם", sub: "כיוון פסנתר ₪420", cta: "כתבו בוואטסאפ", contact: "052-6631874", caption: "כיוון בבית, ₪420. וואטסאפ 052-6631874", hashtags: ["פסנתר"], scenes: [{ headline: "א", sub: "ב" }], music: "soft piano", imagePrompt: "a piano" },
  },
  it: {
    name: "Frantoio Bellini",
    desc: "olio nuovo di frantoio, vendita diretta",
    profile: {
      services: [{ name: "Olio nuovo 1 litro", price: "14 €", duration: "", notes: "spremitura a freddo entro 6 ore dalla raccolta" }],
      phone: "347 5521096",
      hours: "lun-sab 8:30-19:00",
      address: "Via del Frantoio 3, Lucca",
      bookingInfo: "ordini su WhatsApp al 347 5521096",
      neverPromise: "non promettiamo consegne in giornata",
      tone: "warm",
      toneNotes: "semplice, di paese",
    },
    concept: "l'olio nuovo che pizzica in gola",
    cta: "Ordina su WhatsApp al 347 5521096",
    words: { setup: "", headline: "È arrivato l'olio nuovo", sub: "Olio nuovo 1 litro a 14 €", cta: "Ordina su WhatsApp", contact: "347 5521096", caption: "Olio nuovo, 14 €. WhatsApp 347 5521096", hashtags: ["olionuovo"], scenes: [{ headline: "a", sub: "b" }], music: "soft guitar", imagePrompt: "olive oil" },
  },
} as const;

let n = 0;
function business(m: M) {
  const ws = `pc_${m}_${++n}`;
  const b = BIZ[m];
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',0,?)").run(ws, b.name, b.desc, m, JSON.stringify(b.profile));
  installTeam(ws);
  return ws;
}
const agentOf = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key)!;
const studioCalls = () => calls.filter((c) => c.feature === "studio" || c.feature === "studio:edit");

async function produceDirect(m: M, ws = business(m)) {
  answer = { ...BIZ[m].words };
  calls.length = 0;
  const tools = productionTools(ws, agentOf(ws, "creative").id, undefined, { agentKey: "creative" });
  const made = String(await tools.find((t) => t.name === "produce_piece")!.run({ request: m === "he" ? "פוסט לכיוון פסנתר" : "un post per l'olio nuovo", format: "post", concept: BIZ[m].concept, cta: BIZ[m].cta } as never));
  const id = /post (pr_[\w-]+)/.exec(made)![1];
  return { ws, id, tools, made, copy: studioCalls() };
}

afterEach(() => {
  delete process.env.CREATIVE_FREEDOM;
  P.setEngines(null);
  calls.length = 0;
});

describe("direct route: the copywriter writes the words, in the one copy call", () => {
  it.each(["he", "it"] as M[])("%s: one copy call, as the business's own copywriter (name, role, the owner's instructions)", async (m) => {
    const r = await produceDirect(m);
    expect(r.copy.length).toBe(1);
    const cw = agentOf(r.ws, "copywriter");
    const c = r.copy[0];
    expect(c.system).toContain(cw.name);
    expect(c.system).toContain(cw.instructions);
    expect(c.system).toContain(cw.description);
    // No anonymous voice: the old identity line is gone from this route.
    expect(c.system).not.toContain("You write social media content for a small business");
  });

  it.each(["he", "it"] as M[])("%s: the business's voice and facts reach the words: contact, hours, service notes, what must not be promised", async (m) => {
    const { copy } = await produceDirect(m);
    const text = `${copy[0].system}\n${copy[0].prompt}`;
    const p = BIZ[m].profile;
    for (const fact of [p.phone, p.hours, p.address, p.bookingInfo, p.services[0].notes, p.neverPromise, p.toneNotes]) expect(text, fact).toContain(fact);
  });

  it.each(["he", "it"] as M[])("%s: the creative lead's idea and his call to action reach the copy word for word", async (m) => {
    const { copy } = await produceDirect(m);
    expect(copy[0].prompt).toContain(BIZ[m].concept);
    expect(copy[0].prompt).toContain(BIZ[m].cta);
    expect(copy[0].system).toContain(`${agentOf(business(m), "creative").name.split(" · ")[0]} (the creative lead)`);
  });

  it.each(["he", "it"] as M[])("%s: the template has room for the contact; no fixed question-then-answer shape and no word caps in the schema", async (m) => {
    const { copy, ws, id } = await produceDirect(m);
    const schema = JSON.stringify(copy[0].schema);
    expect(schema).toContain('"contact"');
    expect(schema).not.toMatch(/at most \d+ words|2-3 words|or question|the headline is the answer|5-10 hashtags|3-4 scenes/);
    // The contact the copywriter chose is drawn on the image (its own element), and kept with the piece.
    const mid = (JSON.parse(P.getProduction(ws, id)!.media) as string[])[0];
    const meta = JSON.parse(studio.getMedia(ws, mid)!.meta) as { words?: { contact?: string } };
    expect(meta.words?.contact).toBe(BIZ[m].words.contact);
  });

  it("he gets Hebrew only, it gets Italian only: neither market's copywriter text reaches the other", async () => {
    const he = (await produceDirect("he")).copy[0];
    const it_ = (await produceDirect("it")).copy[0];
    const noemi = agentOf(business("it"), "copywriter");
    const adi = agentOf(business("he"), "copywriter");
    expect(`${it_.system}\n${it_.prompt}`).not.toMatch(HEB);
    expect(he.system).not.toContain(noemi.instructions);
    expect(he.system).not.toContain(noemi.name);
    expect(it_.system).not.toContain(adi.name);
    expect(he.system).toMatch(/Hebrew/);
    expect(it_.system).toMatch(/Italian/);
    expect(it_.system).not.toMatch(/Hebrew/);
    expect(he.system).not.toMatch(/Italian/);
  });

  it.each(["he", "it"] as M[])("%s: a revision sees the words of the version before and the owner's fix; still one copy call", async (m) => {
    const r = await produceDirect(m);
    calls.length = 0;
    answer = { ...BIZ[m].words, headline: m === "he" ? "הפסנתר עדיין מחכה" : "L'olio nuovo è qui" };
    const out = String(await r.tools.find((t) => t.name === "revise_piece")!.run({ id: r.id, notes: m === "he" ? "כותרת חמה יותר" : "un titolo più caldo" } as never));
    expect(out).toMatch(/New version/);
    const c = studioCalls();
    expect(c.length).toBe(1);
    expect(c[0].prompt).toContain(BIZ[m].words.headline);
    expect(c[0].prompt).toContain(BIZ[m].words.contact);
    expect(c[0].prompt).toContain(m === "he" ? "כותרת חמה יותר" : "un titolo più caldo");
    expect(c[0].prompt).toContain(BIZ[m].concept);
  });

  it.each(["he", "it"] as M[])("%s: a paused copywriter does not write as herself (a neutral copy voice, the same facts, one call)", async (m) => {
    const ws = business(m);
    const cw = agentOf(ws, "copywriter");
    db().prepare("UPDATE agents SET paused = 'owner' WHERE id = ?").run(cw.id);
    const { copy } = await produceDirect(m, ws);
    expect(copy.length).toBe(1);
    expect(copy[0].system).not.toContain(cw.instructions);
    expect(copy[0].system).not.toContain(cw.name);
    expect(`${copy[0].system}\n${copy[0].prompt}`).toContain(BIZ[m].profile.phone);
  });

  it.each(["he", "it"] as M[])("%s: the copywriter's own permissions are unchanged (her tools, as installed)", async (m) => {
    const ws = business(m);
    const before = JSON.stringify(agentOf(ws, "copywriter").tools);
    await produceDirect(m, ws);
    expect(JSON.stringify(agentOf(ws, "copywriter").tools)).toBe(before);
    expect(agentOf(ws, "copywriter").tools).toEqual(["knowledge"]);
  });
});

describe("every other route is unchanged", () => {
  // Captured from e4e2ffa (before this change): writeCopy's request (system, prompt, schema) for the other routes
  // (create_social_content, POST /studio/copy, launch posts) in both markets.
  const BEFORE: Record<M, string> = { he: "b15f4356ade7363e", it: "5b2c9a13422fa214" };
  const h = (c: Call, ws: string) => crypto.createHash("sha256").update(JSON.stringify({ ...c }).split(ws).join("WS")).digest("hex").slice(0, 16);

  it.each(["he", "it"] as M[])("%s: writeCopy (the anonymous call of the other routes) hashes as before", async (m) => {
    const ws = `pc_other_${m}`;
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',0,?)").run(ws, BIZ[m].name, BIZ[m].desc, m, JSON.stringify(BIZ[m].profile));
    answer = { ...BIZ[m].words };
    calls.length = 0;
    await studio.writeCopy(ws, m === "he" ? "מבצע חורף" : "promo inverno", "post");
    expect(calls.length).toBe(1);
    if (process.env.PIECE_COPY_BASELINE) console.log(`BASELINE ${m} ${h(calls[0], ws)}`);
    expect(h(calls[0], ws)).toBe(BEFORE[m]);
  });

  // The direct route's copy request, pinned after this change (the only copy request that changed). Before it (e4e2ffa)
  // the same capture hashed he 93dd55e2086b3dd3 / it adaf4543c0314052 (see release-prep/COPY-DIRECT.md).
  const DIRECT: Record<M, string> = { he: "7a558085e2f4539c", it: "0a851bb0f60545a1" };
  it.each(["he", "it"] as M[])("%s: the direct route's copy request is the pinned one", async (m) => {
    const ws = `pc_direct_${m}`;
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',0,?)").run(ws, BIZ[m].name, BIZ[m].desc, m, JSON.stringify(BIZ[m].profile));
    if (!listAgents(ws).length) installTeam(ws);
    const r = await produceDirect(m, ws);
    const hash = h(r.copy[0], ws);
    if (process.env.PIECE_COPY_BASELINE) console.log(`DIRECT ${m} ${hash}\n${r.copy[0].system}\n---\n${r.copy[0].prompt}`);
    expect(hash).toBe(DIRECT[m]);
  });

  it("the image without a contact is drawn exactly as before (no contact element)", () => {
    const look = { market: "he" as const, color: "#123456", accent: "#facc15", layout: "bold" as const };
    const copy = { setup: "", headline: "כותרת", sub: "שורה", cta: "קבעו", business: "עסק" };
    const html = imageHtml("post", copy, look, null);
    expect(imageHtml("post", { ...copy, contact: "" }, look, null)).toBe(html);
    expect(html).not.toContain("<bdi");
    const withContact = imageHtml("post", { ...copy, contact: "+972 52 663 1874" }, look, null);
    expect(withContact).not.toBe(html);
    // A phone number with spaces keeps its order in a right-to-left design.
    expect(withContact).toMatch(/<bdi dir="ltr">\+972 52 663 1874<\/bdi>/);
  });
});
