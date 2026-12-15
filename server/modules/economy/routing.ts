/**
 * 7D.4 model routing: which model and how much thinking each kind of work gets.
 *
 *   local     no model at all: our code does it (resize, crop, type fitting, shadows, compositing,
 *             animation, colour, technical checks). Listed so nobody adds a model call for it.
 *   economy   a small fast model (Claude Haiku 5.5): mechanical text work with a clear right answer.
 *   standard  a mid model (Claude Sonnet 5.5): drafting inside a given structure.
 *   advanced  the main model (Claude Opus 5.5): taste, judgement, strategy, the designer, the critic.
 *
 * The rule (quality before saving): a route below "advanced" is only a CANDIDATE until a blind
 * comparison on real cases shows the cheaper model holds the quality bar. Until then the work runs on
 * the main model at the effort it had. A route becomes proven by name in ROUTES_PROVEN (env, comma
 * separated), after an approved eval; nothing switches silently.
 */
import { ENV } from "../../env";

export type Tier = "local" | "economy" | "standard" | "advanced";
export type Effort = "low" | "medium" | "high";
export type RouteDef = { tier: Tier; model?: string; effort?: Effort; why: string; prove?: string };

const HAIKU = "claude-haiku-5-5";
const SONNET = "claude-sonnet-5-5";

export const ROUTES: Record<string, RouteDef> = {
  // --- local: never a model call ---
  "resize-crop-format": { tier: "local", why: "sharp: resize, smart crop, formats" },
  "typography-fit": { tier: "local", why: "browser measures the real font and fits the size" },
  "shadow-reflection-compose": { tier: "local", why: "the layer engine draws shadows, reflections, blends and masks" },
  "animation": { tier: "local", why: "the motion engine moves the layers; no generated video" },
  "colour-correction": { tier: "local", why: "sharp operations, reproducible" },
  "technical-check": { tier: "local", why: "overflow, contrast, RTL, safe zones, prices, product preservation are measured in code" },
  "background-removal": { tier: "local", why: "plain backgrounds now; a local CPU model for busy ones (awaiting install)" },

  // --- economy candidates ---
  "wa-tighten": { tier: "economy", model: HAIKU, effort: "low", why: "shorten a written reply for WhatsApp; meaning given", prove: "20 replies he/it, blind: meaning kept, tone kept" },
  "site-translate": { tier: "economy", model: HAIKU, effort: "medium", why: "translate site copy; source given", prove: "10 pages he↔it/en checked by a native reader" },
  placeholders: { tier: "economy", model: HAIKU, effort: "low", why: "fill known fields into templates", prove: "unit cases: exact fields" },
  pdf: { tier: "economy", model: HAIKU, effort: "low", why: "transcribe a document as text", prove: "10 PDFs he/it: character error rate vs the main model" },

  // --- standard candidates ---
  blog: { tier: "standard", model: SONNET, effort: "medium", why: "article from a given topic and facts", prove: "8 posts blind vs main model, editor's style check" },
  "broadcast-draft": { tier: "standard", model: SONNET, effort: "medium", why: "short message from given facts", prove: "12 drafts blind" },
  carousel: { tier: "standard", model: SONNET, effort: "medium", why: "slide texts inside a set structure", prove: "8 carousels blind" },
  "meeting-summary": { tier: "standard", model: SONNET, effort: "medium", why: "summary of a given transcript", prove: "8 transcripts: facts recalled, nothing invented" },
  recording: { tier: "standard", model: SONNET, effort: "medium", why: "write-up of a recording", prove: "as meeting-summary" },
  "scene-copy": { tier: "standard", model: SONNET, effort: "medium", why: "on-screen words for scenes already chosen", prove: "8 films blind, Hebrew review" },
  "site-import": { tier: "standard", model: SONNET, effort: "medium", why: "structure an existing site's text", prove: "10 sites: fields right" },
  "google-kit": { tier: "standard", model: SONNET, effort: "medium", why: "listing texts from known facts", prove: "10 listings" },
  design_critic_blind: { tier: "standard", model: SONNET, effort: "medium", why: "describe what is visible, without judging", prove: "30 rendered pieces he/it: words read exactly, same problems seen as the main model" },
  errand: { tier: "standard", model: SONNET, effort: "medium", why: "phone errand script and follow-up", prove: "20 errands simulated: task done, no invented facts" },

  // --- advanced: taste, judgement, strategy ---
  design_critic_judge: { tier: "advanced", why: "art judgement with evidence" },
  "creative-brief": { tier: "advanced", why: "the idea everything else follows" },
  brand: { tier: "advanced", why: "identity: name, type, colour" },
  brain: { tier: "advanced", why: "the business's knowledge and answers" },
  onboarding: { tier: "advanced", why: "first impression, understands the business" },
  profile_compile: { tier: "advanced", why: "builds the business profile every agent reads" },
  "profile-talk": { tier: "advanced", why: "conversation with the owner" },
  "scene-choice": { tier: "advanced", why: "creative choice" },
  "film-review": { tier: "advanced", why: "watches and judges a film" },
  "chat-film": { tier: "advanced", why: "creative" },
  "word-film": { tier: "advanced", why: "creative" },
  "twin-script": { tier: "advanced", why: "the owner's voice" },
  app_builder: { tier: "advanced", why: "writes working apps" },
  team_builder: { tier: "advanced", why: "designs the team" },
  site: { tier: "advanced", why: "the business's site" },
  launch: { tier: "advanced", why: "launch plan" },
  studio: { tier: "advanced", why: "creative" },
  eval: { tier: "advanced", why: "the judge must be at least as strong as what it judges" },
};

const proven = () => new Set((process.env.ROUTES_PROVEN ?? "").split(",").map((s) => s.trim()).filter(Boolean));

export type Route = { feature: string; tier: Tier; model: string; effort: Effort; active: boolean; candidate?: string; why: string };

/** The model and effort a call runs with now. Unknown features and unproven candidates keep the main model. */
export function route(feature: string): Route {
  const d = ROUTES[feature];
  if (!d || d.tier === "local") return { feature, tier: d?.tier ?? "advanced", model: ENV.model, effort: "high", active: false, why: d?.why ?? "not classified: main model" };
  if (d.tier === "advanced" || !d.model) return { feature, tier: "advanced", model: ENV.model, effort: "high", active: true, why: d.why };
  const on = proven().has(feature);
  return { feature, tier: d.tier, model: on ? d.model : ENV.model, effort: on ? (d.effort ?? "medium") : "high", active: on, candidate: d.model, why: on ? d.why : `${d.why} (candidate ${d.model}: not proven yet, main model meanwhile)` };
}
