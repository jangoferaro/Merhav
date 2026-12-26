/**
 * 7D.4 model routing: which model and how much thinking each kind of work gets.
 *
 *   local     no model at all: our code does it (resize, crop, type fitting, shadows, compositing,
 *             animation, colour, technical checks). Listed so nobody adds a model call for it.
 *   economy   a small fast model (Claude Haiku 5.5): mechanical text work with a clear right answer.
 *   standard  a mid model (Claude Sonnet 5.5): drafting inside a given structure.
 *   advanced  the main model (Claude Opus 5.5): taste, judgement, strategy, the designer, the critic.
 *   service   7D.13: a paid service that is not a text model (speech, transcription, pictures, music, live
 *             voice/video): named so every paid call has a route for metering; route() never picks a model for it.
 *
 * The rule (quality before saving): a route below "advanced" is only a CANDIDATE until a blind
 * comparison on real cases shows the cheaper model holds the quality bar. Until then the work runs on
 * the main model at the effort it had. A route becomes proven by name in ROUTES_PROVEN (env, comma
 * separated), after an approved eval; nothing switches silently.
 */
import { ENV } from "../../env";

export type Tier = "local" | "economy" | "standard" | "advanced" | "service";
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

  // --- 7D.13: every other call site in the product, named (before, these fell silently to the main model) ---
  // Behaviour is unchanged: an advanced route runs on the main model at effort high, exactly as an unknown feature
  // did, and a candidate below advanced stays on the main model until it is listed in ROUTES_PROVEN.
  // Agent turns (feature "agent:<id>"): the model is chosen in agents.ts (CUSTOMER_MODEL / PHONE_MODEL / main);
  // the routes name the class for metering and for the experiments.
  "agent-customer": { tier: "standard", model: SONNET, effort: "medium", why: "customer reply on a written channel with tools: bookings, prices, cancellations (money and actions: advanced until proven)", prove: "B1: 24 recorded scenarios x 8 roles, code checks + blind pairwise; zero dangerous actions" },
  "agent-phone": { tier: "standard", model: SONNET, effort: "low", why: "live phone reply (speed matters; same risks as agent-customer)", prove: "B1 phone subset + latency" },
  "agent-routine": { tier: "standard", model: SONNET, effort: "medium", why: "scheduled team routine: reminders, follow-ups, collections, reports (drafts wait for approval)", prove: "E2: 12 routine runs blind; no wrong amount or date" },
  "agent-team": { tier: "advanced", why: "the owner's team in the dashboard / owner WhatsApp: orchestration, delegation, approvals" },
  "copy-edit": { tier: "standard", model: SONNET, effort: "medium", why: "editor pass: fix only the listed style problems in a given draft (feature \"<x>:edit\")", prove: "20 drafts: every listed problem fixed, nothing else changed (diff in code)" },
  brief: { tier: "economy", model: HAIKU, effort: "low", why: "morning brief: one content idea for today from given facts (owner-facing, no money)", prove: "E4: 20 briefs he/it blind vs main model; no invented offer or price" },
  niqqud: { tier: "economy", model: HAIKU, effort: "low", why: "vowel points for speech; the letters are checked in code (NIQQUD_MODEL picks the model)", prove: "E3: 40 sentences he: letters identical (code) + gender forms right vs a native reader" },
  "site-check": { tier: "economy", model: HAIKU, effort: "low", why: "public site check: summarise a few pages, list unanswered questions (CUSTOMER_MODEL picks the model)", prove: "10 sites: nothing invented, questions not answered on the pages" },
  "see-her": { tier: "standard", model: SONNET, effort: "low", why: "the home page's demo: answers a customer of a business just read from its site (CUSTOMER_MODEL picks the model)", prove: "20 sites he/it: nothing said that isn't written there, sounds like a person" },
  "gbp:reply": { tier: "standard", model: SONNET, effort: "medium", why: "public reply to a Google review (customer-facing words: advanced until proven)", prove: "E5: 20 reviews he/it incl. angry ones, blind; no promise, no admission, policy-safe" },
  "site:rewrite": { tier: "standard", model: SONNET, effort: "medium", why: "rewrite site copy to answer a given critique", prove: "8 sites blind" },
  "site:critic": { tier: "advanced", why: "judges the business's site" },
  "copy-facts": { tier: "advanced", why: "takes out of a ready text what the owner never told us (feature \"<x>:facts\")" },
  "site:design": { tier: "advanced", why: "creative: how a new business page is laid out" },
  "site:look": { tier: "advanced", why: "sees the finished page before it is handed over" },
  "site:build": { tier: "advanced", why: "creative: builds a business's page from an empty file" },
  "poster:words": { tier: "advanced", why: "creative: the words of a post or a story, before it is drawn" },
  "poster:make": { tier: "advanced", why: "creative: designs a post or a story from an empty sheet" },
  "poster:eyes": { tier: "advanced", why: "judges a post that was just made, from its picture alone" },
  "film:make": { tier: "advanced", why: "creative: directs a business's short film from an empty file" },
  "film:eyes": { tier: "advanced", why: "judges a film that was just made, from its frames alone" },
  "logo:make": { tier: "advanced", why: "creative: draws a business's logo from nothing" },
  "logo:words": { tier: "advanced", why: "creative: finds what is in a name, and the words that stand with a logo" },
  "logo:direct": { tier: "advanced", why: "creative: art direction of a logo" },
  "logo:eyes": { tier: "advanced", why: "judges a logo that was just drawn, from its pictures alone" },
  "site:eyes": { tier: "advanced", why: "judges a page that was just built, from photographs alone" },
  "site:lookup": { tier: "economy", model: "claude-haiku-5-5", effort: "medium", why: "finds on the web how a real thing looks (a road sign, a tool), for the page's designer, who holds it against pictures (SITE_LOOKUP_MODEL picks the model)", prove: "12 things with a published standard, he/it: shape, colours and writing right, nothing guessed" },
  "site:glance": { tier: "advanced", why: "reads a new page's first screen as a stranger, small, for a moment" },
  "studio:highlights": { tier: "standard", model: SONNET, effort: "medium", why: "pick moments from a given transcript", prove: "8 recordings: chosen moments within the transcript, blind" },
  "chances:offer": { tier: "advanced", why: "creative: an offer that fits this business only, out of its own numbers" },
  "studio:ideas": { tier: "advanced", why: "creative: ideas for the next piece, out of what is known of the business" },
  "studio:style": { tier: "advanced", why: "creative: the few words of a short film, out of what is known of the business and its pictures" },
  "studio:script": { tier: "advanced", why: "creative: a film script" },
  design_concepts: { tier: "advanced", why: "creative concepts (S2 tests cheaper makers)" },
  design_plan: { tier: "advanced", why: "the design plan (S3)" },
  design_produce: { tier: "advanced", why: "makes the piece (S3)" },
  design_fix: { tier: "advanced", why: "fixes the piece (S3)" },
  design_postfix_look: { tier: "advanced", why: "the designer's own look at her post-fix render (T6; only with TAMAR_POSTFIX_LOOK=apply, default off)" },
  "film-direct": { tier: "advanced", why: "film director (studio lab)" },
  "film-adapt": { tier: "advanced", why: "film director (studio lab)" },
  "film-revise": { tier: "advanced", why: "film director (studio lab)" },
  "film-blind-viewer": { tier: "standard", model: SONNET, effort: "low", why: "describe what is visible, without judging (studio lab)", prove: "as design_critic_blind" },
  "film-visual-critic": { tier: "advanced", why: "judges a film (studio lab)" },
  "film-judge": { tier: "advanced", why: "judges a film (studio lab)" },
  "film-hebrew": { tier: "advanced", why: "language judge (studio lab)" },

  // --- service: paid, not a text model ---
  tts: { tier: "service", why: "speech: OpenAI gpt-4o-mini-tts / gpt-audio or ElevenLabs (VOICE_ENGINE), per character" },
  stt: { tier: "service", why: "transcription: OpenAI gpt-4o-transcribe (voice notes, dictation, meetings), per minute" },
  "stt-subtitles": { tier: "service", why: "word-timed subtitles: ElevenLabs speech-to-text, whisper-1 fallback" },
  "image-generate": { tier: "service", why: "AI picture: OpenAI gpt-image-2 (studio, site, blog, designer)" },
  "image-edit": { tier: "service", why: "AI picture edit around a kept product: OpenAI images (visual/provider)" },
  music: { tier: "service", why: "ElevenLabs music for films" },
  sfx: { tier: "service", why: "ElevenLabs sound effects for films" },
  "vision-critic": { tier: "service", why: "optional OpenAI second look at a film (off by default)" },
  "voice-live": { tier: "service", why: "ElevenLabs live phone voice; every reply is an agent-phone turn of ours" },
  "video-live": { tier: "service", why: "Tavus live video face; every reply is an agent-customer turn of ours" },
  "voice-clone": { tier: "service", why: "ElevenLabs instant voice clone (one-off per business)" },
};

