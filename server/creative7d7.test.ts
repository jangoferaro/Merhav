/**
 * 7D.7: the concept team is the business's own agents (as the owner set them), it sees the owner's photo, the
 * references fit the job (ten businesses), a restated brief is not an idea, the critic answers the commercial
 * questions and its answers bind its verdict, the design is also judged at feed size, and a render that passed the
 * check goes to the critic by code. The model is scripted: no money.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

type Call = { feature: string; system?: string; prompt: string; images?: { mime: string; data: string }[] };
const calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({});
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: Call) => {
    calls.push(o);
    return reply(o);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "creative7d7-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("./db");
const J = await import("./modules/design/adJob");
const C = await import("./modules/design/concepts");
const B = await import("./modules/design/blindCritic");
const T = await import("./modules/design/tools");
const { installTeam } = await import("./modules/team");
const { listAgents, saveAgent } = await import("./modules/agents");
const { addMemory } = await import("./modules/memory");
const { saveUpload } = await import("./modules/studio");
const { BUSINESSES, newQuery } = await import("../scripts/studio-lab/phase7d7/businesses");
const sharp = (await import("sharp")).default;

const WS = "clay7";
const BARE = "bare7";
beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,'he','pro',0,?)");
  ins.run(WS, "חרסית", JSON.stringify({ services: [{ name: "סדנה זוגית", price: "420 ₪" }] }));
  ins.run(BARE, "בלי צוות", JSON.stringify({ services: [] }));
  installTeam(WS);
});

const craft = (name: string, idea: string, composition: string) => ({ name, idea, composition, typography: `type for ${name}`, color: `palette for ${name}`, materiality: `texture for ${name}`, imagery: `picture for ${name}`, emotion: "closeness", pros: "warm and clear", cons: "needs a tight crop", cost: "free" as const });
const concept = (insight: string, seen: string) => ({ insight, need: `need of ${insight}`, promise: "a workshop for two, 420 ₪", seen, copyRole: `words for ${insight}`, execution: `built in code: ${seen}`, costEstimate: "free" });
const three = () => ({
  concepts: [
    { ...craft("Empty outlines", "two empty outlines you fill with your hands: the gift is not chosen, it is made", "two line drawings side by side over the photo"), concept: concept("a gift that says something is hard to find", "two empty vessel outlines"), reference: null },
    { ...craft("First fingerprint", "your first fingerprint in clay is all the experience you need", "one huge thumbprint, type wrapped around it"), concept: concept("beginners fear they will not know how", "one thumbprint, very large"), reference: null },
    { ...craft("Two dates", "the evening happens twice: once at the wheel, once three weeks later at pickup", "a calendar grid with two circled days, photo in one cell"), concept: concept("anticipation makes a date last", "a calendar with two circled days"), reference: null },
  ],
});

async function jobWithPhoto() {
  const png = await sharp({ create: { width: 1200, height: 1600, channels: 3, background: { r: 180, g: 110, b: 70 } } }).png().toBuffer();
  const m = saveUpload(WS, "pot.png", png.toString("base64"));
  J.presetDelivery(WS, { platform: "instagram_feed", format: "portrait" });
  const job = J.startJob(WS, { request: "פוסט לסדנה הזוגית", mediaId: m.id, brief: { sells: "סדנת קרמיקה פרטית לשניים, כל אחד מכין כלי לשני", audience: "זוגות, גם מתחילים", goal: "פניות בהודעה פרטית", stopper: "חימר מקרוב", desire: "להכין משהו בשביל מישהו קרוב", unique: "כל משתתף מכין כלי לשני" } as never });
  J.setPhoto(WS, job.id, { assetId: "a1", composition: "terracotta vase centred on a wheel", light: "soft daylight", colorTexture: "terracotta", productQuality: "raw handmade clay", distractions: "bottles at the left", commercialPotential: "tactile clay texture", improvements: "crop tight", brandFit: "warm", measured: {} as never });
  return J.getJob(WS, job.id)!;
}

describe("7D.7 part 3: the concept team is the business's own agents", () => {
  it("names and instructions come from the installed creative lead and copywriter", () => {
    const ms = C.conceptMembers(WS);
    const agents = listAgents(WS);
    const copy = agents.find((a) => a.catalog_key === "copywriter")!;
    const creative = agents.find((a) => a.catalog_key === "creative")!;
    expect(ms.map((m) => m.agentId)).toEqual([creative.id, copy.id]);
    const sys = C.conceptSystem(WS);
    expect(sys).toContain(copy.name);
    expect(sys).toContain(creative.name);
    expect(sys).toContain(copy.instructions.slice(0, 40));
  });

  it("a change the owner makes to the copywriter's instructions reaches the call that writes the ad's words", async () => {
    const copy = listAgents(WS).find((a) => a.catalog_key === "copywriter")!;
    const before = C.conceptSystem(WS);
    expect(before).not.toContain("אף פעם לא משתמשים במילה 'חוויה'");
    saveAgent(WS, { ...copy, instructions: `${copy.instructions}\nאף פעם לא משתמשים במילה 'חוויה'. כותרות של עד ארבע מילים.` } as never, copy.id);
    addMemory(WS, "בלי סימני קריאה במודעות");
    const job = await jobWithPhoto();
    calls.length = 0;
    reply = () => three();
    const r = await C.conceptTeam(WS, job, "what do we say?");
    expect((r as { problems?: string[] }).problems ?? []).toEqual([]);
    expect(calls).toHaveLength(1);
    expect(calls[0].system).toContain("אף פעם לא משתמשים במילה 'חוויה'");
    expect(calls[0].system).toContain("כותרות של עד ארבע מילים");
    expect(calls[0].system).toContain("בלי סימני קריאה במודעות");
  });

  it("without an installed team the built-in roles stand in, and say so", () => {
    const ms = C.conceptMembers(BARE);
    expect(ms.map((m) => m.name)).toEqual(["אלון", "עדי"]);
    expect(ms.every((m) => m.agentId === null)).toBe(true);
  });
});

describe("7D.7 part 4: the team sees the photo; references fit the job", () => {
  it("the owner's photo reaches the concept call, small (long side 768)", async () => {
    const job = J.openJob(WS)!;
    calls.length = 0;
    reply = () => three();
    await C.conceptTeam(WS, J.getJob(WS, job.id)!, "again, with the photo");
    const img = calls[0].images?.[0];
    expect(img?.mime).toBe("image/jpeg");
    const meta = await sharp(Buffer.from(img!.data, "base64")).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBe(C.PHOTO_SIDE);
    expect(calls[0].prompt).toMatch(/Picture 1 is the owner's photo/);
  });

  it("CONCEPT_PHOTO=0 turns it off (for a measured comparison)", async () => {
    process.env.CONCEPT_PHOTO = "0";
    calls.length = 0;
    await C.conceptTeam(WS, J.getJob(WS, J.openJob(WS)!.id)!, "no photo");
    expect(calls[0].images ?? []).toHaveLength(0);
    delete process.env.CONCEPT_PHOTO;
  });

  it("ten businesses: a still ad gets still references first, every reference fits on two counts or more, and a business with no fitting reference gets none", () => {
    let none = 0;
    for (const b of BUSINESSES) {
      const hits = C.retrieveRefs(newQuery(b), 4, { medium: C.deliveryMedium(b.format) });
      if (!hits.length) none++;
      for (const h of hits) expect(h.hit.facets!.length).toBeGreaterThanOrEqual(C.MIN_FACETS);
      // a motion study is never ranked above a still that fits as well before the medium is counted
      for (let i = 1; i < hits.length; i++) expect(hits[i - 1].hit.score).toBeGreaterThanOrEqual(hits[i].hit.score);
    }
    expect(none).toBeGreaterThan(0);
    expect(none).toBeLessThan(BUSINESSES.length);
    const bakery = C.retrieveRefs(newQuery(BUSINESSES.find((b) => b.key === "bakery")!), 4, { medium: "still" }).map((h) => h.ref.id);
    expect(bakery.slice(0, 2).sort()).toEqual(["polar-pac-bakery-typed-logo", "super-studio-rose-bakery-bread-prints"]);
    const pottery = C.retrieveRefs(newQuery(BUSINESSES[0]), 4, { medium: "still" });
    expect(pottery.map((h) => h.ref.id)).toContain("figma-push-it-hand-closeups");
  });

  it("function words do not make a fit (the Italian yoga brief no longer 'fits' a Hebrew Haggadah)", () => {
    const yoga = C.retrieveRefs(newQuery(BUSINESSES.find((b) => b.key === "yoga")!), 4, { medium: "still" }).map((h) => h.ref.id);
    expect(yoga).not.toContain("anderson-haggadah-reverse-contrast-hebrew");
  });

  it("with no fitting reference the team is told to work without one", async () => {
    calls.length = 0;
    reply = () => three();
    const job = J.openJob(WS)!;
    db().prepare("UPDATE ad_jobs SET brief = ? WHERE id = ?").run(JSON.stringify({ sells: "zzq", audience: "zzq", goal: "zzq", stopper: "zzq", desire: "zzq", unique: "zzq", unknowns: [] }), job.id);
    db().prepare("UPDATE ad_jobs SET photo = '{}' WHERE id = ?").run(job.id);
    await C.conceptTeam(WS, J.getJob(WS, job.id)!, "nothing fits");
    expect(calls[0].prompt).toMatch(/References: none fits this job well enough; work without one/);
  });
});

describe("7D.7 part 5: an idea is not the brief said again", () => {
  const brief = { sells: "סדנת קרמיקה פרטית לשניים, כל אחד מכין כלי לשני", unique: "כל משתתף מכין כלי לשני", audience: "", goal: "", stopper: "", desire: "", unknowns: [] };
  it("a concept whose idea is the offer's own words is refused with the reason", () => {
    const ds = [{ name: "Restated", idea: "סדנת קרמיקה לשניים: כל אחד מכין כלי לשני" }] as never;
    expect(C.restatedFacts(ds, brief as never).join()).toMatch(/its idea repeats the brief/);
  });
  it("an idea that adds a tension or a picture passes", () => {
    const ds = [{ name: "Outlines", idea: "שני קווי מתאר ריקים שממלאים בידיים: את המתנה לא בוחרים, מכינים" }] as never;
    expect(C.restatedFacts(ds, brief as never)).toEqual([]);
  });
});

describe("7D.7 part 5: the critic's commercial questions bind its verdict", () => {
  const yes = { answer: "yes" as const, why: "x" };
  const base = { dimensions: [], intentGap: "none", topFixes: [], verdict: "ready_for_owner" as const };
  it("ready_for_owner with 'only restates the brief' goes back to fix_first, and says why", () => {
    const j = B.commercialGate({ ...base, commercial: { stopsScroll: yes, emotionOrDesire: yes, ideaOwnedByBusiness: yes, wantsToContact: yes, studioWorthy: yes, restatesBrief: { answer: "yes", why: "the headline is the offer" } } });
    expect(j.verdict).toBe("fix_first");
    expect(j.intentGap).toMatch(/only restates the brief/);
  });
  it("would not stop a scroll → fix_first; all answers holding → stays ready", () => {
    expect(B.commercialGate({ ...base, commercial: { stopsScroll: { answer: "no", why: "grey" }, emotionOrDesire: yes, ideaOwnedByBusiness: yes, wantsToContact: yes, studioWorthy: yes, restatesBrief: { answer: "no", why: "" } } }).verdict).toBe("fix_first");
    expect(B.commercialGate({ ...base, commercial: { stopsScroll: yes, emotionOrDesire: yes, ideaOwnedByBusiness: yes, wantsToContact: yes, studioWorthy: yes, restatesBrief: { answer: "no", why: "" } } }).verdict).toBe("ready_for_owner");
  });
  it("the blind viewer also gets the design at feed size (390 px wide), and the judge is asked the commercial questions", async () => {
    calls.length = 0;
    reply = (c) => (c.feature === "design_critic_blind" ? { businessGuess: "", offerSeen: "", audienceGuess: "", messageRead: "", attention: "", actionAsked: "", feeling: "", unclear: [], subject: "", readingOrder: [], textRead: [], composition: "", color: "", typography: "", mood: "", firstImpression: "", problemsSeen: [], feed: "the price is lost" } : { ...base, verdict: "fix_first" });
    const png = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#c97" } }).png().toBuffer();
    await B.blindCritique(WS, { subject: "feed test", mediaId: "mx", picture: { mime: "image/png", data: png }, brief: "a brief", rationale: "a rationale", tech: [] });
    const blind = calls.find((c) => c.feature === "design_critic_blind")!;
    expect(blind.images).toHaveLength(2);
    expect((await sharp(Buffer.from(blind.images![1].data, "base64")).metadata()).width).toBe(B.FEED_WIDTH);
    const judge = calls.find((c) => c.feature === "design_critic_judge")!;
    expect(judge.system).toMatch(/would a person scrolling a feed stop for it/);
    expect(judge.system).toMatch(/would the owner pay a professional studio/);
  });
});

describe("7D.7 part 1: a render that passed goes to the critic by code", () => {
  const fake = (out: string) => {
    const seen: unknown[] = [];
    const list = [
      { name: "compose_layers", run: async () => out },
      { name: "critique_design", run: async (i: unknown) => (seen.push(i), "Verdict: fix_first") },
    ] as never;
    return { tools: T.autoCritique(WS, list) as unknown as { name: string; run(i: unknown): Promise<string> }[], seen };
  };
  const ok = "Rendered portrait in 900 ms (piece p1, picture m42, layered asset a1). Type as set: x.\nTechnical findings:\nnone\nIt is a draft waiting for the owner's approval; nothing was sent.";
  it("the critique comes back with the render, with the job's brief and the designer's rationale", async () => {
    const { tools, seen } = fake(ok);
    const out = await tools[0].run({ subject: "harsit", rationale: "two outlines", request: "r", format: "portrait", doc: {} });
    expect(out).toMatch(/CRITIQUE \(run by the system on this render/);
    expect(seen).toHaveLength(1);
    const i = seen[0] as { media_id: string; brief: string; rationale: string };
    expect(i.media_id).toBe("m42");
    expect(i.rationale).toBe("two outlines");
    expect(i.brief).toMatch(/Owner's request/);
  });
  it("a render the check blocked is not sent to the critic", async () => {
    const { tools, seen } = fake("Rendered portrait (piece p1, picture m43). Technical findings:\n- [block] overflow\nThe check found blocking problems: fix them");
    await tools[0].run({ subject: "harsit", rationale: "r" });
    expect(seen).toHaveLength(0);
  });
  it("DESIGN_AUTO_CRITIQUE=0 leaves the tools as they were", async () => {
    process.env.DESIGN_AUTO_CRITIQUE = "0";
    const { tools, seen } = fake(ok);
    expect(await tools[0].run({ subject: "harsit", rationale: "r" })).toBe(ok);
    expect(seen).toHaveLength(0);
    delete process.env.DESIGN_AUTO_CRITIQUE;
  });
});
