import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VERBS, poseAt } from "./modules/studio/director/motions";
import { PARTS } from "./modules/studio/director/parts";
import { DirectorScript, type DirectorScript as Script } from "./modules/studio/director/script";
import { frameAt, graphemes, timeline, FPS } from "./modules/studio/director/compile";
import { check, onlyRemovable, removeUnavailableSounds } from "./modules/studio/director/feasibility";
import { hebrewLint, measuredFaults, samples, type Reviewers } from "./modules/studio/director/gate";
import { directFilm, type Director, type Engine } from "./modules/studio/director/director";
import type { Mark } from "./modules/studio/render";

const vet = (): Script => DirectorScript.parse(JSON.parse(fs.readFileSync(path.join(__dirname, "../scripts/studio-lab/phase6/scripts/e4-vet.json"), "utf8")));

describe("motion library", () => {
  it("has at least 30 meaning motions, each with settings for intensity, speed, length and direction", () => {
    expect(Object.keys(VERBS).length).toBeGreaterThanOrEqual(30);
    for (const v of Object.values(VERBS)) {
      expect(v.means.length).toBeGreaterThan(0);
      for (const t of [0, 0.3, 0.9, 1.7]) {
        const p = poseAt([{ verb: v.id, start: 0.2, seconds: 1.5, intensity: 0.8, speed: 2, direction: "up" }], t, 3, 0.05);
        for (const x of Object.values(p)) expect(Number.isFinite(x)).toBe(true);
      }
    }
  });
  it("words and objects both move: every verb names what it moves", () => {
    const on = new Set(Object.values(VERBS).flatMap((v) => v.on));
    expect([...on].sort()).toEqual(["joint", "object", "text"]);
  });
  it("a loop is felt only inside its window, a fade-in is invisible before it", () => {
    expect(poseAt([{ verb: "tremble", start: 1, seconds: 1 }], 0.5)).toMatchObject({ dx: 0, dy: 0, rot: 0 });
    expect(poseAt([{ verb: "tremble", start: 1, seconds: 1, intensity: 1 }], 1.5).dx).not.toBe(0);
    expect(poseAt([{ verb: "fade-in", start: 1, seconds: 0.5 }], 0.5).opacity).toBe(0);
    expect(poseAt([{ verb: "fade-in", start: 1, seconds: 0.5 }], 3).opacity).toBe(1);
  });
  it("intensity changes how far it goes", () => {
    const at = (i: number) => Math.abs(poseAt([{ verb: "hide", start: 0, seconds: 1, intensity: i }], 2).dy);
    expect(at(1)).toBeGreaterThan(at(0.1));
  });
  it("keeps Hebrew points on their letters when letters move alone", () => {
    expect(graphemes("שָׁלוֹם")).toEqual(["שָׁ", "ל", "וֹ", "ם"]);
  });
});

describe("parts library", () => {
  it("has the parts the two failed films needed, and draws each one cleanly", () => {
    for (const id of ["dog", "ears", "tail", "blanket", "hand", "leash", "paw", "pool", "water", "waves", "bubbles", "goggles", "pool-edge"]) expect(PARTS[id], id).toBeTruthy();
    for (const p of Object.values(PARTS)) {
      const pose = Object.fromEntries(Object.entries(p.pose).map(([k, v]) => [k, v.value]));
      const svg = p.draw(p.colors, pose, (_n, s) => s, 1.3);
      expect(svg.length).toBeGreaterThan(20);
      expect(svg).not.toMatch(/NaN|undefined|<script|on\w+=/);
    }
  });
});

describe("scene engine", () => {
  it("draws every frame of a directed script from data alone", () => {
    const s = vet();
    const { seconds } = timeline(s);
    expect(seconds).toBeGreaterThan(10);
    for (let f = 0; f < seconds * FPS; f += 7) {
      const svg = frameAt(s, f);
      expect(svg.startsWith("<svg")).toBe(true);
      expect(svg).not.toMatch(/NaN|undefined/);
    }
  });
  it("escapes the script's words: a word can never become markup", () => {
    const s = vet();
    s.shots[0].type[0].text = '<script>alert(1)</script>"';
    expect(frameAt(s, 10)).not.toContain("<script>");
  });
});