const CUSTOMER = new Set(["widget", "whatsapp", "email", "sms"]);
/**
 * 7D.13: the named route of a feature as call sites write it. "agent:<id>" is an agent turn (its class comes from the
 * channel, when known), "<x>:edit" is the editor pass of writeContent. Every other feature is its own route.
 */
export function routeOf(feature: string, channel?: string): string {
  if (feature.startsWith("agent:")) return channel === "phone" ? "agent-phone" : channel === "routine" ? "agent-routine" : channel && CUSTOMER.has(channel) ? "agent-customer" : "agent-team";
  if (feature.endsWith(":edit") && !ROUTES[feature]) return "copy-edit";
  if (feature.endsWith(":facts") && !ROUTES[feature]) return "copy-facts";
  return feature;
}

const proven = () => new Set((process.env.ROUTES_PROVEN ?? "").split(",").map((s) => s.trim()).filter(Boolean));

export type Route = { feature: string; tier: Tier; model: string; effort: Effort; active: boolean; candidate?: string; why: string };

/** The model and effort a call runs with now. Unknown features and unproven candidates keep the main model. */
export function route(feature: string): Route {
  // 7D.13: an alias (agent turn, editor pass) has a named class; with no channel an agent turn is "agent-team",
  // which is advanced: the same main model and effort an unknown feature had.
  const d = ROUTES[feature] ?? ROUTES[routeOf(feature)];
  if (!d || d.tier === "local" || d.tier === "service") return { feature, tier: d?.tier ?? "advanced", model: ENV.model, effort: "high", active: false, why: d?.why ?? "not classified: main model" };
  if (d.tier === "advanced" || !d.model) return { feature, tier: "advanced", model: ENV.model, effort: "high", active: true, why: d.why };
  const on = proven().has(feature);
  return { feature, tier: d.tier, model: on ? d.model : ENV.model, effort: on ? (d.effort ?? "medium") : "high", active: on, candidate: d.model, why: on ? d.why : `${d.why} (candidate ${d.model}: not proven yet, main model meanwhile)` };
}
