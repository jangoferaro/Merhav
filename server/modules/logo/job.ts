/**
 * A logo at work, in the background, by several hands. The copywriter reads the name and the art director says where it could
 * go (crew.ts); the designer draws three directions (method.ts, tools.ts); fresh eyes that know nothing of the plan say what
 * stands there, and the designer goes over it, twice; the copywriter writes what the owner reads. What code can
 * measure it measures (check.ts). Written down after every tool (store.ts), so a restart goes on from there; held by a
 * purse of its own, like a page and a film. The owner chooses, asks for a change, or goes back to what they had.
 */
import { z } from "zod";
import { apart } from "../../atWork";
import { db, logActivity, now } from "../../db";
import { ENV } from "../../env";
import { UserError } from "../../errors";
import { generateStructured, isBudgetStop } from "../../llm";
import { wsText } from "../../locale";
import { mailConfigured, sendMail } from "../../mailer";
import { assertAi, workspacePlan } from "../../plans";
import { lettersIn, wordsFor } from "../../../shared/initials";
import { initialsOf, marketFonts, type BrandKit } from "../../../shared/brandkit";
import { lookInks, paletteOfLogo, shapeSvg, tileSvg, type LogoRoom } from "../../../shared/logo";
import { givenNote } from "../../../shared/profile";
import { thinking } from "../atelier/brain";
import type { Fault } from "../atelier/browser";
import { inTurn } from "../atelier/job";
import { lookUp } from "../atelier/lookUp";
import { factsOf, ourOwn, toldOf } from "../atelier/store";
import { conversation } from "../atelier/talk";
import { saysFaults, tells } from "../atelier/tools";
import { getBrandKit, guardConcept, saveBrandKit } from "../brandkit";
import { setCap, used, withBudgetScope } from "../economy/budget";
import { ownerEmail, writeToOwner } from "../ownerline";
import { seeOnce } from "../visual/see";
import { askDirector, askTeller, askWriter, ownersThings, saysDirect, saysWords, type Direct, type Words } from "./crew";
import { board, close, sizes, together } from "./look";
import { method } from "./method";
import { getLogo, logosBeingMade, logosOf, MONTH, newLogo, saveLogo, takenElsewhere, workOf, type Direction, type Logo, type LogoStage } from "./store";
import { build, craft, faultsOf, logoTools, type Draft, type LogoDesk } from "./tools";

// ---- Whom it is for, and what it may cost ---------------------------------------------------------------------------