describe("feasibility check", () => {
  it("passes a script the engine can make", () => {
    expect(check(vet())).toEqual([]);
  });
  it("names what is missing and never swaps it quietly", () => {
    const s = vet();
    s.shots[0].objects[1].part = "guitar";
    s.shots[1].motion[0].verb = "moonwalk";
    s.shots[2].motion[0].target = "dog.wing";
    s.shots[2].sound[0] = { ...s.shots[2].sound[0], sound: "dog-howl-recording", essential: true };
    const issues = check(s);
    expect(issues.map((i) => i.kind).sort()).toEqual(["joint", "joint", "part", "sound", "verb"]); // the guitar has no ear either
    expect(issues.find((i) => i.kind === "part")).toMatchObject({ essential: true });
    expect(onlyRemovable(issues)).toBe(false);
  });
  it("takes out a non-essential sound with no source only out loud", () => {
    const s = vet();
    s.shots[1].sound[0] = { ...s.shots[1].sound[0], sound: "birdsong", essential: false };
    const issues = check(s);
    expect(onlyRemovable(issues)).toBe(true);
    const r = removeUnavailableSounds(s);
    expect(r.removed).toEqual(["hides: birdsong (רשרוש של שמיכה)"]);
    expect(check(r.script)).toEqual([]);
  });
  it("needs the name and the action at the end", () => {
    const s = vet();
    s.shots[s.shots.length - 1].type = s.shots[s.shots.length - 1].type.filter((t) => t.role !== "cta");
    expect(check(s).map((i) => i.detail)).toContain("the last shot has no action");
  });
});

describe("Hebrew by rule", () => {
  it("catches final letters in the wrong place, Latin letters and spacing", () => {
    expect(hebrewLint("שלומ לכם", "line")).toEqual(['"שלומ": ends in מ instead of ם']);
    expect(hebrewLint("ךלב", "word")[0]).toContain("final letter");
    expect(hebrewLint("תור בWhatsApp", "cta")).toContain("Latin letters in Hebrew copy");
    expect(hebrewLint("רק אז .", "line")).toContain("a space before punctuation");
    expect(hebrewLint("ורק אז מתחילים.", "line")).toEqual([]);
    expect(hebrewLint("קובעים תור בטלפון או בוואטסאפ", "cta")).toEqual([]);
  });
});

describe("the gate, measured", () => {
  const mark = (role: string, box: Mark["box"], ink: Mark["box"] | null, opacity = 1): Mark => ({ role, text: "", box, ink, opacity, font: true });
  it("stops a film whose essential object never shows or whose word runs off the frame", () => {
    const s = vet();
    const marks = samples(s).map((shot, i) =>
      shot.map(() => [
        ...s.shots[i].objects.map((o) => mark(`obj:${o.id}`, { x0: 100, x1: 400, y0: 900, y1: 1500 }, null, i === 1 && o.id === "peek" ? 0 : 1)),
        ...s.shots[i].type.map((t) => mark(`type:${t.id}`, { x0: 100, x1: 900, y0: 400, y1: 700 }, i === 0 ? { x0: -40, x1: 900, y0: 400, y1: 700 } : { x0: 100, x1: 900, y0: 400, y1: 700 })),
      ]),
    );
    const f = measuredFaults(s, marks);
    expect(f.map((x) => `${x.shot}:${x.check}`)).toEqual(["trembles:legibility", "hides:visual"]);
    expect(f.every((x) => x.blocking)).toBe(true);
  });
});

