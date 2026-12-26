/**
 * 7D.13 E: every paid model or AI-service call site in the product, with its route and its class.
 *
 * Class (by complexity and risk, decided here, not by price):
 *   code      no model: our code does it (listed in ROUTES as "local").
 *   cheap     mechanical work with a clear right answer and no customer-facing words, money, legal or judgement
 *             (or a code check that catches the failure). May run on a small model once its route is proven.
 *   advanced  customer-facing words, money, actions, legal, taste or judgement. Stays on the main model unless a
 *             blind comparison proves a cheaper one (then the route's candidate is listed in ROUTES_PROVEN).
 *
 * A row's route is a key of ROUTES (routing.ts). server/callSites.test.ts scans the code: every `feature: "..."`
 * literal, every paid host and every direct messages.create/parse has a row here, and every row's route exists.
 * Nothing here changes which model runs.
 */
import { ROUTES } from "./routing";

export type Kind = "structured" | "agent-loop" | "text" | "tts" | "stt" | "image" | "music" | "sfx" | "vision" | "voice-live" | "video-live" | "voice-clone" | "video-gen";
export type Risk = "customer-words" | "money" | "actions" | "legal" | "judgement" | "public";
export type Class = "code" | "cheap" | "advanced";
export type Site = {
  /** Route name (a key of ROUTES). */
  route: string;
  /** The `feature` string(s) the call writes, when it differs from the route. */
  features?: string[];
  file: string;
  provider: "anthropic" | "openai" | "elevenlabs" | "tavus" | "local";
  kind: Kind;
  what: string;
  risk: Risk[];
  class: Class;
  /** How the call reaches the money records: budgeted = reserve/settle in budget_ledger; usage = a usage row. */
  metered: ("budgeted" | "usage" | "ledger-image" | "none")[];
};

const S = (route: string, file: string, provider: Site["provider"], kind: Kind, what: string, risk: Risk[], cls: Class, metered: Site["metered"], features?: string[]): Site => ({ route, file, provider, kind, what, risk, class: cls, metered, ...(features ? { features } : {}) });
const BU: Site["metered"] = ["budgeted", "usage"];

