import type { MessageKey } from "../../shared/i18n";
import type { NowWorker } from "../../shared/now";
import type { Heard } from "../atWork";

/**
 * Whose work each step is, and how the list of those who are on something goes on from step to step: the article is
 * written by one, polished by another, and a third makes its picture. Only what is really done is in it (atWork.ts).
 */

/** Known by their job in the team, not by a name: the name is the owner's to change (now.ts looks it up). `lane`: their place among several who are at it side by side. */
export type Hand = NowWorker & { job?: string; lane?: string };
type Step = readonly [job: string, does: MessageKey];

const EDIT: Step = ["copywriter", "now.step.edit"], FACTS: Step = ["quality", "now.step.facts"], WORDS: Step = ["copywriter", "now.step.words"], SCRIPT: Step = ["creative", "now.step.script"], PROFILE: Step = ["kb", "now.step.profile"];
const THINKS: Step = ["designer", "doing.design"], LOOKS: Step = ["designer", "doing.eye"], PAGE: Step = ["designer", "now.step.page"];
/** By the name the step has in the code: what `at` is told, or the name a request to a model goes by. What is not here is not shown. */
export const STEP: Record<string, Step> = {
  blog: ["seo", "now.step.article"], studio: WORDS, carousel: WORDS, "scene-copy": WORDS, "google-kit": ["seo", "now.step.words"], launch: ["cso", "now.step.plan"], brief: ["ceo", "now.step.brief"],
  "gbp:reply": ["reputation", "now.step.reply"], "broadcast-draft": ["email", "now.step.message"],
  picture: ["designer", "now.step.picture"], page: PAGE, slides: ["designer", "now.step.slides"], brand: ["designer", "now.step.brand"],
  film: ["creative", "now.step.film"], music: ["creative", "now.step.music"], spoken: ["creative", "now.step.spoken"], cut: ["creative", "now.step.cut"], "studio:highlights": ["creative", "now.step.moments"], "studio:script": SCRIPT, "studio:style": SCRIPT, "studio:ideas": ["creative", "now.step.ideas"], "twin-script": SCRIPT, "chat-film": SCRIPT, "word-film": SCRIPT, "film-review": LOOKS,
  site: ["copywriter", "now.step.site"], "site:critic": ["quality", "now.step.reads"], "site:rewrite": EDIT, "site:design": ["designer", "now.step.layout"], check: ["quality", "now.step.check"], "site:look": ["quality", "now.step.look"], "site-translate": ["copywriter", "now.step.translate"],
  crawl: ["research", "now.step.crawl"], "site-import": ["kb", "now.step.sorts"], "profile-talk": ["ceo", "doing.note"], profile_compile: PROFILE, placeholders: PROFILE, team_builder: ["hr", "now.step.team"], app_builder: ["coo", "now.step.app"],
  pdf: ["kb", "now.step.doc"], transcribe: ["kb", "now.step.transcribe"], recording: ["kb", "now.step.document"], publish: ["social", "now.step.publish"], broadcast: ["email", "now.step.sends"],
  design_concepts: THINKS, design_plan: THINKS, design_produce: PAGE, design_fix: PAGE, design_critic_blind: LOOKS, design_critic_judge: LOOKS, design_postfix_look: LOOKS,
};
/** Every text of ours may be read once more by an editor (writing.ts), and held against what the owner told us (facts.ts). */
export const stepOf = (name: string): Step | undefined => STEP[name] ?? (name.endsWith(":edit") ? EDIT : name.endsWith(":facts") ? FACTS : undefined);

const hand = ([job, does]: Step, state: Hand["state"] = "working"): Hand => ({ id: "", name: "", avatar: "", state, does, tool: "", task: "", job });
export const alone = (step: string) => [hand(STEP[step])];

const MOST = 14;
/**
 * The list after what was just heard. The same step again changes nothing (pictures made side by side). What was
 * expected and never came is left out, and what nobody expected stands where it happened.
 */