describe("the directed film: authority to stop", () => {
  const ok = { business: "וטרינר", problem: "כלב מפחד", promise: "לא ממהרים", action: "לקבוע תור", confusing: [] };
  const reviewers = (verdicts: boolean[]): Reviewers & { calls: number } => {
    const r = {
      name: "test",
      simulated: true,
      calls: 0,
      blindViewer: async () => ok,
      judge: async () => ({ understood: verdicts[Math.min(r.calls++, verdicts.length - 1)], misleading: false, reasons: ["the problem is not clear"] }),
      hebrew: async () => ({ faults: [] }),
    };
    return r;
  };
  const fakeEngine = (): Engine & { rendered: string[] } => {
    const e = {
      rendered: [] as string[],
      look: async (s: Script) => ({
        marks: samples(s).map((shot, i) => shot.map(() => [...s.shots[i].objects.map((o) => ({ role: `obj:${o.id}`, text: "", box: { x0: 100, x1: 500, y0: 800, y1: 1400 }, ink: null, opacity: 1, font: true })), ...s.shots[i].type.map((t) => ({ role: `type:${t.id}`, text: t.text, box: { x0: 100, x1: 900, y0: 400, y1: 600 }, ink: { x0: 100, x1: 900, y0: 400, y1: 600 }, opacity: 1, font: true }))])),
        frames: [Buffer.from("x")],
        times: [1],
      }),
      render: async (s: Script, out: string) => {
        e.rendered.push(`${s.title}→${path.basename(out)}`);
        fs.writeFileSync(out, "film");
        return [];
      },
    };
    return e as Engine & { rendered: string[] };
  };
  const director = (edits: ((s: Script) => void)[] = []): Director & { revised: number } => {
    const d = {
      name: "test",
      simulated: true,
      revised: 0,
      write: async () => vet(),
      adapt: async (s: Script) => s,
      revise: async (s: Script) => {
        const next = structuredClone(s);
        next.title = `${s.title} r${++d.revised}`;
        edits[d.revised - 1]?.(next);
        return next;
      },
    };
    return d;
  };
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "director-"));

  it("approves and renders a film that passes", async () => {
    const e = fakeEngine();
    const r = await directFilm({ brief: "b", director: director(), reviewers: reviewers([true]), outDir: tmp(), engine: e });
    expect(r.status).toBe("approved");
    expect(e.rendered).toHaveLength(1);
    expect(r.versions).toHaveLength(1);
  });

  it("does not deliver a film a viewer would not understand: fixes it, then approves the fixed one", async () => {
    const e = fakeEngine();
    const d = director();
    const r = await directFilm({ brief: "b", director: d, reviewers: reviewers([false, true]), outDir: tmp(), engine: e });
    expect(r.status).toBe("approved");
    expect(d.revised).toBe(1);
    expect(e.rendered).toEqual([`${vet().title} r1→film.mp4`]);
  });

  it("after two failed fixes, returns the best version as a draft with what is wrong, and keeps every version", async () => {
    const e = fakeEngine();
    // The second version adds a Hebrew fault on top of the unclear story: it scores lower than the first.
    const d = director([(s) => (s.shots[0].type[0].text = "רועדמ")]);
    const dir = tmp();
    const r = await directFilm({ brief: "b", director: d, reviewers: reviewers([false]), outDir: dir, engine: e });
    expect(r.status).toBe("draft");
    expect(r.versions).toHaveLength(3);
    expect(r.best!.n).toBe(1);
    expect(e.rendered).toEqual([`${vet().title}→draft.mp4`]);
    expect(r.explanation.join(" ")).toContain("a viewer would not understand the film");
    for (const v of ["v1", "v2", "v3"]) expect(fs.existsSync(path.join(dir, v, "verdict.json"))).toBe(true);
  });

  it("does not make a film whose essential element the engine cannot draw", async () => {
    const e = fakeEngine();
    const d = director();
    const s = vet();
    s.shots[0].objects[1].part = "guitar";
    const r = await directFilm({ brief: "b", director: d, reviewers: reviewers([true]), outDir: tmp(), engine: e, script: s });
    expect(r.status).toBe("not-made");
    expect(e.rendered).toEqual([]);
    expect(r.explanation.join(" ")).toContain('no part "guitar"');
  });
});
