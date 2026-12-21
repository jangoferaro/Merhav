/**
 * Studio close-out: the short path of an adaptation (adapt.ts). An existing piece made for another format, or changed
 * in its own, keeps what it was made from (concept, photo and its reading, method, the piece's layer document) and
 * starts in production; the concept tools do not run there; every render still gets its own check and critique.
 *
 * General, not the spot's cases: two businesses that are not in any test set (a bakery in Hebrew, a florist in
 * Italian), every supported format as the adaptation's target, the fallbacks (another photo, nothing delivered, a new
 * ad, the switch off). The source piece is a real render (local Chromium); no key, no network, no money.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "adapt-"));
process.env.DATA_DIR = tmp;
process.env.DESIGN_AUTO_CRITIQUE = "0";
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { db, openDb, setDb } = await import("../db");
setDb(openDb(":memory:"));
const J = await import("../modules/design/adJob");
const A = await import("../modules/design/adapt");
const S = await import("../modules/design/adStages");
const D = await import("../modules/design/directions");
const { adTools } = await import("../modules/design/adTools");
const { visualTools } = await import("../modules/design/visualTools");
const { saveUpload } = await import("../modules/studio");

type Tool = { name: string; run: (i: unknown) => Promise<unknown> };
const BIZ = {
  he: { name: "מאפיית הרחוב הקטן", profile: { services: [{ name: "חלה מתוקה לשבת", price: "₪28" }], address: "רחוב העצמאות 3, חדרה", phone: "052-3318890" }, price: "₪28 לחלה", newPrice: "₪25 לחלה", head: "חלה של שישי בבוקר", lang: "he", family: "Heebo" },
  it: { name: "Fiori di Lucia", profile: { services: [{ name: "Mazzo di peonie", price: "35 €" }], address: "Via Roma 9, Lucca", phone: "0583 441 220" }, price: "35 € il mazzo", newPrice: "32 € il mazzo", head: "Peonie di maggio", lang: "it", family: "Inter" },
} as const;
const brief = { sells: "the product of the day", audience: "neighbours", goal: "orders by phone", stopper: "the product itself, close", desire: "a small treat", unique: "made here this morning" };
const direction = (n: string): import("../modules/design/directions").DesignDirection => ({
  name: n,
  idea: "the product photographed this morning, close and warm",
  composition: "photo full bleed, headline top left, price and phone at the bottom",
  typography: "a warm sans headline, the price in the same family, bold",
  color: "the photo's own warm colours with a dark shade for the text",
  materiality: "the real photo with soft gradient shades",
  imagery: "the owner's photo, as photographed",
  emotion: "appetite and warmth",
  pros: "honest and quick to read",
  cons: "a familiar structure",
  cost: "free",
});

let n = 0;
/** A business with one delivered portrait (a real render of a layer document on the owner's photo). */
async function business(loc: "he" | "it") {
  const b = BIZ[loc];
  const ws = `adapt_${loc}_${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, b.name, "", loc, Date.now(), JSON.stringify(b.profile));
  const photo = await sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 196, g: 150, b: 98 } } }).composite([{ input: Buffer.from(`<svg width="900" height="1200"><circle cx="450" cy="640" r="260" fill="#7a4a22"/></svg>`) }]).jpeg().toBuffer();
  const media = saveUpload(ws, "owner photo", photo.toString("base64"), { from: "owner" }).id;
  const vt = visualTools(ws, "designer", { take: () => null }) as unknown as Tool[];
  const at = (name: string) => vt.find((t) => t.name === name)!;
  const asset = /^Asset (\w+)/.exec(String(await at("use_photo").run({ media_id: media })))![1];
  const job = J.startJob(ws, { request: "a post for the product of the day", mediaId: media, brief, platform: "instagram_feed" });
  const { id: dd } = D.saveDirections(ws, job.request, [direction("Warm close-up"), direction("Other one")], { seed: 1 });
  const chosen = D.getDirections(ws, dd)!.directions.findIndex((d) => d.name === "Warm close-up");
  D.chooseDirection(ws, dd, chosen, "the photo carries it", "Warm close-up");
  J.linkDirections(ws, job.id, dd);
  J.setPhoto(ws, job.id, { assetId: asset, composition: "the product centred", light: "soft daylight", colorTexture: "warm crust", productQuality: "good", distractions: "none", commercialPotential: "high", improvements: "a little contrast", brandFit: "fits", measured: {} });
  expect(J.chooseMethod(ws, job.id, { methods: ["original_photo", "creative_typography"], reason: "the owner's photo as it is, with type over a shade" }).ok).toBe(true);
  const T = (id: string, box: number[], text: string, size: number) => ({ id, kind: "text", box, text, size, lang: b.lang, family: b.family, fill: "#FFF6EA", weight: 700 });
  const subject = `${b.name} post`;
  const out = String(
    await at("compose_layers").run({
      format: "portrait",
      subject,
      request: job.request,
      rationale: "the owner's photo full bleed, headline and price over soft shades",
      doc: { background: "#2a1a10", layers: [{ id: "photo", kind: "image", box: [0, 0, 1080, 1350], assetId: asset, fit: "cover", protected: true }, { id: "shade", kind: "gradient", box: [0, 900, 1080, 450], gradient: { type: "linear", angle: 180, stops: [{ color: "rgba(0,0,0,0)", at: 0 }, { color: "rgba(20,10,5,0.85)", at: 1 }] } }, T("headline", [64, 70, 952, 120], b.head, 72), T("price", [64, 1100, 952, 70], b.price, 54), T("phone", [64, 1200, 952, 60], b.profile.phone, 40)], intent: { covers: [{ layer: "shade", why: "a soft shade so the price reads" }] } },
    }),
  );
  const piece = /\(piece (pr_[0-9a-f-]{36})/.exec(out)?.[1];
  expect(piece, out.slice(0, 400)).toBeTruthy();
  J.addPiece(ws, job.id, piece!);
  J.finishJob(ws, job.id, { pieceId: piece!, ready: true, why: "test fixture" });
  return { ws, media, asset, dd, piece: piece!, subject, job: J.getJob(ws, job.id)!, at, ad: (name: string) => (adTools(ws) as unknown as Tool[]).find((t) => t.name === name)! };
}
const startAdapt = (b: Awaited<ReturnType<typeof business>>, request: string, platform: string, mediaId?: string) =>
  b.ad("start_ad_job").run({ kind: "adapt", request, platform, ...(mediaId !== undefined ? { media_id: mediaId } : {}), ...brief });

const CONCEPT_TOOLS = ["ask_concept_team", "propose_directions", "choose_direction", "reject_concepts", "assess_photo", "choose_method", "start_ad_job"];

describe("an adaptation keeps what its piece was made from and starts in production (both markets, every format)", () => {
  for (const loc of ["he", "it"] as const)
    for (const [platform, format] of [["instagram_story", "story"], ["instagram_square", "post"], ["instagram_reel_cover", "reel_frame"], ["whatsapp_status", "story"], ["instagram_feed", "portrait"]] as const)
      it(`${loc}: ${platform} (${format}) from a delivered portrait`, async () => {
        const b = await business(loc);
        const out = String(await startAdapt(b, `the same piece for ${platform}, price ${BIZ[loc].newPrice}`, platform));
        const j = J.openJob(b.ws)!;
        // kept, with no model call: the same concept record and choice, the photo and its reading, the method
        expect([j.kind, j.directionsId, j.mediaId, j.photo?.assetId, j.method?.methods]).toEqual(["adapt", b.dd, b.media, b.asset, ["original_photo", "creative_typography"]]);
        expect(A.inheritedFrom(j)).toEqual({ pieceId: b.piece, jobId: b.job.id });
        expect(j.delivery!.format).toBe(format);
        // the job is in production: the concept tools do not run there
        expect(S.stageOf(b.ws)).toBe("make");
        for (const t of CONCEPT_TOOLS) expect(S.STAGE_TOOLS.make).not.toContain(t);
        for (const t of ["compose_layers", "revise_layers", "read_layers", "finish_ad_job"]) expect(S.STAGE_TOOLS.make).toContain(t);
        // what start_ad_job answers, and the job card the conversation starts again from: the piece, its layers, the
        // pictures (the owner's photo and the piece as delivered), and what to make now
        const card = await S.jobCard(b.ws);
        for (const text of [out, card]) {
          expect(text).toContain(`ADAPTATION of piece ${b.piece}`);
          expect(text).toContain(`Its layer document, subject "${b.subject}"`);
          expect(text).toMatch(/- price text \[64,1100,952,70\] "/);
          expect(text).toContain(`⟦see:asset:${b.asset}⟧`);
          expect(text).toMatch(/⟦see:media:[0-9a-f-]{36}⟧/);
          expect(text).toContain("its own technical check and its own critique");
          expect(text).not.toMatch(/propose_directions|assess_photo|ask_concept_team|choose_method/);
        }
        if (format === "portrait") expect(card).toContain(`revise_layers on subject "${b.subject}" with only what changes`);
        else expect(card).toContain(`A new format is a new composition, not a resize: compose_layers in ${format}, re-composing freely for it`);
        expect(card).toContain("Chosen concept");
        expect(card).not.toContain("Now: produce the chosen concept");
      }, 60000);

  it("fixing the adaptation's own render: the card names the piece adapted, without its layers or pictures again", async () => {
    const b = await business("it");
    await startAdapt(b, `the same piece for a story, price ${BIZ.it.newPrice}`, "instagram_story");
    const j = J.openJob(b.ws)!;
    J.enterPhase(b.ws, j.id, "critique");
    expect(S.stageOf(b.ws)).toBe("fix");
    const card = await S.jobCard(b.ws);
    expect(card).toContain(`ADAPTATION of piece ${b.piece}`);
    expect(card).toContain("its own technical check and its own critique");
    expect(card).not.toContain("Its layer document");
    expect(card).not.toContain(`⟦see:asset:${b.asset}⟧`);
    expect(card).not.toContain("A new format is a new composition");
    expect(card).toContain("Now:");
  }, 60000);
});

describe("the source piece's layer document, in the adaptation (revise in its own format; another format is refused before a round)", () => {
  it("same format: revise_layers on the delivered piece's subject renders a new round with only the change; read_layers lists it", async () => {
    const b = await business("it");
    await startAdapt(b, `correggi il prezzo: ${BIZ.it.newPrice}`, "instagram_feed");
    const vt = visualTools(b.ws, "designer", { take: () => null }) as unknown as Tool[];
    const read = String(await vt.find((t) => t.name === "read_layers")!.run({ subject: b.subject }));
    expect(read).toContain("- price text");
    const out = String(await vt.find((t) => t.name === "revise_layers")!.run({ subject: b.subject, rationale: "the owner corrected the price", changes: [{ set: { id: "price", text: BIZ.it.newPrice } }] }));
    expect(out).toMatch(/^Rendered portrait in \d+ ms \(piece pr_/);
    expect(out).not.toContain("Nothing to revise");
    // the new round is a picture of its own: no comparison with the delivered piece is recorded as a fix
    const { lastFixFor } = await import("../modules/visual/verifyFix");
    const pic = /picture ([0-9a-f-]{36})/.exec(out)![1];
    expect(lastFixFor(b.ws, pic)).toBeNull();
  }, 60000);
  it("another format: revise_layers of the portrait is refused before any round is used (the format of the delivery holds)", async () => {
    const b = await business("he");
    await startAdapt(b, "אותו פוסט לסטורי", "instagram_story");
    const vt = visualTools(b.ws, "designer", { take: () => null }) as unknown as Tool[];
    const out = String(await vt.find((t) => t.name === "revise_layers")!.run({ subject: b.subject, rationale: "a story", changes: [{ set: { id: "price", text: BIZ.he.newPrice } }] }));
    expect(out).toMatch(/^Not rendered \(no round used\): this job is delivered as story/);
  }, 60000);
  it("outside an adaptation the delivered piece is not opened by revise_layers (unchanged)", async () => {
    const b = await business("he");
    const vt = visualTools(b.ws, "designer", { take: () => null }) as unknown as Tool[];
    expect(String(await vt.find((t) => t.name === "revise_layers")!.run({ subject: b.subject, rationale: "x fix", changes: [{ set: { id: "price", text: "₪1" } }] }))).toMatch(/^Nothing to revise/);
  }, 60000);
});

describe("nothing is kept when nothing safe can be kept: the adaptation runs as before", () => {
  it("another photo of the owner: read afresh (planning, the old next steps)", async () => {
    const b = await business("he");
    const other = saveUpload(b.ws, "another photo", (await sharp({ create: { width: 800, height: 800, channels: 3, background: "#335577" } }).jpeg().toBuffer()).toString("base64"), { from: "owner" }).id;
    const out = String(await startAdapt(b, "אותו פוסט עם תמונה אחרת", "instagram_feed", other));
    const j = J.openJob(b.ws)!;
    expect([j.directionsId, j.photo, j.method, S.stageOf(b.ws)]).toEqual(["", null, null, "open"]);
    expect(out).toContain(`Next: use_photo on ${other}`);
  }, 60000);
  it("no delivered piece yet, a new ad, or the switch off: unchanged", async () => {
    const ws = "adapt_empty";
    db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, "Empty", "", "it", Date.now(), "{}");
    const t = (adTools(ws) as unknown as Tool[]).find((x) => x.name === "start_ad_job")!;
    expect(String(await t.run({ kind: "adapt", request: "una storia", platform: "instagram_story", ...brief }))).not.toContain("ADAPTATION");
    expect(S.stageOf(ws)).toBe("open");
    const b = await business("it");
    await b.ad("start_ad_job").run({ kind: "new", request: "una nuova campagna", platform: "instagram_story", ...brief });
    expect([J.openJob(b.ws)!.directionsId, S.stageOf(b.ws)]).toEqual(["", "open"]);
    db().prepare("UPDATE ad_jobs SET status = 'rejected' WHERE workspace_id = ? AND status = 'open'").run(b.ws);
    process.env.DESIGN_ADAPT_INHERIT = "0";
    try {
      const out = String(await startAdapt(b, "la storia", "instagram_story"));
      expect(out).not.toContain("ADAPTATION");
      expect(J.openJob(b.ws)!.directionsId).toBe("");
    } finally {
      delete process.env.DESIGN_ADAPT_INHERIT;
    }
  }, 60000);
  it("a piece named by its id in the request is the one adapted (not the newest)", async () => {
    const b = await business("it");
    // a newer delivered job of another campaign
    const newer = J.startJob(b.ws, { request: "altro", mediaId: b.media, brief, platform: "instagram_feed" });
    const { id: dd2 } = D.saveDirections(b.ws, "altro", [direction("Another idea")], { seed: 2 });
    D.chooseDirection(b.ws, dd2, 0, "why not");
    J.linkDirections(b.ws, newer.id, dd2);
    db().prepare("UPDATE ad_jobs SET status = 'ready', selected = 'pr_00000000-0000-0000-0000-000000000000', pieces = '[\"pr_00000000-0000-0000-0000-000000000000\"]', created_at = created_at + 1000 WHERE id = ?").run(newer.id);
    await startAdapt(b, "la storia del newest", "instagram_story");
    expect(J.openJob(b.ws)!.directionsId).toBe(dd2);
    db().prepare("UPDATE ad_jobs SET status = 'rejected' WHERE workspace_id = ? AND status = 'open'").run(b.ws);
    await startAdapt(b, `la storia del pezzo ${b.piece}`, "instagram_story");
    expect(J.openJob(b.ws)!.directionsId).toBe(b.dd);
    expect(A.inheritedFrom(J.openJob(b.ws)!)!.pieceId).toBe(b.piece);
  }, 60000);
  it("a chain: the story after a price fix starts from the fixed piece, and keeps the concept the first job chose", async () => {
    const b = await business("he");
    await startAdapt(b, `תיקון מחיר: ${BIZ.he.newPrice}`, "instagram_feed");
    const vt = visualTools(b.ws, "designer", { take: () => null }) as unknown as Tool[];
    const out = String(await vt.find((t) => t.name === "revise_layers")!.run({ subject: b.subject, rationale: "the owner corrected the price", changes: [{ set: { id: "price", text: BIZ.he.newPrice } }] }));
    const fixed = /\(piece (pr_[0-9a-f-]{36})/.exec(out)![1];
    const j1 = J.openJob(b.ws)!;
    J.addPiece(b.ws, j1.id, fixed);
    J.finishJob(b.ws, j1.id, { pieceId: fixed, ready: true, why: "fixture" });
    await startAdapt(b, "וגם סטורי", "instagram_story");
    const j2 = J.openJob(b.ws)!;
    expect(A.inheritedFrom(j2)!.pieceId).toBe(fixed);
    expect([j2.directionsId, j2.photo?.assetId, j2.method?.methods]).toEqual([b.dd, b.asset, ["original_photo", "creative_typography"]]);
    expect(await S.jobCard(b.ws)).toContain(BIZ.he.newPrice);
  }, 90000);
});
