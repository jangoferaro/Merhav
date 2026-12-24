import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FRAMES, JOBS, coast, cues, frame, smooth, spring, type SceneId } from "./modules/studio/motionKit";
import { SOUND_OF, VECTOR_ASSETS, copyOf, makeVectorFilm, soundEvents, vectorAssetsText, vectorReady } from "./modules/studio/vectorFilm";
import { analyzeMotion, frameFaults, offerReadable, pageFaults, pickSamples, slideOrderFaults, type Copy } from "./modules/studio/frameCheck";
import { createVisionReviewer, serverGates } from "./modules/studio/visionCritic";
import type { Mark } from "./modules/studio/render";

// Hashes of the Studio-04 reference package's own frames (studio.cjs), taken from the package.
const REFERENCE: Record<string, string> = {
  "coffee:0": "39820532509aafc2", "coffee:46": "8688a50d3745b898", "coffee:61": "c75b7718b12a8d93", "coffee:91": "99a383a5495291b4", "coffee:123": "a38d8cb894b37fd4", "coffee:179": "bae01b8289b2813b",
  "print:0": "721d8b665b4619ba", "print:46": "40a91661d41f1723", "print:61": "efba24e7bdf86504", "print:91": "0dd24b880fd7cb23", "print:123": "0052fe34e768b995", "print:179": "0052fe34e768b995",
  "book:0": "21e027ea1e0433cf", "book:46": "57a890facf73089f", "book:61": "779b5edd98762577", "book:91": "32307aea663b7254", "book:123": "84d407ed13734d71", "book:179": "1829f9e9db657052",
  "print:104:paper": "092cc3965a461530",
};
const hash = (s: string) => createHash("sha256").update(s.replace(/ data-ad="[^"]*"/g, "")).digest("hex").slice(0, 16);

describe("the vector motion kit", () => {
  it("draws the reference scenes exactly as the package does", () => {
    for (const [k, h] of Object.entries(REFERENCE)) {
      const [id, f, paper] = k.split(":");
      expect(hash(frame(id as SceneId, Number(f), paper ? { paper: true } : {})), k).toBe(h);
    }
  });

  it("every scene is seekable, well formed and the same each time", () => {
    for (const id of Object.keys(JOBS) as SceneId[]) {
      for (let f = FRAMES - 1; f >= 0; f -= 7) {
        const svg = frame(id, f, { letter: "מ" });
        expect(svg).toMatch(/^<svg/);
        expect(svg).not.toMatch(/NaN|undefined|Infinity|<script|href=/);
        expect(svg).toBe(frame(id, f, { letter: "מ" }));
      }
      expect(() => frame(id, FRAMES)).toThrow();
    }
  });

  it("escapes the words it is given", () => {
    expect(frame("notebook", 150, { title: "</text><script>", cta: "<b>" })).not.toMatch(/<script>|<b>/);
  });

  it("the notebook's letter is pressed at the touch, lives in the cover's plane and turns with it", () => {
    const e = JOBS.notebook.events;
    const letter = (f: number) => frame("notebook", f, { letter: "ק" });
    expect(letter(e.touch - 1)).not.toMatch(/>ק</);
    expect(letter(e.touch)).toMatch(/>ק</);
    // Inside the cover face: a matrix transform (the projection), not a flat overlay.
    const at = letter(e.touch + 30);
    const face = at.lastIndexOf("matrix(", at.indexOf(">ק<"));
    expect(face).toBeGreaterThan(0);
    // Only the first letter is used.
    expect(frame("notebook", 150, { letter: "אב" })).toMatch(/>א</);
    expect(frame("notebook", 150, { letter: "אב" })).not.toMatch(/>אב</);
  });

  it("easings start and end where they should; the spring settles", () => {
    expect(spring(10, 10)).toBe(0);
    expect(Math.abs(spring(179, 0) - 1)).toBeLessThan(0.001);
    expect(coast(100, 0, 50)).toBe(1);
    expect(smooth(4, 5, 10)).toBe(0);
  });
});

describe("one clock for picture and sound", () => {
  it("each event's sample is its frame times 1600 (48 kHz at 30 fps)", () => {
    for (const id of Object.keys(JOBS) as SceneId[]) for (const c of cues(id)) expect(c.sample).toBe(c.frame * 1600);
    expect(cues("print")[0].sample).toBe(73600);
  });

  it("the press is heard on the frame it is seen, and the film ends on the business's signature", () => {
    const ev = soundEvents("notebook", "biz-1");
    expect(ev.find((x) => x.kind === "press")!.t).toBeCloseTo(JOBS.notebook.events.touch / 30, 6);
    expect(ev.at(-1)).toEqual({ t: JOBS.notebook.events.finish / 30, kind: "sig", seed: "biz-1" });
    expect(SOUND_OF.reveal).toBeNull();
    // One track: sound effects only, never the reference score.
    expect(ev.every((x) => ["press", "cut", "land", "sig", "sent", "pop"].includes(x.kind))).toBe(true);
  });
});

describe("off by default", () => {
  it("vector films stay off, and the strategist is told about them only when on", async () => {
    delete process.env.STUDIO_VECTOR;
    expect(vectorReady()).toBe(false);
    await expect(makeVectorFilm("w", "print")).rejects.toThrow(/off/);
    expect(vectorAssetsText()).toMatch(/does not prove engraving/);
    for (const a of VECTOR_ASSETS) for (const k of ["name", "params", "how", "limits", "misleading"] as const) expect(a[k].length).toBeGreaterThan(5);
  });
});

const box = (x0: number, x1: number, y0: number, y1: number) => ({ x0, x1, y0, y1 });
const mark = (role: string, text: string, b: ReturnType<typeof box>, ink: ReturnType<typeof box> | null, opacity = 1, font = true): Mark => ({ role, text, box: b, ink, opacity, font });
const COPY: Copy = { headline: "האות שלך על הכריכה", service: "כריכת מחברות אישיות", cta: "בחרו אות" };
const good = () => [
  mark("headline", "האות שלך על הכריכה", box(300, 994, 200, 450), box(300, 994, 200, 450)),
  mark("action", "", box(300, 780, 600, 1340), null),
  mark("service", "כריכת מחברות אישיות", box(500, 994, 1500, 1580), box(500, 994, 1500, 1580)),
  mark("button", "בחרו אות", box(574, 994, 1640, 1764), box(700, 880, 1670, 1730)),
];

describe("the frame check", () => {
  it("passes a clean frame", () => expect(frameFaults(good(), COPY)).toEqual([]));

  it("finds text off the frame, in the margin, words not in the brief, a fallback font, a label too wide and an object over the words", () => {
    const m = good();
    m[0] = mark("headline", "האות שלך על הכריכה", m[0].box, box(40, 994, 200, 450));
    m[2] = mark("service", "כריכה", m[2].box, box(500, 1100, 1500, 1580), 1, false);
    m[3] = mark("button", "בחרו אות", box(574, 994, 1640, 1764), box(560, 1000, 1670, 1730));
    m[1] = mark("action", "", box(300, 780, 380, 1700), null);
    const f = frameFaults(m, COPY).join("\n");
    expect(f).toMatch(/headline: text in the side margin/);
    expect(f).toMatch(/service: text outside the frame/);
    expect(f).toMatch(/service: words differ from the brief/);
    expect(f).toMatch(/service: Hebrew drawn in a fallback font/);
    expect(f).toMatch(/button: label too wide/);
    expect(f).toMatch(/action covers the headline/);
    expect(f).toMatch(/action covers the button/);
  });

  it("an object drawn almost invisible covers nothing", () => {
    const m = good();
    m[1] = mark("action", "", box(300, 780, 380, 1700), null, 0.03);
    expect(frameFaults(m, COPY)).toEqual([]);
  });

  it("knows from when the offer can be read, and for how long", () => {
    const hidden = good().map((x) => (x.role === "button" ? { ...x, opacity: 0.4 } : x));
    const frames = [...Array(120).fill(hidden), ...Array(60).fill(good())];
    expect(offerReadable(frames, COPY)).toEqual({ from: 120, seconds: 2, fault: null });
    expect(offerReadable([...Array(170).fill(hidden), ...Array(10).fill(good())], COPY).fault).toMatch(/readable for 0.33 s/);
  });

  it("picks eight frames to look at, with the cues", () => {
    for (let n = 8; n <= 1800; n += 61) {
      const a = pickSamples(n, [2, 3]);
      expect(new Set(a).size).toBe(8);
      expect(a.includes(0) && a.includes(3) && a.includes(n - 1)).toBe(true);
    }
    expect(() => pickSamples(20, [20])).toThrow();
  });

  it("flags a frozen stretch where motion was meant, a blank frame and a jump that is not a planned cut", () => {
    const px = new Uint8Array(Buffer.concat([Buffer.alloc(120), Buffer.alloc(80, 255)]));
    const r = analyzeMotion(px, 10, 20, [[0, 11]]);
    expect(r.holds).toEqual([[0, 11]]);
    expect(r.flat.length).toBe(20);
    expect(r.jumps).toEqual([12]);
    expect(analyzeMotion(px, 10, 20, [], [12]).jumps).toEqual([]);
    expect(() => analyzeMotion(px, 10, 21)).toThrow();
  });

  it("checks a designed page's text and a carousel's order", () => {
    const run = (text: string, x0: number, x1: number, extra = {}) => ({ text, box: box(x0, x1, 100, 160), family: "Display", font: true, clipped: false, ...extra });
    expect(pageFaults([run("שלום", 100, 900)], 1080, 1350)).toEqual([]);
    expect(pageFaults([run("שלום", 20, 900), run("עולם", 100, 900, { clipped: true, font: false })], 1080, 1350)).toEqual(['"שלום": in the side margin', '"עולם": cut by its box', '"עולם": Hebrew in a fallback font']);
    const slide = (k: number) => [run("כותרת", 100, 900), run(`${k}/3`, 100, 200)];
    expect(slideOrderFaults([slide(1), slide(2), slide(3)])).toEqual([]);
    expect(slideOrderFaults([slide(2), slide(1), slide(3)])).toEqual(["slide 1: counter reads 2/3", "slide 2: counter reads 1/3"]);
  });

  it("copy for a scene is the brief's words unless given", () => {
    expect(copyOf("notebook")).toEqual(COPY);
    expect(copyOf("print", { cta: "x" }).cta).toBe("x");
  });
});

describe("the optional vision critic (mocked; nothing is sent)", () => {
  const jpeg = Buffer.from([255, 216, 1, 2, 3, 255, 217]);
  const base = { model: "mock", jpeg, samples: [0, 23, 46, 61, 91, 123, 151, 179], brief: "הדגמה פיקטיבית" };
  const open = { enabled: true, approvedSynthetic: true, budgetApproved: true, delivery: "local-preview" as const };

  it("is closed on the server by default, and skips without every gate", async () => {
    for (const k of ["STUDIO_VISION_CRITIC", "STUDIO_VISION_SYNTHETIC", "STUDIO_VISION_BUDGET"]) delete process.env[k];
    const g = serverGates();
    expect([g.enabled, g.approvedSynthetic, g.budgetApproved]).toEqual([false, false, false]);
    let calls = 0;
    const r = createVisionReviewer(async () => (calls++, {}));
    for (const k of ["enabled", "approvedSynthetic", "budgetApproved"]) expect((await r({ ...base, ...open, [k]: false })).status).toBe("skipped");
    expect((await r({ ...base, ...open, delivery: "production" })).status).toBe("skipped");
    expect((await r({ ...base, ...g })).status).toBe("skipped");
    expect(calls).toBe(0);
  });

  it("makes one request per reviewer, without storage or retries, and rejects frames it was not shown", async () => {
    let calls = 0;
    const r = createVisionReviewer(async (body, t) => {
      calls++;
      expect(body.store).toBe(false);
      expect(t.maxRetries).toBe(0);
      return { status: "completed", output_text: JSON.stringify({ findings: [{ frame: 12, problem: "rtl", evidence: "x", change: "y" }] }) };
    });
    expect((await r({ ...base, ...open })).status).toBe("invalid");
    expect((await r({ ...base, ...open })).status).toBe("skipped");
    expect(calls).toBe(1);
  });

  it("returns advice as data; a failure is never a pass", async () => {
    expect((await createVisionReviewer(async () => { throw new Error("offline"); })({ ...base, ...open })).status).toBe("unavailable");
    const ok = await createVisionReviewer(async () => ({ status: "completed", output_text: '{"findings":[{"frame":46,"problem":"meaning","evidence":"e","change":"c"}]}' }))({ ...base, ...open });
    expect(ok).toMatchObject({ status: "advice", findings: [{ frame: 46, problem: "meaning", evidence: "e", change: "c" }] });
    await expect(createVisionReviewer(async () => ({}))({ ...base, ...open, jpeg: Buffer.from("not a jpeg") })).resolves.toMatchObject({ status: "unavailable" });
  });
});
