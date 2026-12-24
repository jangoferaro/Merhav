/**
 * The designer's step for a new business page: after its words are written, our designer decides how THIS page is
 * built (four ways to build a page: shared/site.ts SITE_LAYOUTS), which of the business's colours fills the opening,
 * what is drawn across it, and the WhatsApp message a visitor sends from it, so two businesses never get the same page
 * and every page has a way in. Only for a page written for the first time, by a business that joined since: a page the
 * owner already has is never redesigned here. If the call fails, a plain rule chooses from the same facts, so a page
 * never waits for it.
 */
import { z } from "zod";
import { at } from "../atWork";
import { db } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import { languageName } from "../../shared/locale";
import { parseProfile } from "../../shared/profile";
import { SITE_BANDS, SITE_LAYOUTS, SITE_NEXT, SITE_SHAPES, type SiteBand, type SiteContent, type SiteDesign } from "../../shared/site";
import { family, fontCat, kitSet, paletteOf } from "../../shared/brandkit";
import { getBrandKit, hasBrandKit, suggestBrand } from "./brandkit";
import { joinedSince } from "./brandStart";
import { generateSiteContent, getSiteContent, saveSiteContent } from "./site";
import { imageGenReady } from "./studio/imagegen";
import { givenLine } from "./given";

const Choice = z.object({
  why: z.string().describe("one sentence: what is true of this business alone that the page is built around"),
  layout: z.enum(SITE_LAYOUTS),
  field: z.enum(["primary", "accent", "ink"]).describe("which of the business's colours fills the largest surface"),
  band: z.enum(SITE_BANDS).describe("the drawn band, or none"),
  shape: z.enum(SITE_SHAPES).describe("how buttons, tiles and cards are cut: sharp = square corners, soft = slightly eased, round = generously round. From the business's letters and material: what it works with, not the trade's usual look"),
  next: z.enum(SITE_NEXT).describe("what a visitor of this business needs to read right after the opening: how it started, what is good here, or how it goes"),
  hello: z.string().describe("the WhatsApp message the page's main button sends, written as the customer would write it, one short sentence that asks for exactly what the button says"),
  message: z.string().describe("the same about one chosen service: must contain {service} exactly once, where the service's name reads naturally as it is written in the price list"),
  question: z.string().describe("one short question whose answer the owner needs in order to reply at once (for a dog groomer: the dog's name; for a caterer: how many people). Empty when nothing is worth asking"),
  answer: z.string().describe("how the answer is added to the message: a short sentence that contains {answer} exactly once. Empty when there is no question"),
});

/** What each drawn band is (client/src/site/Band.tsx), for the designer who picks one. */
const BANDS: Record<SiteBand, string> = {
  none: "no band",
  keys: "piano keys, three of them held down",
  bars: "a sound recording, drawn as bars",
  pole: "the slanted stripes of a barber's pole",
  comb: "the teeth of a comb",
  awning: "the striped awning of a shop or a stall",
  pasta: "a long ribbon of pasta with wavy edges",
  scallops: "rows of soft round edges: icing, fur, lace",
  waves: "running water",
  cloth: "a checked tablecloth",
  tiles: "painted floor tiles",
  suns: "a row of rising suns",
  stitch: "a ribbon sewn with cross stitches",
  ruler: "a tape measure",
  leaves: "leaves in a row",
  bricks: "a brick wall",
  road: "a road with its dashed line, for whoever drives to the customer",
  bubbles: "bubbles of soap or fizz",
  arches: "an arcade of arches",
  bunting: "a string of party flags",
  windows: "the windows of a building in the evening, some of them lit",
  film: "a strip of film",
  spines: "books on a shelf",
  peaks: "mountains",
  fence: "a wooden garden fence",
  herringbone: "herringbone: woven cloth, or a wooden floor laid that way",
};

const SYSTEM = (lang: string) => `You are the designer of a small business's web page. Its words are written; you decide how the page is built so that it could belong to no other business, and you write the message a customer sends from it.

The four ways to build a page:
- "sign": the opening is one field of colour with the headline set as large as a shop sign, and the services stand under it as big price tiles. For a business people choose at a glance: one to four services, clear prices, a strong short line.
- "days": what happens and when leads, as wide colour bands. For a business with a rhythm: orders by a day, collected on another, a process with real moments.
- "split": the business stays in a coloured column at the side while the price list and the rest pass by. For five services or more, or where people compare before they book.
- "letter": the owner's own words open the page like a letter, with the facts in a coloured card beside it. For work built on trust in one person: therapists, teachers, consultants, carers.
Choose from what is true here, not from the trade's usual look.

The colour that fills the opening:
- "primary": the deep one, with light letters on it. Weight and calm.
- "accent": the bright one, with dark letters on it. Seen from across the street: warm, loud, quick, playful.
- "ink": nearly black. Evening, craft, precision, high prices.

One band is drawn across the page in the business's colours. It is the only picture on it:
${SITE_BANDS.map((b) => `- "${b}": ${BANDS[b]}`).join("\n")}
Choose the one a person of this very trade would recognise as theirs: its tool, its material, what it makes, or how it reaches people. When none of them is true of this business, choose "none": a wrong picture is worse than no picture.

The messages: ${lang}, the way a real customer writes on WhatsApp: short, natural, polite, no exclamation marks in a row, no emoji. Write them so that they read right whether a man or a woman sends them. Never promise or state anything about the business, never add a price, a date or a fact. In "message", check that the sentence is grammatical with every service's name in place of {service}.`;