export const SITES: Site[] = [
  // --- agent turns (runToolLoop): the bulk of the volume ---
  S("agent-customer", "server/modules/agents.ts", "anthropic", "agent-loop", "customer reply: widget, WhatsApp, e-mail (frontdesk, booking, leads, service, knowledge)", ["customer-words", "money", "actions"], "advanced", BU, ["agent:<id>"]),
  S("agent-phone", "server/modules/agents.ts", "anthropic", "agent-loop", "live phone reply (also the reply behind ElevenLabs live voice and Tavus video)", ["customer-words", "money", "actions"], "advanced", BU, ["agent:<id>"]),
  S("agent-routine", "server/scheduler.ts", "anthropic", "agent-loop", "scheduled routine: reminders, follow-ups, collections, weekly brief/report/content plan", ["customer-words", "money"], "advanced", BU, ["agent:<id>"]),
  S("agent-team", "server/modules/agents.ts", "anthropic", "agent-loop", "owner/team chat, delegation inside the team, the designer", ["actions", "judgement"], "advanced", BU, ["agent:<id>"]),
  S("brain", "server/routes/brain.ts", "anthropic", "agent-loop", "business brain answers", ["judgement"], "advanced", BU),
  S("errand", "server/modules/errands.ts", "anthropic", "agent-loop", "personal assistant phone errand + its script", ["customer-words", "actions"], "advanced", BU),
  // --- single structured calls ---
  S("app_builder", "server/modules/apps.ts", "anthropic", "structured", "writes a working app", ["judgement"], "advanced", BU),
  S("team_builder", "server/routes/agents.ts", "anthropic", "structured", "designs the team", ["judgement"], "advanced", BU),
  S("blog", "server/modules/blog.ts", "anthropic", "structured", "blog article from topic + facts", ["public"], "advanced", BU),
  S("copy-edit", "server/writing.ts", "anthropic", "structured", "editor pass: fix the listed style problems only", [], "cheap", BU, ["<feature>:edit"]),
  S("copy-facts", "server/modules/facts.ts", "anthropic", "structured", "takes out of a new business's ready text what the owner never told us (only when something was found)", ["public"], "advanced", BU, ["<feature>:facts"]),
  S("brand", "server/modules/brandkit.ts", "anthropic", "structured", "brand identity", ["judgement"], "advanced", BU),
  S("brief", "server/modules/brief.ts", "anthropic", "structured", "morning brief: one content idea for the day (owner-facing)", [], "cheap", BU),
  S("broadcast-draft", "server/modules/broadcast.ts", "anthropic", "structured", "broadcast message draft (owner approves)", ["customer-words"], "advanced", BU),
  S("carousel", "server/modules/carousel.ts", "anthropic", "structured", "carousel slide texts", ["public"], "advanced", BU),
  S("design_critic_blind", "server/modules/design/blindCritic.ts", "anthropic", "structured", "blind description of a render", [], "cheap", BU),
  S("design_critic_judge", "server/modules/design/blindCritic.ts", "anthropic", "structured", "art judgement", ["judgement"], "advanced", BU),
  S("design_concepts", "server/modules/design/concepts.ts", "anthropic", "structured", "ad concepts", ["judgement", "public"], "advanced", BU),
  S("design_plan", "server/modules/design/pipeline.ts", "anthropic", "structured", "ad plan", ["judgement"], "advanced", BU),
  S("design_produce", "server/modules/design/pipeline.ts", "anthropic", "structured", "ad layer document", ["judgement", "public"], "advanced", BU),
  S("design_fix", "server/modules/design/pipeline.ts", "anthropic", "structured", "ad fix", ["judgement", "public"], "advanced", BU),
  S("design_postfix_look", "server/profession/design/postfix.ts", "anthropic", "structured", "the designer's look at her post-fix render (TAMAR_POSTFIX_LOOK, default off)", ["judgement"], "advanced", BU),
  S("eval", "server/modules/evaljudge.ts", "anthropic", "structured", "eval judge", ["judgement"], "advanced", BU),
  S("gbp:reply", "server/modules/gbp.ts", "anthropic", "structured", "public reply to a Google review", ["customer-words", "public", "legal"], "advanced", BU),
  S("google-kit", "server/modules/googleKit.ts", "anthropic", "structured", "Google listing texts from known facts", ["public"], "advanced", BU),
  S("launch", "server/modules/launch.ts", "anthropic", "structured", "launch plan", ["judgement"], "advanced", BU),
  S("meeting-summary", "server/modules/meeting.ts", "anthropic", "structured", "summary of a meeting transcript", [], "cheap", BU),
  S("onboarding", "server/modules/onboarding.ts", "anthropic", "structured", "first impression, plan from the owner's answers", ["judgement"], "advanced", BU),
  S("placeholders", "server/modules/profile.ts", "anthropic", "structured", "fill known fields into templates", [], "cheap", BU),
  S("profile_compile", "server/modules/profile.ts", "anthropic", "structured", "business profile every agent reads (prices, hours)", ["money", "judgement"], "advanced", BU),
  S("profile-talk", "server/modules/profileTalk.ts", "anthropic", "structured", "profile conversation with the owner", ["money"], "advanced", BU),
  S("recording", "server/modules/recording.ts", "anthropic", "structured", "write-up of a recording", [], "cheap", BU),
  S("site", "server/modules/site.ts", "anthropic", "structured", "the business's site", ["public", "judgement"], "advanced", BU),
  S("site:critic", "server/modules/site.ts", "anthropic", "structured", "judges the site", ["judgement"], "advanced", BU),
  S("site:design", "server/modules/siteDesign.ts", "anthropic", "structured", "how a new business page is laid out, and the message its visitors send", ["public", "judgement"], "advanced", BU),
  S("site:build", "server/modules/atelier/job.ts", "anthropic", "agent-loop", "our designer builds a business's page from an empty file", ["public", "judgement"], "advanced", BU),
  S("chances:offer", "server/modules/chances.ts", "anthropic", "structured", "one offer a week, out of the business's own numbers and calendar", ["customer-words", "judgement"], "advanced", BU),
  S("studio:ideas", "server/modules/studio/ideas.ts", "anthropic", "structured", "ideas for the next post, story or short film, when the owner asks for some", ["customer-words", "judgement"], "advanced", BU),
  S("poster:words", "server/modules/poster/words.ts", "anthropic", "structured", "the copywriter finds the words of a post or a story, several ways", ["public", "judgement"], "advanced", BU),
  S("poster:make", "server/modules/poster/job.ts", "anthropic", "agent-loop", "our designer makes a post or a story from an empty sheet", ["public", "judgement"], "advanced", BU),
  S("poster:eyes", "server/modules/poster/job.ts", "anthropic", "structured", "someone who never saw the piece says what they see, before the owner does", ["judgement"], "advanced", BU),
  S("studio:style", "server/modules/styles/make.ts", "anthropic", "structured", "the few words of a short film in the style the owner chose, with their pictures in sight", ["customer-words", "judgement", "public"], "advanced", BU),
  S("film:make", "server/modules/reel/job.ts", "anthropic", "agent-loop", "our director makes a short film from an empty file", ["public", "judgement"], "advanced", BU),
  S("film:eyes", "server/modules/reel/job.ts", "anthropic", "structured", "someone who never saw the film says what they see, before the owner does", ["judgement"], "advanced", BU),
  S("logo:make", "server/modules/logo/job.ts", "anthropic", "agent-loop", "our designer draws a business's logo from nothing", ["public", "judgement"], "advanced", BU),
  S("logo:words", "server/modules/logo/crew.ts", "anthropic", "structured", "our copywriter reads the name before a logo is drawn, and writes what the owner reads beside it", ["public", "judgement"], "advanced", BU),
  S("logo:direct", "server/modules/logo/crew.ts", "anthropic", "structured", "our art director says which three ways a logo could go", ["public", "judgement"], "advanced", BU),
  S("logo:eyes", "server/modules/logo/job.ts", "anthropic", "structured", "someone who never saw the logo says what they see in it, before the owner does", ["judgement"], "advanced", BU),
  S("site:eyes", "server/modules/atelier/job.ts", "anthropic", "structured", "someone who never saw the page says what they see, before the owner does", ["judgement"], "advanced", BU),
  S("site:glance", "server/modules/atelier/glance.ts", "anthropic", "structured", "a stranger reads the phone's first screen of a new page for a moment", ["judgement"], "advanced", BU),
  S("site:lookup", "server/modules/atelier/lookUp.ts", "anthropic", "agent-loop", "how a real thing looks, found on the web for the page's designer", [], "cheap", BU),
  S("site:look", "server/modules/siteInspect.ts", "anthropic", "structured", "one look at a new page before it is handed over", ["judgement"], "advanced", BU),
  S("site:rewrite", "server/modules/site.ts", "anthropic", "structured", "rewrites site copy to a given critique", ["public"], "advanced", BU),
  S("site-import", "server/modules/siteImport.ts", "anthropic", "structured", "structure an existing site's text", [], "cheap", BU),
  S("site-translate", "server/modules/siteLanguages.ts", "anthropic", "structured", "translate site copy", ["public"], "cheap", BU),
  S("creative-brief", "server/modules/studio/brief.ts", "anthropic", "structured", "creative brief", ["judgement"], "advanced", BU),
  S("chat-film", "server/modules/studio/chatFilm.ts", "anthropic", "structured", "chat film script", ["judgement", "public"], "advanced", BU),
  S("film-review", "server/modules/studio/chatFilm.ts", "anthropic", "structured", "watches and judges a film (also wordFilm.ts)", ["judgement"], "advanced", BU),
  S("word-film", "server/modules/studio/wordFilm.ts", "anthropic", "structured", "word film script", ["judgement", "public"], "advanced", BU),
  S("studio", "server/modules/studio/index.ts", "anthropic", "structured", "studio post texts", ["public"], "advanced", BU),
  S("studio:highlights", "server/modules/studio/clips.ts", "anthropic", "structured", "pick moments from a transcript", [], "cheap", BU),
  S("studio:script", "server/modules/studio/clips.ts", "anthropic", "structured", "clip script", ["judgement", "public"], "advanced", BU),
  S("scene-choice", "server/modules/studio/sceneChoice.ts", "anthropic", "structured", "creative choice", ["judgement"], "advanced", BU),
  S("scene-copy", "server/modules/studio/producer.ts", "anthropic", "structured", "on-screen words for chosen scenes", ["public"], "advanced", BU),
  S("film-direct", "server/modules/studio/director/director.ts", "anthropic", "structured", "film director (lab; no product caller)", ["judgement"], "advanced", BU, ["film-direct", "film-adapt", "film-revise"]),
  S("film-blind-viewer", "server/modules/studio/director/gate.ts", "anthropic", "structured", "film blind viewer (lab)", [], "cheap", BU),
  S("film-judge", "server/modules/studio/director/gate.ts", "anthropic", "structured", "film judges (lab)", ["judgement"], "advanced", BU, ["film-visual-critic", "film-judge", "film-hebrew"]),
  S("twin-script", "server/modules/twin.ts", "anthropic", "structured", "script in the owner's voice", ["customer-words", "public"], "advanced", BU),
  S("wa-tighten", "server/modules/tighten.ts", "anthropic", "structured", "shorten a long reply to the OWNER on WhatsApp (meaning given; the original goes out on failure)", [], "cheap", BU),
  S("pdf", "server/llm.ts", "anthropic", "text", "transcribe a PDF (owner docs, brain)", [], "cheap", BU),
  // --- direct SDK calls outside budgeted(): usage row only, no reservation ---
  S("niqqud", "server/modules/niqqud.ts", "anthropic", "text", "Hebrew vowel points before speech (letters checked in code)", [], "cheap", ["usage"]),
  S("site-check", "server/modules/siteCheck.ts", "anthropic", "structured", "public site check (no workspace: '_public')", ["public"], "cheap", ["usage"]),
  S("see-her", "server/modules/seeHer.ts", "anthropic", "text", "the home page's demo: she answers a customer of the visitor's business (no workspace: '_public'; a daily ceiling in dollars)", ["public", "customer-words"], "advanced", ["usage"]),
  // --- paid services, not text models ---
  S("tts", "server/modules/tts.ts", "openai", "tts", "voice answers (OpenAI TTS / gpt-audio / ElevenLabs); usage row, estimated from characters", ["customer-words"], "advanced", ["usage"]),
  S("stt", "server/modules/transcribe.ts", "openai", "stt", "voice notes, dictation, meetings; usage row, estimated from minutes", [], "cheap", ["usage"]),
  S("stt-subtitles", "server/modules/studio/clips.ts", "elevenlabs", "stt", "word-timed subtitles (whisper-1 fallback)", [], "cheap", ["none"]),
  S("image-generate", "server/modules/studio/imagegen.ts", "openai", "image", "AI picture (studio, site, blog); usage row, estimated per picture", ["public"], "advanced", ["usage"]),
  S("image-edit", "server/modules/visual/provider.ts", "openai", "image", "AI picture/edit for the designer (budgeted as kind image)", ["public"], "advanced", ["ledger-image"]),
  S("music", "server/modules/studio/music.ts", "elevenlabs", "music", "film music", ["public"], "advanced", ["none"]),
  S("sfx", "server/modules/studio/sfx.ts", "elevenlabs", "sfx", "film sound effects (also director/sound.ts)", [], "cheap", ["none"]),
  S("vision-critic", "server/modules/studio/visionCritic.ts", "openai", "vision", "optional second look (off by default)", ["judgement"], "advanced", ["none"]),
  S("voice-live", "server/modules/realtime.ts", "elevenlabs", "voice-live", "live phone voice (replies are agent-phone turns)", ["customer-words"], "advanced", ["none"]),
  S("video-live", "server/modules/videoAgent.ts", "tavus", "video-live", "live video face (replies are agent-customer turns)", ["customer-words"], "advanced", ["none"]),
  S("video-live", "server/modules/twin.ts", "tavus", "video-gen", "owner's video twin (add-on, not ready)", ["customer-words", "public"], "advanced", ["none"]),
  S("voice-clone", "server/modules/voiceClone.ts", "elevenlabs", "voice-clone", "owner's voice clone (one-off)", ["legal"], "advanced", ["none"]),
];

/** The code-only work (no model), from ROUTES. */
export const CODE_ROUTES = Object.entries(ROUTES).filter(([, d]) => d.tier === "local").map(([k]) => k);

export function inventory() {
  const count = (f: (s: Site) => boolean) => SITES.filter(f).length;
  const routes = new Set(SITES.map((s) => s.route));
  return {
    sites: SITES.length,
    routes: routes.size,
    code: CODE_ROUTES.length,
    cheap: count((s) => s.class === "cheap"),
    advanced: count((s) => s.class === "advanced"),
    modelSites: count((s) => s.provider === "anthropic"),
    serviceSites: count((s) => s.provider !== "anthropic"),
    /** Advanced by risk, with a cheaper candidate waiting for proof. */
    candidates: [...routes].filter((r) => ROUTES[r]?.model).length,
    unmetered: SITES.filter((s) => s.metered.includes("none")).map((s) => s.route),
    unbudgeted: SITES.filter((s) => s.metered.length === 1 && s.metered[0] === "usage").map((s) => s.route),
  };
}