/** Nobody, unless BRAND_LOGO is set. "own": the platform owner's own business. "business": whoever is on Business too. "paying": whoever is on a plan too. Everybody else has the brand screen as it was. */
export function logosOn(ws: string) {
  const to = process.env.BRAND_LOGO ?? "";
  if (!/^(own|paying|business)$/.test(to)) return false;
  const { plan, trial } = workspacePlan(ws);
  return ourOwn(ws) || (!trial && (to === "business" ? plan === "business" : to === "paying" && plan !== "free" && plan !== "personal"));
}
/** What one logo, and one change to it, may cost us in dollars. */
const usd = (key: string, by: number) => Math.min(Number(process.env[key]) || by, Number(process.env.BUDGET_TASK_USD) || Infinity);
const purseOf = (l: Pick<Logo, "from">) => (l.from ? usd("LOGO_CHANGE_USD", 0.8) : usd("LOGO_USD", 2));
/** New ones and changes of one business in 30 days, and what all of them together may cost in a calendar month. */
const NEW = () => Number(process.env.LOGO_MONTH ?? 2), CHANGES = () => Number(process.env.LOGO_CHANGES ?? 4), EVERYBODY = () => Number(process.env.LOGO_ALL_USD ?? 30) || 0;
const taskOf = (l: Pick<Logo, "id">) => `logo:${l.id}`;
const spentByAll = () => {
  const r = db().prepare("SELECT sum(CASE state WHEN 'settled' THEN cost_usd WHEN 'reserved' THEN est_usd ELSE 0 END) AS usd FROM budget_ledger WHERE month = ? AND task LIKE 'logo:%'").get(new Date(now()).toISOString().slice(0, 7)) as { usd: number | null };
  return logosBeingMade().reduce((n, l) => n + Math.max(0, purseOf(l) - used("task", l.ws, { task: taskOf(l) })), r.usd ?? 0);
};
/** How often this business may still ask for one. Tries that failed are ours, up to three of them. */
export function logosLeft(ws: string, change = false) {
  if (!logosOn(ws)) return 0;
  const mine = logosOf(ws).filter((l) => l.created > now() - MONTH && !!l.from === change), fell = mine.filter((l) => l.status === "failed").length;
  if (fell >= 3 || EVERYBODY() - spentByAll() < purseOf({ from: change ? "x" : "" })) return 0;
  return Math.max(0, (change ? CHANGES() : NEW()) - (mine.length - fell));
}
/** What the owner has written about the business; of what they told the team only what speaks of the name itself, for in long talk any letters are met by chance. */
const written = (ws: string, name: string) => {
  const t = toldOf(ws), bare = (x: string) => x.replace(/["״”“׳'.]/g, ""), short = bare(name);
  const said = [
    ...(db().prepare("SELECT text FROM memories WHERE workspace_id = ? ORDER BY id DESC LIMIT 400").all(ws) as { text: string }[]).map((m) => m.text),
    ...(db().prepare("SELECT m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = ? AND c.channel IN ('owner_whatsapp','web') AND c.owner_private = 0 AND m.role = 'user' ORDER BY m.id DESC LIMIT 400").all(ws) as { content: string }[]).map((m) => m.content.slice(0, 4000)),
  ];
  return [t.about, t.more, ...Object.values(t.content.brief ?? {}).map(String), ...t.profile.services.flatMap((s) => [s.name, s.notes]), ...t.profile.faq.flatMap((f) => [f.q, f.a]), t.profile.otherPolicies, getBrandKit(ws).tagline, ...logosOf(ws).map((l) => l.ask),
    ...said.filter((x) => bare(x).includes(short))].filter((x): x is string => !!x);
};
/** What the letters of the name stand for: as the owner said it, or found in what they wrote; `maybe`: too few letters to be sure. */
function standsFor(ws: string, word: string, letters: string[]): { said: string; maybe: string[] } {
  const said = getBrandKit(ws).stands;
  if (said !== undefined) return { said, maybe: [] };
  const found = wordsFor(letters, written(ws, word));
  return { said: found[0]?.sure ? found[0].words.slice(0, 80) : "", maybe: found.map((x) => x.words) };
}
/** For the brief: whoever reads the name is told that it is made of first letters, and what we know of them. */
function lettersNote(ws: string, name: string) {
  const s = lettersIn(name), one = /^[א-ת]{4,6}$/.test(name.trim()) ? wordsFor([...name.trim()], written(ws, name.trim())) : [];
  if (!s) return one.length ? `The letters of the name are the first letters of words the owner wrote elsewhere: "${one[0].words}". See whether the name is made of them.\n` : "";
  const k = standsFor(ws, s.word, s.letters);
  return `The name is made of first letters (${s.letters.join(", ")}). ${k.said ? `They stand for: "${k.said}", in the owner's own words` : k.maybe.length ? `The owner has not said for what. Words of theirs that begin so, perhaps by chance: ${k.maybe.map((x) => `"${x}"`).join("; ")}` : "The owner has not said for what"}.\n`;
}
export const logoRoom = (ws: string): LogoRoom => {
  if (!logosOn(ws)) return { on: false, left: 0, changes: 0, work: null, fell: false, back: "" };
  const all = logosOf(ws), last = all[0], fell = last?.status === "failed", shown = fell ? all.find((l) => l.status === "ready") : last;
  const short = lettersIn(getBrandKit(ws).name || factsOf(ws).name), stands = short ? standsFor(ws, short.word, short.letters) : null;
  return { ...(stands?.said ? { stands: stands.said } : {}), on: true, left: logosLeft(ws), changes: logosLeft(ws, true), work: shown ? workOf(shown) : null, fell, back: all.find((l) => l.chosen >= 0 && l.before)?.id ?? "" };
};

// ---- The desk --------------------------------------------------------------------------------------------------------

const STAGE: Record<string, LogoStage> = { plan: "idea", look_up: "search", see_what_they_have: "idea", see_letters: "letters", letter_outlines: "letters", draw_mark: "drawing", draw_name: "drawing", edit_drawing: "drawing", set_colours: "colours", look: "looking", ask_a_stranger: "looking", hand_in: "trying" };
/** How often a stranger is asked about one logo. */
const ASKED = 8;
/** How often a real thing is looked up for one. */
const LOOKED = 3;
const Stranger = z.object({ mark: z.string().describe("What it is, in a few words: the first thing that came to mind"), second: z.string().describe("Something else in it that you saw a moment later, or empty"), reads: z.string().describe("If it is writing: exactly what it says, letter by letter as it stands there; or empty"), doubt: z.string().describe("Which letter or part made you stop, and what else it could be; or empty"), wrong: z.string().describe("Anything ugly, rude or sad it could be taken for; or empty") });

function deskOf(l: Logo, taken: ReturnType<typeof takenElsewhere>, hand: { best: number | null }): LogoDesk {
  const { ws, id } = l, f = factsOf(ws);
  let asked = 0, looked = 0;
  return {
    name: getBrandKit(ws).name || f.name, locale: f.locale, second: () => (l.from ? "" : (JSON.parse(getLogo(ws, id)?.crew || "{}") as Crew).words?.second.trim() ?? ""),
    plan: () => getLogo(ws, id)?.plan ?? "", setPlan: (plan) => saveLogo(id, { plan }),
    drafts: () => getLogo(ws, id)?.drafts ?? [],
    setDraft: (n, d) => { const all = getLogo(ws, id)!.drafts; all[n - 1] = d; hand.best = null; saveLogo(id, { drafts: Array.from(all, (x) => x ?? {}) }); },
    others: taken.grounds, want: l.from ? [1, 3] : [3, 3],
    show: (image) => seeOnce(ws, image),
    stranger: async (image, of) => {
      if (asked++ >= ASKED) return null;
      const r = await thinking((model) => generateStructured({
        workspaceId: ws, feature: "logo:eyes", model, schema: Stranger, effort: "low", maxTokens: 3000,
        system: `You walk past a sign and see this for two seconds. You know nothing about it. ${of === "name" ? `It is writing${f.locale === "he" ? ", in Hebrew" : ""}: read it aloud.` : "Say what it is."} Say what you really saw, not what it might be meant to be.`,
        prompt: "The same thing at three sizes, from large to small.", images: [{ mime: "image/jpeg" as const, data: image.toString("base64") }],
      }));
      return [of === "name" ? `They read: "${r.reads}"` : `They saw: ${r.mark}${r.second ? `; and then: ${r.second}` : ""}${r.reads ? `; and read: "${r.reads}"` : ""}`, r.doubt && `They stopped at: ${r.doubt}`, r.wrong && `It could be taken for: ${r.wrong}`].filter(Boolean).join("\n");
    },
    handIn: (best) => void (hand.best = best),
    lookUp: async (q) => (looked++ < LOOKED ? lookUp(ws, f.locale, q) : null),
    tells: (s) => tells(s, f),
    theirs: () => ownersThings(ws),
  };
}

function brief(l: Logo, d: LogoDesk) {
  const x = factsOf(l.ws), t = toldOf(l.ws), b = t?.content.brief, k = getBrandKit(l.ws), said = (key: string, v?: string) => (v?.trim() ? `${key}: ${v.trim()}\n` : "");
  return `THE BUSINESS
${said("Name, as it is to stand in the logo", d.name)}${x.name !== d.name ? said("Its full name", x.name) : ""}${lettersNote(l.ws, d.name)}${said("About, in the owner's words", t?.about)}${t ? said("Not a shop", givenNote(t.profile)) : ""}${said("Their story", b?.story)}${said("What people say or fear", b?.praise)}${said("What is different here", b?.different)}${said("A small thing they always do", b?.detail)}${said("Where", [x.address, x.area].filter(Boolean).join(" | "))}${said("A line they use", k.tagline)}Services:
${x.services.map((s) => `  - ${[s.name, s.notes].filter(Boolean).join(" | ")}`).join("\n") || "  none told"}
${l.ask && !l.from ? `\nWHAT THE OWNER ASKS OF THE LOGO, IN THEIR OWN WORDS:\n"${l.ask}"\nIt comes before your own taste; how it is done is yours.` : ""}`;
}
const asLeft = (l: Logo) => {
  const p = getLogo(l.ws, l.id)!, one = (d: Draft, i: number) => `Direction ${i + 1}:\n${(["name", "mark", "small"] as const).filter((k) => d[k]).map((k) => `${k}: ${d[k]}`).join("\n") || "(nothing drawn)"}\n${d.colours ? `colours: ${JSON.stringify(d.colours)}` : "(no colours yet)"}${d.title ? `\ntitle: ${d.title}\nwhy: ${d.why}` : ""}`;
  return `THE DESK, AS IT IS NOW\nYour plan:\n${p.plan || "(none yet)"}\n\n${p.drafts.map(one).join("\n\n") || "Nothing is drawn yet."}`;
};

// ---- Someone who has never seen it -----------------------------------------------------------------------------------

const Eyes = z.object({
  directions: z.array(z.object({
    n: z.number(), reads: z.string().describe("The name exactly as it can be read there"), idea: z.string().describe("The one idea you see in it; or: none"),
    typed: z.boolean().describe("Is this only a typeface that was typed, perhaps with a trinket beside it?"), grade: z.number().describe("1 to 10, where 9 is what a studio of world rank shows on its first page"),
    clumsy: z.array(z.string()).describe("What is clumsy in the drawing, and where: uneven gaps, a dent in a curve, one letter heavier than the others, a letter that is taken for another"), lift: z.string().describe("The one change that would lift it most"),
  })),
  alike: z.string().describe("In what the directions are too much alike, or empty"), drop: z.number().describe("The one that should be drawn anew from another idea, or 0"),
});
export type LogoEyes = z.infer<typeof Eyes>;
const JUDGE = `You run a design studio whose logos hang in museums of design, and you have looked at ten thousand of them. A colleague shows you some directions for one small business. You say what stands there, not what it was meant to be, and you do not flatter: a six is good work. What you value: one idea in one place, held by the drawing itself; letters that are drawn and not typed; one weight, one gap, one temper all over; a blot one recognises from across the street; a name that is read at once; colours that belong to nobody else. An idea is half of it: you look as hard at how it is drawn, at every place where a stem meets a bowl, at the white between two letters, at a drawn letter beside typed ones, at a small line and where it ends. A good idea drawn like a first sketch is a six. What you send back: an icon beside a typed word, a trick nobody sees, a joke that costs a letter.`;
/** They see them side by side: the numbers are made the ones on the desk. */
const numbered = (e: LogoEyes, made: Direction[]): LogoEyes => ({ ...e, drop: made[e.drop - 1]?.at ?? 0, directions: e.directions.map((x) => ({ ...x, n: made[x.n - 1]?.at ?? x.n })) });
/** `before`: what they said the first time; then they also say whether it was put right. */
async function freshEyes(l: Logo, built: Direction[], before?: LogoEyes): Promise<LogoEyes> {
  const show = [await together(built.map((b) => b.drawn)), ...(await Promise.all(built.map((b) => board(b.drawn)))), ...(await Promise.all(built.map((b) => close(b.drawn.name)))), ...(await Promise.all(built.slice(0, 1).map((b) => sizes(b.drawn))))].map((x) => ({ mime: "image/jpeg" as const, data: x.toString("base64") }));
  return thinking((model) => generateStructured({ workspaceId: l.ws, feature: "logo:eyes", model, schema: Eyes, system: JUDGE, prompt: `${built.length} direction${built.length > 1 ? "s" : ""}, numbered from the left in the first picture; then each of them out in the world; then the name of each in black from very near (a long one in two halves), for its joints, gaps and corners; last the first one at every size. The name is "${getBrandKit(l.ws).name}".${before ? `\n\nYou have seen them once and said this:\n${saysEyes({ ...before, directions: before.directions.map((x) => ({ ...x, n: built.findIndex((b) => b.at === x.n) + 1 })).filter((x) => x.n), alike: "", drop: 0 })}\n\nThe designer went over them. Look again as if for the first time: name only what still stands there now, not what was put right. If nothing does, \"clumsy\" is empty.` : ""}`, images: show, effort: "medium", task: "long", maxTokens: 10_000, minTokens: 4000 }));
}
export const saysEyes = (e: LogoEyes) => `The head of a great studio, who knows neither you nor your plan, looked at the directions:
${e.directions.map((d) => `Direction ${d.n}: ${d.grade} of 10. Reads "${d.reads}". The idea they see: ${d.idea}.${d.typed ? " To them it is only typed." : ""}${d.clumsy.length ? `\n${d.clumsy.map((x) => `- ${x}`).join("\n")}` : ""}\nWhat would lift it most: ${d.lift}`).join("\n\n")}${e.alike.trim() ? `\n\nToo much alike: ${e.alike}` : ""}${e.drop ? `\n\nThey would throw direction ${e.drop} away and draw another idea.` : ""}`;

// ---- The work --------------------------------------------------------------------------------------------------------

class Stopped extends Error {}
const STEPS = { build: 60, again: 35, finish: 16, repair: 12 } as const, UNTIL = { build: 0.58, again: 0.8, finish: 0.94, last: 1 } as const;
/** What the crew left for the designer, and the second look at the drawings. */
type Crew = { words?: Words; direct?: Direct; sign?: LogoEyes };
const crewSays = (c: Crew) => `${c.words ? `\n\n${saysWords(c.words)}` : ""}${c.direct ? `\n\n${saysDirect(c.direct)}` : ""}`;

/** What there is to show: every direction that is whole, with what code finds wrong in it. */
async function standing(l: Logo, d: LogoDesk): Promise<{ made: Direction[]; faults: Fault[] }> {
  const made: Direction[] = [], faults: Fault[] = [];
  for (const [i, x] of d.drafts().entries()) {
    if (!x.mark || !x.name || !x.colours) { if (x.mark || x.name) faults.push({ level: "note", what: `direction ${i + 1} is not finished` }); continue; }
    const b = await build(x, `${l.id}-${i + 1}`).catch(() => null), f = b ? await faultsOf(b, x, d.name) : [];
    if (!b || f.some((y) => y.level === "stop")) { faults.push(...f.map((y) => ({ ...y, what: `direction ${i + 1}: ${y.what}` }))); continue; }
    faults.push(...f.filter((y) => y.level === "fix").map((y) => ({ ...y, what: `direction ${i + 1}: ${y.what}` })));
    const set = b.name!.letters.reduce((a, c) => (c.text.length - c.skip.length >= a.text.length - a.skip.length ? c : a));
    made.push({ at: i + 1, title: x.title ?? "", why: x.why ?? "", drawn: b.drawn, font: set.face, weight: set.weight });
  }
  return { made, faults };
}
/** What the ruler says of those that can be shown. */
async function measured(d: LogoDesk, made: Direction[]) {
  const out: Fault[] = [];
  for (const { at } of made) {
    const b = await build(d.drafts()[at - 1], `d${at}`).catch(() => null);
    if (b) for (const part of ["name", ...(b.sign ? ["mark"] : [])] as ("name" | "mark")[]) out.push(...(await craft(b, part)).faults.map((y) => ({ ...y, what: `direction ${at}: ${y.what}` })));
  }
  return out;
}

async function make(l: Logo) {
  const { ws, id } = l, purse = purseOf(l), taken = takenElsewhere(ws, factsOf(ws).locale), hand = { best: null as number | null }, d = deskOf(l, taken, hand);
  const gone = () => used("task", ws, { task: taskOf(l) }) / purse;
  // Before a line is drawn: the words, and then where it could go. Each is kept as soon as it is said.
  const crew: Crew = JSON.parse(l.crew || "{}"), told = (x: Crew) => { if (!getLogo(ws, id)) throw new Stopped("the logo was deleted"); saveLogo(id, { crew: JSON.stringify(Object.assign(crew, x)) }); };
  if (!l.from && !l.plan && !l.drafts.length) {
    if (!crew.words) { saveLogo(id, { stage: "words" }); const words = await askWriter(ws, d.locale, brief(l, d)); if (words) told({ words }); }
    if (!crew.direct) { saveLogo(id, { stage: "direction" }); const direct = await askDirector(ws, brief(l, d), crew.words ?? null, taken); if (direct) told({ direct }); }
  }
  let round: LogoStage | null = null, last = "";
  const tools = inTurn(logoTools(d), (name) => {
    if (!getLogo(ws, id)) throw new Stopped("the logo was deleted");
    last = name;
    if (STAGE[name]) saveLogo(id, { stage: round ?? STAGE[name] });
  });
  const system = method({ locale: d.locale, used: taken.marks, colours: taken.grounds, stranger: true, crew: !!(crew.words || crew.direct), lookUp: true, theirs: true, ...(l.from ? { change: l.ask } : {}), room: "What you may still spend is told to you after every answer, your thinking counted in. Ask for several things in one answer where they do not wait for each other: three drawings at once cost less than one after the other." });
  const talk = async (part: keyof typeof STEPS, o: { say: string; until: number; first?: boolean }) =>
    conversation({
      ws, feature: "logo:make", system, tools, purse, gone, until: o.until, last: () => last, steps: STEPS[part], effort: part === "repair" ? "medium" : "high", open: `${brief(l, d)}${crewSays(crew)}\n\n${o.say}`, first: !!o.first,
      desk: (sat) => `${asLeft(l)}\n\n${sat ? "All of this is your own work. You got up for a moment, and what you saw and thought before is no longer in front of you: look at it, then go on with what is asked above." : "Now do what is asked above."}`,
    });
  const start = getLogo(ws, id);
  if (!start) throw new Stopped("the logo was deleted");
  if (!start.eyes) {
    const going = !!(start.plan || start.drafts.length);
    await talk("build", { first: !going, until: UNTIL.build, say: l.from ? `Direction 1 on your desk is the logo the owner has. They ask: "${l.ask}". Change it, look at it, and hand_in.` : going ? "You were interrupted in the middle of this logo. Go on from here until hand_in takes all three and you would sign them." : "Draw this business's logo. You are finished when hand_in takes all three directions and you would sign each of them." });
  }
  let now = await standing(l, d);
  if (!now.made.length && gone() < 0.8) { await talk("repair", { until: 0.85, say: `NOTHING ON THE DESK CAN BE SHOWN YET:\n${saysFaults(now.faults)}\n\nBring one direction to its end first: name, mark, colours. Then hand_in.` }); now = await standing(l, d); }
  if (!now.made.length) return fail(l, now.faults);
  // A change is what the owner asked for: it goes to them as it is, once code finds nothing in it.
  round = "eyes";
  let eyes = start.eyes ? (JSON.parse(start.eyes) as LogoEyes) : null;
  if (!eyes && !l.from && gone() < 0.85) {
    saveLogo(id, { stage: "eyes" });
    eyes = await freshEyes(l, now.made).then((e) => numbered(e, now.made)).catch((e) => {
      if (!isBudgetStop(e)) console.warn("[logo] eyes:", ws, (e as Error).message);
      return null;
    });
    if (eyes) saveLogo(id, { eyes: JSON.stringify(eyes) });
  }
  const ruler = l.from ? [] : await measured(d, now.made), wrong = [...now.faults, ...ruler].filter((x) => x.level !== "note"), said = ruler.filter((x) => x.level === "note");
  /** One more turn of the designer. Left in the middle, a direction that was whole before is not lost for it. */
  const turn = async (part: "again" | "finish" | "repair", until: number, say: string) => {
    const before = getLogo(ws, id)!.drafts;
    await talk(part, { until, say }).catch((e) => { if (!isBudgetStop(e)) throw e; });
    const after = await standing(l, d), lost = now.made.filter((m) => !after.made.some((x) => x.at === m.at));
    if (!lost.length) return void (now = after);
    const all = d.drafts();
    for (const m of lost) all[m.at - 1] = before[m.at - 1];
    saveLogo(id, { drafts: all });
    now = await standing(l, d);
  };
  const byRuler = (f: Fault[]) => (f.length ? `SEEN WITH A RULER, FOR YOU TO DECIDE (what you meant may stay):\n${saysFaults(f)}\n\n` : "");
  if (crew.sign) { /* Cut off after the second look: only the finish is left. */ }
  else if (eyes) {
    round = "again";
    await turn("again", UNTIL.again, `${saysEyes(eyes)}${wrong.length ? `\n\nTHIS WAS MEASURED:\n${saysFaults(wrong)}` : ""}\n\n${byRuler(said)}One more round. Where they read another name or saw no idea, the drawing did not say it. Put the clumsy places right, and then finish the one or two that can become great as if they were to be cut out of steel tomorrow: look at them from near (look, close), joint by joint and gap by gap. Draw the weakest anew only if its idea is weak. Look at every size, then hand_in.`);
  } else if (wrong.length) { round = null; await turn("repair", UNTIL.last, `THIS WAS MEASURED:\n${saysFaults(wrong)}\n\nPut it right without losing what it is, and hand_in.`); }
  // The same eyes once more, now with what they asked for in front of them: was it done, and what still keeps the best one from being great.
  if (eyes && !crew.sign && gone() < 0.86) {
    saveLogo(id, { stage: "signing" });
    const sign = await freshEyes(l, now.made, eyes).then((e) => numbered(e, now.made)).catch((e) => { if (!isBudgetStop(e)) console.warn("[logo] second look:", ws, (e as Error).message); return null; });
    if (sign) told({ sign });
  }
  if (crew.sign && gone() < 0.88) {
    const best = crew.sign.directions.slice().sort((a, b) => b.grade - a.grade).filter((x) => x.clumsy.length || x.reads.trim() === "").slice(0, 2), left = (await measured(d, now.made)).filter((x) => best.some((b) => x.what.startsWith(`direction ${b.n}:`)));
    if (best.length) {
      round = "finish";
      await turn("finish", UNTIL.finish, `The art director looked again, at what you made of their remarks:\n${saysEyes({ ...crew.sign, directions: best, alike: "", drop: 0 })}\n\n${byRuler(left)}The last touch. No new idea and no new direction: only these places, with edit_drawing, each looked at from near (look, close). What is good stays as it is. Then hand_in all directions.`);
    }
  }
  // Which is the best: their word while it stands, or else the one the others gave most.
  const graded = (crew.sign ?? eyes)?.directions.slice().sort((a, b) => b.grade - a.grade)[0]?.n;
  const best = hand.best ?? graded ?? now.made[0].at;
  if (!l.from && gone() < 0.98) { saveLogo(id, { stage: "telling" }); now.made = await askTeller(ws, d.locale, d.name, now.made).catch(() => now.made); }
  if (!getLogo(ws, id)) throw new Stopped("the logo was deleted");
  finish(l, now.made, best, now.faults);
  await tellOwner(ws, "ready");
}

function finish(l: Logo, made: Direction[], best: number, faults: Fault[]) {
  for (const x of faults.filter((x) => x.level === "fix")) console.warn("[logo] left in it:", l.ws, l.id, x.what);
  saveLogo(l.id, { status: "ready", stage: "", faults, best: Math.max(0, made.findIndex((m) => m.at === best)), made });
  logActivity(l.ws, "studio", wsText(l.ws, "logo.activity.ready"), { logo: l.id });
}
async function fail(l: Logo, faults: Fault[]) {
  saveLogo(l.id, { status: "failed", stage: "", faults });
  logActivity(l.ws, "studio", wsText(l.ws, "logo.activity.failed"), { logo: l.id });
  await tellOwner(l.ws, "failed");
}
async function tellOwner(ws: string, news: "ready" | "failed") {
  try {
    const text = wsText(ws, `logo.tell.${news}`, { link: `${ENV.publicUrl}/brand` });
    if (await writeToOwner(ws, "studio", text, { recorded: true })) return;
    const to = ownerEmail(ws);
    if (to && mailConfigured()) await sendMail({ to, subject: wsText(ws, "logo.tell.subject"), text });
  } catch (e) {
    console.error("[logo] telling the owner:", ws, (e as Error).message);
  }
}

// ---- In the background -----------------------------------------------------------------------------------------------

const TRIES = 3, jobs = new Map<string, Promise<void>>();
export const logoDone = (id: string) => jobs.get(id) ?? Promise.resolve();
function start(l: Logo) {
  if (jobs.has(l.id)) return;
  const job = apart(async () => {
    const p = getLogo(l.ws, l.id);
    if (!p || p.status !== "making") return;
    try {
      saveLogo(p.id, { tries: p.tries + 1 });
      setCap("task", taskOf(p), purseOf(p), "logo");
      await withBudgetScope({ task: taskOf(p) }, () => make(p));
      console.log(`[logo] ${p.id}: $${used("task", p.ws, { task: taskOf(p) }).toFixed(2)}`);
    } catch (e) {
      if (e instanceof Stopped) return;
      console.error("[logo]", p.ws, p.id, (e as Error).message);
      const q = getLogo(p.ws, p.id);
      if (!q || q.status !== "making") return;
      // Stopped by its budget, or by a fault of ours: what is whole is shown.
      const now = await standing(q, deskOf(q, { marks: [], grounds: [] }, { best: null })).catch(() => ({ made: [], faults: [] as Fault[] }));
      if (!now.made.length) return fail(q, now.faults);
      finish(q, now.made, now.made[0].at, now.faults);
      await tellOwner(q.ws, "ready");
    } finally {
      setCap("task", taskOf(p), null);
    }
  }).finally(() => jobs.delete(l.id));
  jobs.set(l.id, job);
}

/** The owner's press: a logo from nothing. */
export function makeLogo(ws: string, ask: string, name = "", stands?: string): Logo {
  allowed(ws);
  if (name && name !== getBrandKit(ws).name) saveBrandKit(ws, { name, initials: initialsOf(name), stands: undefined });
  if (stands !== undefined && lettersIn(getBrandKit(ws).name)) saveBrandKit(ws, { stands });
  const l = newLogo(ws, { ask: ask.trim().slice(0, 1000) });
  start(l);
  return l;
}
/** A change to a direction, in the owner's words; what they had stays where it is. */
export function changeLogo(ws: string, id: string, n: number, ask: string): Logo {
  allowed(ws, true);
  const l = getLogo(ws, id), m = l?.made[n];
  if (!l || l.status !== "ready" || !m || !ask.trim()) throw new UserError("err.notFound", undefined, 404);
  const c = newLogo(ws, { ask: ask.trim().slice(0, 1000), from: id, fromAt: n, drafts: [l.drafts[m.at - 1]] });
  saveLogo(c.id, { plan: l.plan, crew: JSON.stringify({ ...(JSON.parse(l.crew || "{}") as Crew), sign: undefined }) });
  start(getLogo(ws, c.id)!);
  return c;
}
function allowed(ws: string, change = false) {
  if (!logosOn(ws)) throw new UserError("err.notFound", undefined, 404);
  assertAi(ws);
  if (logosOf(ws).some((l) => l.status === "making")) throw new UserError("logo.err.busy", undefined, 409);
  if (!logosLeft(ws, change)) throw new UserError(change ? "logo.err.changes" : "logo.err.month", undefined, 402);
}
export function resumeLogos() {
  const usd = spentByAll();
  if (usd) console.log(`[logo] this month, all of them: $${usd.toFixed(2)}`);
  const cut = logosBeingMade();
  for (const l of cut) l.tries < TRIES ? start(l) : void fail(l, [{ level: "stop", what: "started three times and never finished" }]);
  return cut.length;
}

// ---- The owner chooses -----------------------------------------------------------------------------------------------

/** What of the brand a logo brings with it, and what the way back gives back. */
const BRINGS = ["drawn", "palette", "font", "weight", "bodyFont", "layout", "logoMediaId", "iconMediaId"] as const;
export function chooseLogo(ws: string, id: string, n: number): BrandKit {
  const l = getLogo(ws, id), m = l?.made[n];
  if (!l || l.status !== "ready" || !m) throw new UserError("err.notFound", undefined, 404);
  const k = getBrandKit(ws), market = factsOf(ws).locale;
  // Another direction of the same logo: the way back still leads to what was there before all of them.
  const before = l.chosen >= 0 && l.before ? l.before : (Object.fromEntries(BRINGS.map((x) => [x, k[x] ?? null])) as Logo["before"]);
  const safe = guardConcept({ title: "", why: "", font: m.font || marketFonts(market)[0], bodyFont: k.bodyFont, layout: "wordmark", palette: paletteOfLogo(m.drawn.colours), tagline: "" }, market, k.name);
  for (const o of logosOf(ws)) if (o.id !== id && o.chosen >= 0) saveLogo(o.id, { chosen: -2 });
  saveLogo(id, { chosen: n, before });
  return saveBrandKit(ws, { drawn: m.drawn, logoMediaId: "", iconMediaId: "", ...(safe ? { palette: safe.palette, font: safe.font, weight: m.weight, bodyFont: safe.bodyFont } : { palette: paletteOfLogo(m.drawn.colours) }) });
}
export function undoLogo(ws: string, id: string): BrandKit {
  const l = getLogo(ws, id);
  if (!l || l.chosen < 0 || !l.before) throw new UserError("err.notFound", undefined, 404);
  const back = Object.fromEntries(BRINGS.map((x) => [x, (l.before as Record<string, unknown>)[x] ?? undefined])) as Partial<BrandKit>;
  saveLogo(id, { chosen: -2, before: null });
  // What had no value of its own goes back to having none.
  return saveBrandKit(ws, { ...back, logoMediaId: back.logoMediaId ?? "", iconMediaId: back.iconMediaId ?? "" });
}

/** The logo as outlines: the name and the mark in their colours, the name in one colour, and the round picture. */
export function drawnFile(ws: string, what: string): string | null {
  const k = getBrandKit(ws), d = k.drawn;
  if (!d) return null;
  const page = lookInks(d.colours, "paper"), label = k.name;
  return what === "logo" ? shapeSvg(d.name, page, { label }) : what === "mark" ? shapeSvg(d.mark, page, { label }) : what === "one-colour" ? shapeSvg(d.name, d.colours.ink, { label }) : what === "round" ? tileSvg(d) : null;
}