const clean = (s: string, max: number) => s.replace(/[\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);
const once = (s: string, slot: string) => s.split(slot).length === 2;

/** Only what a visitor's message may hold: no figures or links, and the slot in its place. Anything else is dropped (the page has its own plain wording). */
function guard(c: z.infer<typeof Choice>): SiteDesign {
  const bad = (s: string) => /\d|https?:|www\.|[<>]/.test(s) || /\{(?!service\}|answer\})/.test(s);
  const hello = clean(c.hello, 160), message = clean(c.message, 200), question = clean(c.question, 60), answer = clean(c.answer, 100);
  const asks = !!question && once(answer, "{answer}") && !bad(answer) && !bad(question);
  return {
    layout: c.layout,
    field: c.field,
    shape: c.shape,
    next: c.next,
    band: c.band,
    hello: bad(hello) || hello.includes("{") ? "" : hello,
    message: once(message, "{service}") && !bad(message) ? message : "",
    question: asks ? question : "",
    answer: asks ? answer : "",
    why: clean(c.why, 240) || "chosen",
  };
}

/** The same choice without a model, from the facts alone. */
export function plainDesign(services: { price: string }[], c: Pick<SiteContent, "steps" | "story">): SiteDesign {
  const priced = services.filter((s) => s.price.trim()).length;
  const layout = services.length > 4 ? "split" : priced > 0 ? "sign" : c.steps.length >= 2 ? "days" : c.story.length > 200 ? "letter" : "sign";
  return { layout, field: "primary", shape: "soft", next: "story", band: "none", hello: "", message: "", question: "", answer: "", why: "plain" };
}

/** `seen`: what a colleague saw on the page as it was laid out before (siteInspect.ts), when it did not stand up. */
export async function designSite(ws: string, seen = ""): Promise<SiteContent> {
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const services = p.services.filter((s) => s.name.trim());
  const c = getSiteContent(ws);
  // A page starts from the business's own colours and letters: when it has none yet, our designer sets them first.
  if (!hasBrandKit(ws)) await suggestBrand(ws, { apply: true }).catch((e) => console.warn("site design, brand:", (e as Error).message));
  const kit = getBrandKit(ws);
  const pal = paletteOf(kit);
  const letters = kitSet(kit, workspaceLocale(ws) === "it" ? "it" : "he").display;
  let design: SiteDesign;
  try {
    design = guard(
      await generateStructured({
        workspaceId: ws,
        feature: "site:design",
        schema: Choice,
        maxTokens: 3000,
        system: SYSTEM(languageName(workspaceLocale(ws))),
        prompt: [
          `Business: ${w.name}`,
          `${w.business_description}${givenLine(ws)}`,
          `Services: ${services.map((s) => [s.name, s.price].filter(Boolean).join(" ")).join("; ") || "(none listed)"}`,
          p.hours && `Hours: ${p.hours}`,
          `Where: ${p.address ? `${p.address} (customers come here)` : `${p.serviceArea} (no address customers come to)`}`,
          `Its colours: primary ${pal.primary}, accent ${pal.accent}, ink ${pal.ink}, paper ${pal.paper}`,
          `Its letters: ${family(letters)} (${fontCat(letters)})`,
          seen && c.design && `The page was laid out once already: ${JSON.stringify({ layout: c.design.layout, field: c.design.field, shape: c.design.shape, next: c.design.next, band: c.design.band })}. A colleague who then looked at it on a phone and on a computer wrote: "${seen}" Change what this is about and keep the rest as it was.`,
          `The page's words: ${JSON.stringify({ headline: c.headline, sub: c.sub, button: c.ctaLabel, storyTitle: c.storyTitle, story: c.story, steps: c.steps })}`,
        ]
          .filter(Boolean)
          .join("\n"),
      })
    );
  } catch (e) {
    // Asked to lay out again a page that has a design: a plain one would be a step back, so it stays as it is.
    if (seen) throw e;
    console.warn("site design:", (e as Error).message);
    design = plainDesign(services, c);
  }
  return saveSiteContent(ws, { ...getSiteContent(ws), design });
}

/** Nobody has written this page or chosen anything about it yet. */
const untouched = (c: SiteContent) => !c.headline.trim() && !c.style && !c.design;
/** In `why`, until the designer has been: a restart between the writing and the laying out still finds the page. */
const WAITING = "waiting";

/**
 * Writes the business page: from the editor, from the chat with the team, and for a business that starts from nothing
 * (`starter`: only what is missing is made). A page written for the first time is then laid out by our designer, and
 * the delivery check opens it (siteInspect.ts); it stays off until the owner turns it on.
 */
export async function writeSite(ws: string, opts: { images: boolean; starter?: boolean }): Promise<SiteContent> {
  const { making, startCheck } = await import("./siteInspect");
  const now = making.get(ws);
  if (now) return now; // asked twice: the same page
  const c = getSiteContent(ws);
  const written = async () => {
    if (opts.starter && c.headline.trim()) return c;
    at("site", "site:critic", ...(opts.images && imageGenReady() && (!c.heroId || !c.gallery.length) ? ["picture"] : []), ...(first ? ["site:design"] : []));
    return generateSiteContent(ws, { images: opts.images });
  };
  const first = c.design ? c.design.why === WAITING : untouched(c) && (!!opts.starter || joinedSince(ws));
  if (!first) return written();
  if (!c.design) saveSiteContent(ws, { ...c, design: { ...plainDesign([], c), why: WAITING } });
  const job = written().then(() => designSite(ws));
  making.set(ws, job);
  try {
    await job;
  } finally {
    making.delete(ws);
  }
  void startCheck(ws, { first: true });
  return job;
}