export function moved(list: Hand[], h: Heard): Hand[] {
  const is = h.step ? stepOf(h.step) : null;
  if (is === undefined) return list;
  const over = h.fell ? "failed" : "done";
  if (h.who) {
    const mine = list.find((x) => x.lane === h.who);
    if (!is) return list.map((x) => (x === mine ? { ...x, state: over } : x));
    const now = { ...hand(is), lane: h.who };
    return mine ? list.map((x) => (x === mine ? now : x)) : [...list, now];
  }
  const on = list.find((x) => x.state === "working"), next = h.next.flatMap((s) => (stepOf(s) ? [hand(stepOf(s)!, "next")] : []));
  if (is && on?.does === is[1]) return next.length ? [...list.filter((x) => x.state !== "next"), ...next] : list;
  const past = list.filter((x) => x.state !== "next").map((x) => (x === on ? { ...x, state: over } : x)) as Hand[], ahead = list.filter((x) => x.state === "next");
  if (!is) return [...past, ...ahead];
  return [...past, hand(is), ...(next.length ? next : ahead.slice(ahead.findIndex((x) => x.does === is[1]) + 1))].slice(-MOST);
}

/** The first things of a new business are made side by side (starter.ts). How far each is stands written down; what is done about it this moment is known as long as it goes on here. */
export const firstThings = (parts: Record<string, string>, live: Hand[]): Hand[] =>
  Object.entries({ site: STEP.site, google: STEP["google-kit"], customers: STEP.launch }).map(([lane, step]) => ({
    ...(live.find((x) => x.lane === lane) ?? hand(step)), state: parts[lane] === "running" ? "working" : parts[lane] === "done" ? "done" : "failed",
  }));

/** A logo goes from hand to hand (logo/job.ts): the copywriter, the art director, the designer, twice under the art director's eyes, and the copywriter again. A change is the designer's. */
const LOGO: readonly (readonly [job: string, stage: string])[] = [["copywriter", "words"], ["creative", "direction"], ["designer", "drawing"], ["creative", "eyes"], ["designer", "again"], ["creative", "signing"], ["designer", "finish"], ["copywriter", "telling"]];
export function onLogo(stage: string, change = false): Hand[] {
  const way = change ? LOGO.filter(([, s]) => s === "drawing") : LOGO, known = way.findIndex(([, s]) => s === stage), at = known >= 0 ? known : !stage || stage === "waiting" ? 0 : way.findIndex(([, s]) => s === "drawing");
  const does = (s: string) => `logo.stage.${s}` as MessageKey;
  return way.map(([job, s], i) => (i === at ? hand([stage === "trying" ? "quality" : job, does(stage || "waiting")]) : hand([job, does(s)], i < at ? "done" : "next")));
}
/** A film is our director's from its idea to its last frame; the designer is at the pictures, and others go over it with fresh eyes (reel/job.ts). */
export const onFilm = (stage: string): Hand[] => [hand([stage === "trying" || stage === "eyes" ? "quality" : stage === "pictures" ? "designer" : "creative", `film.stage.${stage || "waiting"}` as MessageKey])];
/** A post or a story goes from the copywriter to the designer, and someone else sees it first (poster/job.ts). A change is the designer's. */
export function onPoster(stage: string, change = false): Hand[] {
  const does = (s: string) => `poster.stage.${s}` as MessageKey, now = stage || "waiting";
  if (change) return [hand([now === "trying" ? "quality" : "designer", does(now)])];
  const way: Step[] = [["copywriter", does("words")], ["designer", does("building")], ["quality", does("eyes")], ["designer", does("again")]], at = now === "waiting" || now === "words" ? 0 : now === "eyes" ? 2 : now === "again" ? 3 : 1;
  return way.map((s, i) => (i === at ? hand([now === "trying" ? "quality" : s[0], does(now)]) : hand(s, i < at ? "done" : "next")));
}
/** A whole site is our designer's from its idea to its last correction; others try every button and look at it with fresh eyes (atelier/job.ts). */
export const onSite = (stage: string): Hand[] => [hand([stage === "trying" || stage === "eyes" ? "quality" : "designer", `sitePage.stage.${stage || "waiting"}` as MessageKey])];
