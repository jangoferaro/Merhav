/**
 * The art critic. It is separate from the technical gate: the gate asks "does the film work and read",
 * the critic asks "is it good enough that a business would pay a studio for it".
 *
 * Every score must rest on something seen in a frame or heard on the track, with its time. A dimension
 * with no such evidence is "not judged", never guessed. Sound is judged only from sound that was heard.
 */
import { z } from "zod";

export const DIMENSIONS = [
  "originality", "art-direction", "composition", "visual-hierarchy", "craft", "lighting", "motion-quality",
  "emotional-impact", "storytelling", "brand-relevance", "commercial-clarity", "typography", "editing",
  "sound-design", "memorability",
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** Dimensions that can only be judged from the sound track. */
const HEARD_ONLY: Dimension[] = ["sound-design"];

export const Evidence = z.strictObject({
  at: z.number().min(0),
  via: z.enum(["seen", "heard"]),
  what: z.string().min(8),
});
export const Judgement = z.strictObject({
  dimension: z.enum(DIMENSIONS),
  score: z.number().int().min(1).max(5),
  evidence: z.array(Evidence),
  fix: z.string(),
});
export type Judgement = z.infer<typeof Judgement>;

export type Material = { seconds: number; frames: number[]; audio: boolean };
export type Checked = { dimension: Dimension; status: "judged" | "not judged"; score?: number; problems: string[] };

/**
 * Accept a judgement only if its evidence exists in the material the critic was given: a frame it saw,
 * a moment it heard. A fix is required when the score is below 4.
 */
export function check(js: Judgement[], m: Material): Checked[] {
  return DIMENSIONS.map((d) => {
    const j = js.find((x) => x.dimension === d);
    if (!j) return { dimension: d, status: "not judged", problems: ["no judgement"] };
    const problems: string[] = [];
    const usable = j.evidence.filter((e) => {
      if (e.at > m.seconds + 0.05) { problems.push(`evidence at ${e.at}s is after the film ends`); return false; }
      if (e.via === "heard" && !m.audio) { problems.push("claims to have heard a film with no audio given"); return false; }
      if (e.via === "seen" && !m.frames.some((f) => Math.abs(f - e.at) <= 0.51)) { problems.push(`no frame was shown near ${e.at}s`); return false; }
      return true;
    });
    if (HEARD_ONLY.includes(d) && !usable.some((e) => e.via === "heard")) problems.push("sound judged without hearing it");
    if (!usable.length) problems.push("no evidence from the material");
    if (j.score < 4 && j.fix.trim().length < 10) problems.push("low score without a concrete fix");
    const ok = usable.length > 0 && !(HEARD_ONLY.includes(d) && !usable.some((e) => e.via === "heard"));
    return ok ? { dimension: d, status: "judged", score: j.score, problems } : { dimension: d, status: "not judged", problems };
  });
}

/** What a film is made of, as the engine knows it. Detectors read this, not the critic's opinion. */
export type Layer = {
  kind: "photo" | "illustration" | "vector" | "icon" | "type" | "footage" | "procedural";
  motion: "none" | "kenburns" | "slide" | "fade" | "physical" | "character";
  /** The viewer can name what makes it move (a hand, water, wind, a cut on a beat). */
  cause?: string;
  /** It touches or is held by something: shadow, contact, water, a hand. */
  grounded?: boolean;
  textPx?: number;
  text?: string;
};
export type ShotFacts = { t0: number; t1: number; layers: Layer[]; events?: { t: number; what: string; worldReacts: boolean }[] };
export type FilmFacts = { shots: ShotFacts[]; shownActions?: string[] };

export const ANTI_PATTERNS = [
  "slideshow", "icon-collection", "generic-template", "stock-with-headline", "unjustified-motion", "flat-type-hierarchy",
  "floating-objects", "broken-anatomy", "dead-environment", "copy-explains",
] as const;
export type AntiPattern = (typeof ANTI_PATTERNS)[number];
export type Finding = { pattern: AntiPattern; at: number; detail: string } | { pattern: AntiPattern; needs: "eyes"; detail: string };

/**
 * Anti-patterns we can detect from the film's own structure. Two need eyes (a vision model or a
 * person): broken anatomy and a match to a known template. They are returned as open questions.
 */
export function antiPatterns(f: FilmFacts): Finding[] {
  const out: Finding[] = [];
  const shots = f.shots;
  const still = (s: ShotFacts) => s.layers.every((l) => l.motion === "none" || l.motion === "kenburns" || l.motion === "fade" || l.kind === "type");
  if (shots.length >= 3 && shots.filter(still).length >= shots.length - 1) out.push({ pattern: "slideshow", at: shots[0].t0, detail: `${shots.filter(still).length} of ${shots.length} shots are a still with a drift or fade` });
  for (const s of shots) {
    const icons = s.layers.filter((l) => l.kind === "icon");
    if (icons.length >= 4 && !s.events?.some((e) => e.worldReacts)) out.push({ pattern: "icon-collection", at: s.t0, detail: `${icons.length} icons side by side, none acting on another` });
    const pics = s.layers.filter((l) => l.kind === "photo");
    const words = s.layers.filter((l) => l.kind === "type");
    if (pics.length === 1 && words.length >= 1 && s.layers.length === pics.length + words.length && pics[0].motion !== "physical") out.push({ pattern: "stock-with-headline", at: s.t0, detail: "one photo and a headline, nothing else happens" });
    for (const l of s.layers) {
      if ((l.motion === "slide" || l.motion === "physical" || l.motion === "character") && !l.cause) out.push({ pattern: "unjustified-motion", at: s.t0, detail: `${l.kind} moves (${l.motion}) with no cause the viewer can name` });
      if ((l.kind === "photo" || l.kind === "illustration" || l.kind === "vector") && l.motion !== "none" && l.grounded === false) out.push({ pattern: "floating-objects", at: s.t0, detail: `${l.kind} moves with no contact, shadow or support` });
    }
    const sizes = words.map((w) => w.textPx ?? 0).filter((x) => x > 0);
    if (sizes.length >= 2 && Math.max(...sizes) / Math.min(...sizes) < 1.25) out.push({ pattern: "flat-type-hierarchy", at: s.t0, detail: `text sizes ${sizes.join("/")}px: nothing leads` });
    for (const e of s.events ?? []) if (!e.worldReacts) out.push({ pattern: "dead-environment", at: e.t, detail: `"${e.what}" happens and the world does not react` });
  }
  const shown = (f.shownActions ?? []).map((a) => a.toLowerCase());
  for (const s of shots) for (const l of s.layers) {
    if (l.kind !== "type" || !l.text) continue;
    const said = l.text.toLowerCase();
    const echo = shown.find((a) => a.split(/\s+/).filter((w) => w.length > 2).every((w) => said.includes(w)));
    if (echo) out.push({ pattern: "copy-explains", at: s.t0, detail: `the text "${l.text}" says what the picture already showed ("${echo}")` });
  }
  out.push({ pattern: "broken-anatomy", needs: "eyes", detail: "hands, faces and bodies must be checked frame by frame by eyes" });
  out.push({ pattern: "generic-template", needs: "eyes", detail: "compare against the house's recent films and known templates (see sameFilm)" });
  return out;
}

/**
 * The verdict a business would care about. A film passes only if every judged dimension is 3 or more,
 * the median is 4 or more, at least 12 of 15 were judged, and no detected anti-pattern stands.
 */
export function verdict(checked: Checked[], findings: Finding[]) {
  const judged = checked.filter((c) => c.status === "judged");
  const scores = judged.map((c) => c.score!).sort((a, b) => a - b);
  const median = scores.length ? scores[Math.floor((scores.length - 1) / 2)] : 0;
  const detected = findings.filter((f) => !("needs" in f));
  const reasons: string[] = [];
  if (judged.length < 12) reasons.push(`only ${judged.length} of 15 dimensions judged on evidence`);
  const low = judged.filter((c) => c.score! < 3);
  if (low.length) reasons.push(`weak: ${low.map((c) => c.dimension).join(", ")}`);
  if (median < 4) reasons.push(`median ${median} < 4`);
  if (detected.length) reasons.push(`anti-patterns: ${[...new Set(detected.map((f) => f.pattern))].join(", ")}`);
  return { pass: reasons.length === 0, median, judged: judged.length, reasons, open: findings.filter((f) => "needs" in f).map((f) => f.pattern) };
}
