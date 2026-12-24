/**
 * The designer at work, in the background. A page is made in conversations of its own, each started from what is on the
 * desk: the first builds the page; then someone who has never seen it looks at photographs of it and says what they see
 * (FRESH_EYES), and the designer goes over it once more with that in hand. Whatever the designer thinks of it, the page
 * is tried by code before it is called ready: a page a visitor could be lost on is never shown to the owner as done.
 *
 * Everything is written down after every tool (store.ts), so a restart goes on from the desk as it was left.
 */
import { z } from "zod";
import { apart } from "../../atWork";
import { db, logActivity, now, tx } from "../../db";
import { UserError } from "../../errors";
import { generateStructured, isBudgetStop, pricesOf, runToolLoop, type ToolImpl } from "../../llm";
import { thinking } from "./brain";
import { wsText } from "../../locale";
import { assertAi, workspacePlan } from "../../plans";
import { fmtDay } from "../../../shared/i18n";
import { ENV } from "../../env";
import { sendMail } from "../../mailer";
import { capFor, setCap, used, withBudgetScope } from "../economy/budget";
import { siteBase } from "../seo";
import { getMedia, mediaPath } from "../studio";
import { seeOnce } from "../visual/see";
import { readPage } from "./check";
import { cover, film, tryPage, type Fault, type Work } from "./browser";
import { canDraw, drawFor, MOST } from "./draw";
import { ASKS, askStranger, glance } from "./glance";
import { canLift } from "./lift";
import { asBuilt, BRAVER } from "./look";
import { lookUp, LOOK_UPS } from "./lookUp";
import { FRESH_EYES, method } from "./method";
import { saveSiteSettings } from "../site";
import { byModel, onPage, waNumber, type Files, type Picture } from "./page";
import { aiChoice, asleep, dropPicture, factsFor, factsOf, forgetOldPages, freeMonth, getPage, keepCard, keepPicture, localeOf, locked, lostOn, MONTH, newPage, ourOwn, pagesBeingMade, pagesOf, passOver, photosOf, pictureData, picturesOf, sayAbout, savePage, toldOf, trialUsd, wordsOf, workshopOn, type Kept, type Page, type Spot, type Stage } from "./store";
import { tellOwner } from "./team";
import { saysFaults, workshopTools, type Desk } from "./tools";
import { givenNote } from "../../../shared/profile";

/** What a business may ask for in 30 days: whole pages from nothing, changes to one, and things that do not work put right (those cost them nothing, but they cost us). Tries that failed are ours, up to FALLS of them: after that it is for us to look into, not for them to press again. */
export const LIMITS = () => ({ builds: Number(process.env.SITE_PAGE_BUILDS) || 1, changes: Number(process.env.SITE_PAGE_CHANGES) || 5, fixes: Number(process.env.SITE_PAGE_FIXES) || 3 });
const FALLS = 3;
/** We tried as often as we do, or as the month's money lets us, and could not: the owner is told so, and the platform's owner sees it among the latest news (adminStats). */
export const gaveUp = (ws: string) => {
  const all = pagesOf(ws), fell = all.filter((p) => p.status === "failed" && p.created > now() - MONTH).length;
  return fell >= FALLS || (fell > 0 && all[0].status === "failed" && roomOf(ws) < LEAST(all[0].ask ? "changes" : "builds"));
};
function counted(ws: string): Record<Kind, number> {
  const mine = pagesOf(ws).filter((p) => p.status !== "failed" && p.created > now() - MONTH), l = LIMITS(), whole = mine.filter((p) => !p.ask);
  // Whoever took their pictures back has no page any more: once a month it is built again without them.
  const again = mine.some((p) => p.status === "taken") && !mine.some((p) => ["ready", "live", "old"].includes(p.status)) ? 1 : 0;
  return { builds: Math.max(0, l.builds + again - whole.length), changes: Math.max(0, l.changes - mine.filter((p) => p.ask && !p.wrong).length), fixes: Math.max(0, l.fixes - mine.filter((p) => p.wrong && !p.wrong.ours).length) };
}
/** What may be asked for now: what is left of their number, and no more than there is money for. One of them may take its whole purse; most take less, and then there is more. */
export function leftOf(ws: string) {
  const n = counted(ws), money = roomOf(ws);
  return { builds: carried(n, "builds", money), changes: carried(n, "changes", money), fixes: carried(n, "fixes", money) };
}
const carried = (n: Record<Kind, number>, kind: Kind, money: number) => (money < LEAST(kind) ? 0 : Math.min(n[kind], Math.max(1, Math.floor(money / (WHOLE() * PART[kind]) + 1e-6))));
/** How many changes there will surely be room for once a site is built, even when it takes its whole purse: said before it begins. */
export const changesAfter = (ws: string) => carried(counted(ws), "changes", roomOf(ws) - WHOLE());
/** The day a whole new site can begin again (0: today, or no day can be named). */
export function nextSite(ws: string) {
  const whole = pagesOf(ws).filter((p) => p.status !== "failed" && !p.ask && p.created > now() - MONTH), l = lacks(ws, "builds");
  if (l && !l.until) return 0;
  return Math.max(counted(ws).builds > 0 ? 0 : (whole[LIMITS().builds - 1]?.created ?? now()) + MONTH, l?.until ?? 0);
}

// ---- What pages may cost in a month: nobody's site eats the plan it comes with, and all of them together have a ceiling ---

type Kind = "builds" | "changes" | "fixes";
const kindOfWork = (p: Pick<Page, "ask" | "wrong">): Kind => (p.wrong ? "fixes" : p.ask ? "changes" : "builds");
/** What one page may cost us in dollars, its pictures included, and the part of it that a change or a repair may take. */
const WHOLE = () => Math.min(Number(process.env.SITE_PAGE_USD) || 6, Number(process.env.BUDGET_TASK_USD) || Infinity);
const PART: Record<Kind, number> = { builds: 1, changes: 0.4, fixes: 0.25 };
/** With less than this it is not worth beginning: a page that stops in its middle is money thrown away, a change can do with half. */
const LEAST = (kind: Kind) => WHOLE() * (kind === "builds" ? 1 : PART[kind] / 2) - 1e-6;
/**
 * What the pages of one business may cost in 30 days, everything counted: the page, changes, what we put right, and tries
 * that did not come out. It is about a fifth of what its plan leaves us in a month (SITE_MONTH_USD: starter, pro,
 * business). The platform owner's own business has a sum of its own (SITE_OWN_USD).
 */
const monthly = (ws: string) => {
  if (ourOwn(ws)) return Number(process.env.SITE_OWN_USD ?? 12) || 0;
  const [starter, pro, business] = (process.env.SITE_MONTH_USD || "8,19,45").split(",").map((x) => Number(x) || 0), { plan, trial } = workspacePlan(ws);
  if (trial && trialUsd()) return trialUsd();
  return (plan === "business" ? business : plan === "pro" ? pro : starter) ?? 0;
};
/** And all pages of all businesses together, in a calendar month, the way the bills come. Nought stops all new work. */
const EVERYBODY = () => Number(process.env.SITE_ALL_USD ?? 60) || 0;
/** A business in its free month takes only from the first half of it: whoever pays always finds room. */
const openTo = (ws: string) => (freeMonth(ws) ? EVERYBODY() / 2 : EVERYBODY());
const COST = "sum(CASE state WHEN 'settled' THEN cost_usd WHEN 'reserved' THEN est_usd ELSE 0 END)";
/** What each page of a business cost, the oldest first, as long as it counts: as a whole, for a month from its last cent. */
const spentOn = (ws: string, but: string) =>
  db().prepare(`SELECT ${COST} AS usd, max(at) AS at FROM budget_ledger WHERE workspace_id = ? AND task LIKE 'site:%' AND task != ? GROUP BY task HAVING max(at) > ? ORDER BY max(at)`).all(ws, but, now() - MONTH) as { usd: number; at: number }[];
/** A page that is being made holds all it may take, so that two of them never count on the same money. */
const spentByAll = (but: string) => {
  const r = db().prepare(`SELECT ${COST} AS usd FROM budget_ledger WHERE month = ? AND (task LIKE 'site:%' OR task LIKE 'site-ours:%') AND task != ?`).get(new Date(now()).toISOString().slice(0, 7), but) as { usd: number | null };
  return pagesBeingMade().filter((p) => taskOf(p) !== but).reduce((n, p) => n + Math.max(0, Math.min(WHOLE() * PART[kindOfWork(p)], capFor("task", taskOf(p)) ?? Infinity) - used("task", p.ws, { task: taskOf(p) })), r.usd ?? 0);
};
/** For the platform's own people: whether the designer works here, what that cost this month and may cost at most, and what one repair may take. */
export const spentOnSites = () => ({ on: !!process.env.SITE_WORKSHOP, usd: spentByAll(""), most: EVERYBODY(), repair: WHOLE() * PART.fixes });
/** What there is for the next page of this business; for one that is being made (its key in the money book), without counting itself. */
const roomOf = (ws: string, but = "") => Math.min(monthly(ws) - spentOn(ws, but).reduce((n, p) => n + p.usd, 0), openTo(ws) - spentByAll(but));

/** The money for this kind of work is gone for now: whose it is, and the day there is some again (0: no day can be named). */
function lacks(ws: string, kind: Kind): { why: "month" | "all" | "closed" | "trial"; until: number } | null {
  const least = LEAST(kind), d = new Date(now());
  if (roomOf(ws) >= least) return null;
  if (openTo(ws) < least || monthly(ws) < least) return { why: "closed", until: 0 };
  // What a free month holds is used: more of it comes with a plan, not with a later day.
  if (freeMonth(ws) && monthly(ws) - spentOn(ws, "").reduce((n, p) => n + p.usd, 0) < least) return { why: "trial", until: 0 };
  if (openTo(ws) - spentByAll("") < least) return { why: "all", until: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) };
  const spent = spentOn(ws, "");
  let left = monthly(ws) - spent.reduce((n, p) => n + p.usd, 0), until = 0;
  for (const p of spent) if (left < least) [left, until] = [left + p.usd, p.at + MONTH];
  return { why: "month", until };
}
/** The same for what this owner would ask for next: a page, or a change to the one they have. */
export const waits = (ws: string) => {
  const kind = pagesOf(ws).some((p) => ["ready", "live"].includes(p.status)) ? "changes" : "builds";
  return counted(ws)[kind] > 0 ? lacks(ws, kind) : null;
};
export const dayOf = (ws: string, t: number) => fmtDay(localeOf(ws), t);
const refuse = (ws: string, l: NonNullable<ReturnType<typeof lacks>>) => new UserError(`sitePage.err.${l.why}`, { date: dayOf(ws, l.until) }, 402);

/**
 * Something on the page does not work. The designer puts it right; and when that cannot be (the money or the number of
 * repairs is used up, or we gave up), it is not refused: it comes to the platform's people, who decide (true). A page
 * nobody can write from does not wait for next month.
 */
export async function putRight(ws: string, o: { from: string; ask: string; spot?: Spot }): Promise<boolean> {
  const from = getPage(ws, o.from);
  if (!from || locked(ws) || (!gaveUp(ws) && counted(ws).fixes && !lacks(ws, "fixes"))) {
    buildPage(ws, { from: o.from, ask: o.ask, wrong: { spot: o.spot } });
    return false;
  }
  const about = { business: factsOf(ws).name, what: o.ask, page: siteBase(ws) };
  const { n } = db().prepare("SELECT count(*) AS n FROM activity WHERE workspace_id = ? AND kind = 'site_wrong' AND created_at > ?").get(ws, now() - 864e5) as { n: number };
  logActivity(ws, "site_wrong", wsText(ws, "sitePage.activity.told"), { page: from.id, what: o.ask, spot: o.spot });
  // The same day's further words are in the list; three letters are enough to be heard.
  if (n < 3) for (const to of ENV.adminEmails) await sendMail({ to, subject: wsText(ws, "sitePage.told.mailSubject", about), text: wsText(ws, "sitePage.told.mailText", about) }).catch(() => false);
  return true;
}
/** Their answer to such a fault, with one press: the designer goes and puts it right, on us. The new version waits for the owner like any other. */
export function putRightOnUs(fault: number): Page {
  const a = db().prepare("SELECT workspace_id AS ws, detail FROM activity WHERE id = ? AND kind = 'site_wrong'").get(fault) as { ws: string; detail: string } | undefined;
  if (!a) throw new UserError("err.notFound", undefined, 404);
  const d = JSON.parse(a.detail) as { page: string; what: string; spot?: Spot; fixed?: string }, pages = pagesOf(a.ws);
  if (pages.some((p) => p.id === d.fixed && p.status !== "failed")) throw new UserError("sitePage.err.busy", undefined, 409);
  // What stands now: since they wrote there may have been another version.
  const from = pages.find((p) => p.status === "ready" || p.status === "live")?.id ?? d.page;
  const p = buildPage(a.ws, { from, ask: d.what, wrong: { spot: d.spot, ours: true } });
  db().prepare("UPDATE activity SET detail = json_set(detail, '$.fixed', ?) WHERE id = ?").run(p.id, fault);
  return p;
}

// ---- The desk ------------------------------------------------------------------------------------------------------

const STAGE: Record<string, Stage> = { plan: "idea", look_up: "search", see_letters: "idea", make_picture: "pictures", cut_out: "pictures", touch_up: "pictures", see_picture: "pictures", drop_picture: "pictures", write_file: "building", edit_file: "building", read_file: "building", look: "looking", show_a_stranger: "looking", hand_in: "trying" };

export function deskOf(page: Page): Desk {
  const { ws, id } = page, at = () => getPage(ws, id)!;
  let made = 0, asked = 0, looked = 0;
  return {
    wish: page.wish,
    facts: factsOf(ws),
    told: toldOf(ws),
    // The owner's answer is read each time: they may take it back while the page is being made.
    get mayUseOwner() {
      return aiChoice(ws) === "me";
    },
    draw: canDraw() && ["me", "things"].includes(aiChoice(ws))
      ? async (d) => {
          if (!["me", "things"].includes(aiChoice(ws))) return { ok: false, why: "the owner does not want pictures made with AI any more." };
          if (made++ >= MOST()) return { ok: false, why: `this page has had its ${MOST()} pictures. Go on with the ones you have.` };
          return drawFor(ws, id, d);
        }
      : null,
    files: () => at().files,
    write: (f) => savePage(id, { files: f }),
    pictures: () => picturesOf(id),
    data: (name) => {
      const p = picturesOf(id).find((x) => x.name === name);
      return p ? pictureData(ws, p.file) : null;
    },
    keep: (p, data) => keepPicture({ id, ws }, p, data),
    drop: (name) => dropPicture({ id, ws }, name),
    plan: () => at().plan,
    setPlan: (plan) => savePage(id, { plan }),
    show: (image) => seeOnce(ws, image),
    // An owner who asks for a change knows their page: only what they asked for is touched.
    glance: page.ask ? undefined : () => glance(ws, id, workOf(page)),
    stranger: page.ask
      ? undefined
      : async () => {
          if (asked++ >= ASKS) return `Nobody is left to ask: ${ASKS} people have seen it. Trust your eyes.`;
          return await askStranger(ws, workOf(page), asBuilt(page.wish, at().plan)).catch((e) => {
            if (isBudgetStop(e)) throw e;
            console.warn("[atelier] stranger:", ws, (e as Error).message);
            return "Nobody was there to look. Go on, and trust your eyes.";
          });
        },
    lookUp: async (q) => (looked++ < LOOK_UPS ? lookUp(ws, factsOf(ws).locale, q) : null),
  };
}
export const workOf = (page: Page, desk = deskOf(page)): Work => ({ files: getPage(page.ws, page.id)!.files, facts: desk.facts, pictures: desk.pictures(), data: desk.data });

/**
 * The owner's photos, as they are, without what a phone writes into them (where, when). A photo they took back goes,
 * with everything made out of it; what is new since the last version joins under a name of its own.
 */
async function layOut(page: Page) {
  const sharp = (await import("sharp")).default, given = photosOf(page.ws), ids = new Set(given.map((p) => p.id));
  const gone = new Set(picturesOf(page.id).filter((p) => p.origin === "owner" && !ids.has(p.media)).map((p) => p.name));
  for (let more = true; more; ) {
    more = false;
    for (const p of picturesOf(page.id)) if (!gone.has(p.name) && p.from?.some((n) => gone.has(n))) more = !!gone.add(p.name);
  }
  for (const n of gone) dropPicture(page, n);
  const have = picturesOf(page.id), names = new Set(have.map((p) => p.name)), there = new Set(have.map((p) => p.media).filter(Boolean));
  for (const p of given) {
    const m = getMedia(page.ws, p.id), about = `${{ me: "the owner", place: "their place", work: "their work", product: "something they sell" }[p.kind]}${p.about ? `: ${p.about}` : ""}`;
    // What they wrote under it may be new since the last version.
    if (there.has(p.id)) sayAbout(page, p.id, about);
    if (!m || there.has(p.id)) continue;
    let n = 1;
    while (names.has(`${p.kind}-${n}`)) n++;
    const name = `${p.kind}-${n}`;
    try {
      const r = await sharp(mediaPath(m)).rotate().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }).webp({ quality: 86, effort: 5 }).toBuffer({ resolveWithObject: true });
      keepPicture(page, { name, w: r.info.width, h: r.info.height, mime: "image/webp", origin: "owner", face: p.kind === "me", sold: p.kind === "product", about }, r.data, p.id);
      names.add(name);
    } catch (e) {
      console.warn("[atelier] photo:", page.ws, (e as Error).message);
    }
  }
}

/**
 * One tool after another, in the order they were asked for: two of them may touch the same file. Only pictures asked for
 * together are made together, three at a time: each takes most of a minute, and a conversation that stands still for more
 * than five is paid for again from its beginning. A picture made out of another one waits for it.
 */
export function inTurn(tools: ToolImpl[], seen: (name: string) => void): ToolImpl[] {
  let all: Promise<unknown> = Promise.resolve(), door = all, free = 3;
  const making = new Map<string, Promise<unknown>>(), queue: (() => void)[] = [];
  return tools.map((t) => ({
    ...t,
    run: (input) => {
      const before = all, picture = t.name === "make_picture" ? (input as { name: string; from?: string[] }) : null;
      const wait = picture ? Promise.all([door, ...[picture.name, ...(picture.from ?? [])].map((n) => making.get(n))]) : before;
      const mine = (async () => {
        await wait;
        if (picture && free-- <= 0) await new Promise<void>((go) => queue.push(go));
        try {
          seen(t.name);
          return await t.run(input);
        } finally {
          if (picture) free++, queue.shift()?.();
        }
      })();
      const over = mine.catch(() => {});
      if (picture) making.set(picture.name, over);
      else door = over;
      all = Promise.all([before, over]);
      return mine;
    },
  }));
}

// ---- What the designer is told -------------------------------------------------------------------------------------

function brief(page: Page, desk: Desk) {
  const f = desk.facts, t = desk.told!, b = t.content.brief, said = (k: string, v: string) => (v.trim() ? `${k}: ${v.trim()}\n` : "");
  const photos = desk.pictures().filter((p) => p.origin === "owner"), ai = aiChoice(page.ws), flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  /** A thing they sell that is on their list has its name and price there. */
  const listed = (p: Picture) => {
    const n = p.sold ? f.services.findIndex((s) => flat(s.name) && flat(p.about.replace(/^[^:]*:?/, "")).startsWith(flat(s.name))) : -1;
    return n < 0 ? "" : `, service ${n + 1}`;
  };
  const words = wordsOf(page.ws);
  return `THE BUSINESS
${said("Name", f.name)}${said("About, in the owner's words", t.about)}${said("Not a shop", givenNote(t.profile))}${said("Their story", b.story)}${said("What people say or fear", b.praise)}${said("What is different here", b.different)}${said("A small thing they always do", b.detail)}${said("Where", [f.address, f.area].filter(Boolean).join(" | "))}${said("Hours", f.hours)}${said("Phone", `${f.phone}${f.phone.trim() && !waNumber(f) ? ` (this number has no WhatsApp: {{wa:…}} opens ${f.email.trim() ? "a mail" : "a call"} instead, and {{whatsapp}} draws that; never write the word WhatsApp)` : ""}`)}${said("Email", f.email)}${f.book ? "Visitors can book by themselves: {{book}}\n" : ""}Services:
${f.services.map((s, i) => `  ${i + 1}. ${[s.name, s.price || "no price told", s.duration, s.notes].filter(Boolean).join(" | ")}`).join("\n") || "  none told"}
${f.faq.length ? `Questions customers ask:\n${f.faq.map((q, i) => `  ${i + 1}. ${q.q} ${q.a}`).join("\n")}\n` : ""}${photos.length ? `Photos the owner sent (see_picture shows them, up to nine at once): ${photos.map((p) => `${p.name} (${p.about}${listed(p)}, ${p.w}x${p.h})`).join(", ")}.` : "The owner sent no photos: no face that could be taken for the owner."}
Pictures from the picture model: ${desk.draw ? `yes, up to ${MOST()} in all. ${photos.length ? (ai === "me" ? `The owner agreed to new pictures made out of these photos.${photos.some((p) => p.face) ? "" : " None of them shows the owner, so nobody in a new picture may be taken for the owner."}` : "Only of things and places: the owner does not want new pictures made out of their photos.") : ""} Every one is shown to the owner before the page goes online.` : "no."}${words ? `

WHAT THE OWNER ${page.ask ? "ASKED FOR BEFORE IT WAS BUILT (what they ask now comes first)" : "ASKS FOR"}, IN THEIR OWN WORDS:
"${words}"
It comes before your own taste; how it is done is yours. Where two lines disagree, the later one holds.${desk.draw && ai === "me" ? "" : " What it may say about pictures of the owner, or made with AI, does not widen what stands above."}` : ""}`;
}
const all = (f: Files) => `head: ${JSON.stringify({ title: f.title, description: f.description, color: f.color })}\n\n--- body ---\n${f.body}\n\n--- css ---\n${f.css}\n\n--- js ---\n${f.js}`;
/** The desk as it was left: for every conversation after the first. */
function asLeft(page: Page, desk: Desk) {
  const p = getPage(page.ws, page.id)!;
  return `THE DESK, AS IT IS NOW
Your plan:
${p.plan || "(none yet)"}

Pictures: ${desk.pictures().map((x) => `${x.name} (${x.w}x${x.h}, ${{ owner: "the owner's photo", trimmed: "the owner's photo, cut out or touched up", drawn: "made for this page", "from-owner": "made out of the owner's photo" }[x.origin]}${x.cut && x.origin !== "trimmed" ? ", cut out" : ""})`).join(", ") || "none"}

The files:
${p.files.body ? all(p.files) : "(nothing written yet)"}`;
}

const percent = (n: number) => `${Math.round(n * 100)}%`;
/** What the owner found that does not work, and where they pointed. */
const saysWrong = (ask: string, spot?: Spot) => `THE OWNER FOUND SOMETHING ON THE PAGE THAT DOES NOT WORK, IN THEIR WORDS:
"${ask}"
${spot ? `They pointed at the place: on the ${spot.screen}, ${percent(spot.way)} of the way down (at: ${spot.way.toFixed(2)}), ${percent(spot.x)} from the left of the screen and ${percent(spot.y)} from its top.${spot.things.length ? ` What lies there, from the front to the back:\n${spot.things.map((x) => `- ${x}`).join("\n")}` : ""}
` : ""}
First see it yourself: look there, a little before it and a little after it, and once after a long jump. Find out why it happens, and put it right on every screen where it can happen, not only on theirs. If nothing is broken there, they still could not see, read or press something: make that plain. Everything else stays exactly as it is.`;

// ---- Someone who has never seen it ---------------------------------------------------------------------------------

const Eyes = z.object({
  first: z.string(),
  idea: z.string(),
  moment: z.string().describe("the moment you would show a friend, or empty"),
  wow: z.number().describe("1 to 10"),
  broken: z.array(z.string()),
  machine: z.array(z.string()),
  colour: z.string().describe("the one colour that owns the page, or what is wrong with its colours"),
  words: z.array(z.string()),
  change: z.array(z.string()),
});
export type Eyes = z.infer<typeof Eyes>;
/** All they may write, thinking included. Two critics asked in rehearsal wrote 4,500 tokens each before counting a thought; an answer cut in its middle is lost, and with it the whole second round. (More than 21,000 needs streaming.) */
const EYES_ROOM = 20_000;
export async function freshEyes(page: Page, work: Work): Promise<Eyes> {
  // A page like ours is some ten screens long and moves: seen in ten moments, half of what happens in it falls between them, and the critic calls it broken.
  const [phone, computer] = [await film(work, { screen: "phone", many: 20 }), await film(work, { screen: "computer" })];
  const images = [...phone.sheets, ...computer.sheets].slice(0, 6).map((s) => ({ mime: "image/jpeg" as const, data: s.toString("base64") }));
  return thinking((model) => generateStructured({ workspaceId: page.ws, feature: "site:eyes", model, schema: Eyes, system: FRESH_EYES(work.facts.locale, asBuilt(page.wish, getPage(page.ws, page.id)?.plan ?? "")), prompt: `The first ${phone.sheets.length === 1 ? "picture is" : `${phone.sheets.length} pictures are`} the phone, from top to bottom; the rest is the computer. The page moves as one scrolls: these are moments on the way, and some catch it in the middle of a movement.`, images, effort: "high", task: "long", maxTokens: EYES_ROOM, minTokens: 10_000 }));
}
const saysEyes = (e: Eyes) => `Someone who had never seen the page, nor your plan, looked at photographs of it:
What they understood in three seconds: ${e.first}
The idea, as they see it: ${e.idea}
The moment they would show a friend: ${e.moment || "none"}
${e.colour ? `Its colour, as they see it: ${e.colour}\n` : ""}How good it is as what was asked for: ${e.wow} of 10
${(["broken", "machine", "words", "change"] as const).filter((k) => e[k].length).map((k) => `${{ broken: "Broken, or looks like an accident", machine: "Looks made by a machine, or taken from a template", words: "Words", change: "What would lift it most" }[k]}:\n${e[k].map((x) => `- ${x}`).join("\n")}`).join("\n")}`;

// ---- The work ------------------------------------------------------------------------------------------------------

/** Steps one conversation may take: a stop for a loop that goes nowhere. What a page takes is held by its money. */
const STEPS = { build: 120, again: 70, change: 50, repair: 25 } as const;
/**
 * What this page may cost: its own purse, and never more than its business, and everybody together, have left this month.
 * The budget itself stops there: "up to six" is never seven.
 * And how much of it may be gone at the end of each part, so a page is never cut off in its middle: the first version,
 * what the browser found, the second round after fresh eyes, and what was found then. A change to a page that stands
 * takes a part of it. In rehearsal, with five times the money, the first version stood after a quarter of the work, its
 * maker then polished it for twice as long, and what lifted it was the round after someone else had looked. So here it
 * has three fifths, is handed over as soon as it stands, and the second round has a good quarter.
 */
const PURSE = (p: Page) => (p.wrong?.ours ? WHOLE() * PART.fixes : Math.max(0.01, Math.min(WHOLE() * PART[kindOfWork(p)], roomOf(p.ws, taskOf(p)))));
const taskOf = (p: Page) => `${p.wrong?.ours ? "site-ours" : "site"}:${p.id}`;
const UNTIL = { build: 0.6, repair: 0.66, again: 0.94, last: 1 } as const;
/**
 * How much the designer may think and write for one dollar, in tokens, beside what it reads and the pictures it buys: in
 * rehearsal 119,000 went with $3.67 and nine pictures. It is told this number, not a share of a purse and not how many
 * answers: one single answer there was 71,000 long, 66,000 of it thought, and took the whole second round with it.
 */
const ROOM = 33_000;
/** Pictures that are made and not yet on the page would be money thrown away: with so much more of the purse they may still be put in their place. */
const PLACING = 0.08;
/** What the first answer of a conversation is counted at: everything on the desk is read before a word is written. */
const FIRST = 0.25;
/** Kept for the last look at the page (glance.ts), when the last answer has been paid. */
const LOOK = 0.05;
/** What the designer hears when a conversation begins and after every answer: what there is still room for in this round, its thinking counted in. */
const tally = (left: number, said = { all: 0, thought: 0 }) => {
  const n = (x: number) => (x < 500 ? "0" : `${Math.round(x / 1000)},000`), long = said.all > 8000;
  return `(${long ? `Your last answer took ${n(said.all)} tokens, ${n(said.thought)} of them in thought. ` : ""}About ${n(left)}${long ? "" : " tokens"} are left of this round${left < Math.max(12_000, long ? said.all * 0.7 : 0) ? ": write down now what is decided, without thinking it over again" : ""}.)`;
};
const roomFor = (p: Page): [number, number?] => {
  const n = (share: number) => Math.round((PURSE(p) * share * ROOM) / 5000) * 5000;
  return p.ask ? [n(UNTIL.again)] : [n(UNTIL.build), n(UNTIL.again - UNTIL.repair)];
};
/**
 * A conversation is read again, whole, at every step: a long one costs more for its past than for its work. Past this
 * size the designer gets up and comes back to the desk as it stands, best just after writing something down.
 */
const HEAVY = 110_000;
const CUT = (done: number) => `(Your last answer grew longer than one answer may be, its thinking included, and was cut off. ${done ? "What is answered here was done; what came after it was not kept. Go on from there, in shorter pieces." : "Nothing of it was kept. Decide now, and write it down."})`;
const USED = 12;
/** One line each: what other businesses' pages were made of, so this one is not the same. */
const ideasElsewhere = (ws: string, locale: string) =>
  (db().prepare("SELECT p.plan, w.locale FROM site_pages p JOIN workspaces w ON w.id = p.workspace_id WHERE p.workspace_id != ? AND p.status IN ('ready','live') AND p.plan != '' ORDER BY p.updated_at DESC LIMIT 60").all(ws) as { plan: string; locale: string }[])
    .filter((r) => r.locale === locale)
    .map((r) => ideaOf(r.plan))
    .filter(Boolean)
    .slice(0, USED);
/** The colours that own other businesses' pages, and what each comes from. */
const coloursElsewhere = (ws: string, locale: string) => {
  const all = (db().prepare("SELECT p.plan, w.locale FROM site_pages p JOIN workspaces w ON w.id = p.workspace_id WHERE p.workspace_id != ? AND p.status IN ('ready','live') AND p.plan != '' ORDER BY p.updated_at DESC LIMIT 60").all(ws) as { plan: string; locale: string }[]).filter((r) => r.locale === locale);
  return all.map((r) => colourOf(r.plan)).filter(Boolean).slice(0, USED);
};
export function colourOf(plan: string) {
  try {
    const c = (JSON.parse(plan) as { colours?: { owns?: string; from?: string } }).colours;
    return c?.owns ? `${c.owns}${c.from ? ` (${c.from.trim().slice(0, 60)})` : ""}` : "";
  } catch {
    return "";
  }
}
export function ideaOf(plan: string) {
  try {
    return String((JSON.parse(plan) as { idea?: string }).idea ?? "").trim();
  } catch {
    return "";
  }
}

class Stopped extends Error {}

/** What was found when the first version was tried, and is still there. */
const flawed = (p: Page) => {
  const left = p.faults.filter((f) => f.level !== "note");
  return left.length ? `\n\nAND WHEN THE PAGE WAS TRIED, THIS WAS FOUND (put it right in the same round):\n${saysFaults(left)}` : "";
};

/** Pictures the owner looked at and said no to. */
const refused = (p: Page) => picturesOf(p.id).filter((x) => byModel(x) && x.approved === false);
const saysRefused = (no: Kept[]) => (no.length ? `\n\nPICTURES THE OWNER SAID NO TO, AND WHY:\n${no.map((x) => `- ${x.name}: ${x.note || "it does not look like that at my place"}`).join("\n")}\nMake each again so that it is true to what they say (the same name replaces it), or do without it. A picture they refused never stays.` : "");

/** What a visitor would stumble on, found by code. */
async function goOver(page: Page, desk: Desk): Promise<Fault[]> {
  const w = workOf(page, desk), read = readPage(w.files, w.facts, w.pictures, desk.told, asBuilt(page.wish, desk.plan())).faults;
  return read.some((f) => f.level === "stop") ? read : [...read, ...(await tryPage(w)), ...((await desk.glance?.()) ?? [])];
}
const has = (f: Fault[], ...levels: Fault["level"][]) => f.some((x) => levels.includes(x.level));
const flaws = (f: Fault[]) => f.filter((x) => x.level === "fix").length;
/**
 * What there is to show when the work has ended. Broken, or left in the middle with more flaws than the version that
 * stood before it: then that version it is, looked over again (a picture of it may be gone since).
 */
async function standing(page: Page, desk: Desk, o: { whole: boolean; found?: Fault[] }): Promise<Fault[]> {
  const faults = o.found ?? (await goOver(page, desk)), p = getPage(page.ws, page.id);
  if (!p?.stood || !(has(faults, "stop") || (!o.whole && flaws(faults) > flaws(p.faults)))) return faults;
  savePage(p.id, { files: p.stood });
  return goOver(page, desk);
}

async function make(page: Page) {
  const { ws, id } = page;
  await layOut(page);
  const desk = Object.assign(deskOf(page), { lift: await canLift() }), locale = desk.facts.locale, photos = desk.pictures().some((p) => p.origin === "owner");
  let round: Stage | null = null, last = "";
  const purse = PURSE(page), gone = () => used("task", ws, { task: taskOf(page) }) / purse;
  const tools = inTurn(workshopTools(desk), (name) => {
    if (!getPage(ws, id)) throw new Stopped("the page was deleted");
    last = name;
    const s = STAGE[name];
    if (s) savePage(id, { stage: round ?? s });
  });
  const system = method({ locale, wish: page.wish, used: ideasElsewhere(ws, locale), colours: coloursElsewhere(ws, locale), aiPictures: !!desk.draw, ownerPhotos: photos, products: desk.pictures().some((p) => p.sold), lift: desk.lift, stranger: !!desk.stranger, lookUp: !!desk.lookUp, room: roomFor(page) });
  const all = tools.map((t) => t.name);
  /** One conversation, until the designer is done (true) or this part's money is (false); null when there was not enough to begin one. `desk`: it starts from what is there already. */
  const talk = async (part: keyof typeof STEPS, o: { say: string; until: number; desk: boolean }) => {
    const from = gone(), until = o.until, left = () => (until - gone()) * purse * ROOM;
    let said: { all: number; thought: number } | undefined, sat = 0, answers = 0, at = from, anew = 0, over = false;
    /**
     * A part ends with the answer that comes nearest to its end. And no answer is begun that the purse is not likely to
     * carry: one cut off by the budget in its middle is paid for, and what it was writing is lost. The budget holds back
     * the price of reading the whole conversation anew, whether that will be needed or not, so that has to be there too.
     */
    const enough = (tokens = 0) => {
      const g = gone();
      if (g > at) [answers, at] = [answers + 1, g];
      const next = answers ? (g - from) / answers : FIRST / purse, held = tokens * anew;
      const bought = /^(make_picture|cut_out|touch_up)$/.test(last);
      return (over = (bought ? g >= Math.min(1, until + PLACING) : g + next / 2 >= until) || (1 - g - next * 0.8) * purse < LOOK + held);
    };
    if (enough()) return null;
    const went = await thinking((model) => {
      anew = pricesOf(model).cacheWrite / 1e6;
      return runToolLoop({
        workspaceId: ws, feature: "site:build", model, system, keepSystem: true, history: [{ role: "user", content: `${brief(page, desk)}\n\n${o.say}\n\n${tally(left())}` }], tools,
        maxIterations: STEPS[part], effort: part === "repair" ? "medium" : "high", outputTask: "page", onCut: CUT,
        enough,
        onAnswer: (s) => void (said = s),
        note: () => tally(left(), said),
        stages: {
          key: (tokens = 0) => String(tokens > HEAVY * (/^(write|edit)_file$/.test(last) ? 1 : 1.4) ? ++sat : sat),
          tools: (k) => (k === "0" && !o.desk ? null : all),
          card: async () => `${asLeft(page, desk)}\n\n${sat ? "All of this is your own work. You got up for a moment, and what you saw and thought before is no longer in front of you: look at the page, then go on with what is asked above." : "Now do what is asked above."}`,
        },
      });
    });
    return !over && !went.stopped;
  };
  /** Until nothing of these kinds is left, or two repairs did not help. */
  const settle = async (share: number, ...levels: Fault["level"][]): Promise<Fault[]> => {
    let faults = await goOver(page, desk);
    for (let i = 0; i < 2 && has(faults, ...levels) && gone() < share; i++) {
      const went = await talk("repair", { desk: true, until: share, say: `THE PAGE WAS TRIED BEFORE IT IS SHOWN TO THE OWNER, AND THIS WAS FOUND:\n${saysFaults(faults)}\n\nPut it right without losing what the page is. Look at what you changed, then hand_in.` });
      if (went === null) break;
      faults = await goOver(page, desk);
    }
    return faults;
  };

  const now0 = getPage(ws, id)!;
  if (now0.ask && !now0.eyes) {
    // A change the owner asked for: the page stays what it is.
    await talk("change", { desk: true, until: UNTIL.again, say: `${now0.wrong ? saysWrong(now0.ask, now0.wrong.spot) : `THE OWNER HAS SEEN THE PAGE AND ASKS, IN THEIR WORDS:\n"${now0.ask}"\n\nDo exactly this, and do it well; everything they did not mention stays as it is. If it can be understood in two ways, take the one that serves the page.`}${saysRefused(refused(now0))}${now0.facts.moved ? `\n\nTHE OWNER'S SERVICES HAVE CHANGED SINCE THE PAGE WAS BUILT: ${now0.facts.moved}.` : ""}${lostOn(now0, desk.facts, desk.pictures()).some((k) => k.startsWith("img")) ? "\n\nThe owner took back a photo that is on the page, so it is gone: fill its place with something else." : ""}\n\nLook at the result on a phone and on a computer, then hand_in.` });
    return await finish(page, await settle(UNTIL.last, "stop", "fix"));
  }
  if (!now0.eyes) {
    const going = now0.tries > 1 && (now0.plan || now0.files.body);
    await talk("build", { desk: !!going, until: UNTIL.build, say: going ? `You were interrupted in the middle of this page. Go on from here until hand_in says everything works and you would sign it.` : `Build this business's page. You are finished when hand_in says everything works and you would sign it.` });
    if (!getPage(ws, id)!.files.body.trim()) throw new Error("the designer ended without a page");
    // Only what is broken is put right before someone else looks: the rest is done in the same round as what they see, not in a conversation of its own.
    const faults = await settle(UNTIL.repair, "stop");
    savePage(id, { faults, ...(has(faults, "stop") ? {} : { stood: getPage(ws, id)!.files }) });
  }
  // Someone else's eyes, and one more round.
  const before = getPage(ws, id)!;
  round = "eyes";
  savePage(id, { stage: "eyes" });
  let eyes: Eyes | null = before.eyes ? (JSON.parse(before.eyes) as Eyes) : null;
  if (!eyes) {
    eyes = await freshEyes(page, workOf(page, desk)).catch((e) => {
      if (isBudgetStop(e)) throw e;
      console.warn("[atelier] eyes:", ws, (e as Error).message);
      return null;
    });
    if (eyes) savePage(id, { eyes: JSON.stringify(eyes) });
  }
  if (eyes) {
    round = "again";
    const whole = await talk("again", { desk: true, until: UNTIL.again, say: `${saysEyes(eyes)}${flawed(before)}\n\nOne more round. They saw what a visitor sees, so where they did not understand, the page did not say it. Put right first, all in one answer, what an edit puts right: that stands, whatever comes after. Then take what would lift the page most. Where you disagree, make the page so clear that nobody would say it again. ${BRAVER(asBuilt(page.wish, before.plan))} Look at everything again on a phone and on a computer, then hand_in.` }).catch((e) => {
      if (!isBudgetStop(e)) throw e;
      return false;
    });
    return await finish(page, await standing(page, desk, { whole: !!whole, found: await settle(UNTIL.last, "stop", "fix") }));
  }
  return await finish(page, await settle(UNTIL.last, "stop", "fix"));
}

async function finish(page: Page, faults: Fault[]) {
  const { ws, id } = page, p = getPage(ws, id);
  if (!p) return;
  // A picture the owner refused is still there: the page is not what they asked for.
  const no = new Set(refused(p).map((x) => x.name)), still = onPage(p.files, picturesOf(id)).filter((x) => no.has(x.name));
  if (still.length) faults = [{ level: "stop", what: `the owner said no to these pictures and they are still on the page: ${still.map((x) => x.name).join(", ")}` }, ...faults];
  if (has(faults, "stop")) {
    console.error("[atelier] a page that does not stand:", ws, id, faults.filter((f) => f.level === "stop").map((f) => f.what).join(" | ").slice(0, 800));
    savePage(id, { status: "failed", stage: "", faults });
    const fell = gaveUp(ws);
    logActivity(ws, "site", wsText(ws, fell ? "sitePage.err.fell" : p.ask ? "sitePage.activity.failedChange" : "sitePage.activity.failed"), { page: id });
    await tellOwner(ws, fell ? "fell" : p.ask ? "failedChange" : "failed");
    return;
  }
  // What nobody uses is not kept.
  const used = new Set(onPage(p.files, picturesOf(id)).map((x) => x.name));
  for (const x of picturesOf(id)) if (!used.has(x.name) && x.origin !== "owner") dropPicture(p, x.name);
  for (const f of faults.filter((x) => x.level === "fix")) console.warn("[atelier] left on the page:", ws, id, f.what);
  await cover(workOf(p)).then((jpg) => keepCard(p, jpg)).catch((e) => console.warn("[atelier] share picture:", ws, (e as Error).message));
  if (!getPage(ws, id)) return;
  savePage(id, { status: "ready", stage: "", faults, facts: { services: workOf(p).facts.services } });
  passOver(p);
  const news = p.wrong ? "fixed" : p.ask ? "changed" : "ready";
  logActivity(ws, "site", wsText(ws, `sitePage.activity.${news}`), { page: id });
  await tellOwner(ws, news);
}

// ---- In the background ---------------------------------------------------------------------------------------------

const TRIES = 3;
/** Pages made at the same time on this server: each opens a browser and keeps pictures in memory. */
const AT_ONCE = () => Number(process.env.SITE_PAGE_AT_ONCE) || 2;
const jobs = new Map<string, Promise<void>>();
const line: (() => void)[] = [];
let busy = 0;
const turn = async () => {
  if (busy >= AT_ONCE()) await new Promise<void>((go) => line.push(go));
  busy++;
};
const done = () => {
  busy--;
  line.shift()?.();
};
export const pageDone = (id: string) => jobs.get(id) ?? Promise.resolve();
export const isWorking = (id: string) => jobs.has(id);

function start(page: Page) {
  if (jobs.has(page.id)) return;
  const job = apart(async () => {
    await turn();
    try {
      const p = getPage(page.ws, page.id);
      if (!p || p.status !== "making") return;
      savePage(p.id, { tries: p.tries + 1 });
      // One page is one piece of work for the budget, however many conversations and restarts it takes.
      setCap("task", taskOf(p), PURSE(p), "atelier");
      await withBudgetScope({ task: taskOf(p) }, () => make({ ...p, tries: p.tries + 1 }));
    } catch (e) {
      if (e instanceof Stopped) return;
      console.error("[atelier]", page.ws, page.id, (e as Error).message);
      // Stopped by its budget, or by a fault of ours: if what stands works it is shown, otherwise it is not.
      const p = getPage(page.ws, page.id);
      if (!p) return;
      const faults = p.files.body.trim() ? await standing(p, deskOf(p), { whole: false }).catch((): Fault[] => [{ level: "stop", what: (e as Error).message }]) : [{ level: "stop" as const, what: (e as Error).message }];
      await finish(p, faults);
    } finally {
      setCap("task", taskOf(page), null);
      done();
    }
  }).finally(() => jobs.delete(page.id));
  jobs.set(page.id, job);
}

/** The owner's press: a page from nothing, or a change to the one they are looking at. */
export function buildPage(ws: string, o: { ask?: string; from?: string; /** `ask` is something that does not work. */ wrong?: Page["wrong"] } = {}): Page {
  if (!workshopOn(ws)) throw new UserError("err.notFound", undefined, 404);
  const ours = o.wrong?.ours; // whoever pays for it decided already
  if (locked(ws) && !ours) throw new UserError(o.from ? "sitePage.lockedLive" : "sitePage.locked", undefined, 402);
  assertAi(ws);
  if (pagesOf(ws).some((p) => p.status === "making")) throw new UserError("sitePage.err.busy", undefined, 409);
  if (gaveUp(ws) && !ours) throw new UserError("sitePage.err.fell", undefined, 402);
  const left = counted(ws), short = lacks(ws, o.wrong ? "fixes" : o.from ? "changes" : "builds");
  if (o.from) {
    const from = getPage(ws, o.from);
    if (!from || !["ready", "live", "old"].includes(from.status)) throw new UserError("err.notFound", undefined, 404);
    // Nothing written, but a picture refused, or services that changed: that is what there is to do.
    const ask = o.ask?.trim() || (refused(from).length ? wsText(ws, "sitePage.ask.pictures") : factsFor(from).stale ? wsText(ws, "sitePage.ask.facts") : "");
    if (!ask) throw new UserError("sitePage.err.ask");
    if (!ours && (o.wrong ? !left.fixes : !left.changes)) throw new UserError(o.wrong ? "sitePage.err.fixes" : "sitePage.err.changes", { n: LIMITS()[o.wrong ? "fixes" : "changes"] }, 402);
    if (short && !ours) throw refuse(ws, short);
    const p = newPage(ws, { from, ask: ask.slice(0, 2000), wrong: o.wrong });
    start(p);
    return p;
  }
  if (!left.builds) throw new UserError("sitePage.err.builds", undefined, 402);
  if (short) throw refuse(ws, short);
  if (canDraw() && !aiChoice(ws)) throw new UserError("sitePage.err.choose");
  const f = factsOf(ws);
  if (!f.phone.trim() && !f.email.trim()) throw new UserError("sitePage.err.contact");
  const p = newPage(ws);
  start(p);
  return p;
}

/** After a restart: a page that was being made goes on. One that fell three times is what it was before its last round, or it is given up, and says so. */
export function resumePages() {
  const cut = pagesBeingMade();
  for (const p of cut) {
    if (p.tries < TRIES) start(p);
    else if (p.stood) {
      savePage(p.id, { files: p.stood });
      const w = workOf(getPage(p.ws, p.id)!);
      void finish(p, [...readPage(w.files, w.facts, w.pictures, toldOf(p.ws), asBuilt(p.wish, p.plan)).faults.filter((f) => f.level === "stop"), ...p.faults]);
    } else void finish(p, [{ level: "stop", what: "started three times and never finished" }]);
  }
  return cut.length;
}

/** The pictures on it that were made with AI: each waits for the owner's yes. */
export const toApprove = (p: Page) => onPage(p.files, picturesOf(p.id)).filter(byModel);

/** Online, once the owner said yes to every picture made with AI that is on it. An earlier version can come back the same way. */
export function publishPage(ws: string, id: string): Page {
  const p = getPage(ws, id);
  if (!workshopOn(ws) || !p || !["ready", "live", "old"].includes(p.status)) throw new UserError("err.notFound", undefined, 404);
  if (asleep(p)) throw new UserError("sitePage.monthOver", undefined, 402);
  const waiting = toApprove(p).filter((x) => x.approved !== true).length;
  if (waiting) throw new UserError("sitePage.err.approve", { n: waiting }, 409);
  if (has(p.faults, "stop")) throw new UserError("sitePage.err.broken", undefined, 409);
  tx(db(), () => {
    db().prepare("UPDATE site_pages SET status = 'old' WHERE workspace_id = ? AND status = 'live' AND id != ?").run(ws, id);
    db().prepare("UPDATE site_pages SET status = 'live', updated_at = ? WHERE id = ?").run(now(), id);
    passOver(p);
  });
  saveSiteSettings(ws, { enabled: true });
  forgetOldPages(ws);
  if (p.status !== "live") logActivity(ws, "site", wsText(ws, "sitePage.activity.live"), { page: id });
  return getPage(ws, id)!;
}
/** Back to the standard page. This one is kept, and can be put online again. */
export function takeDown(ws: string) {
  db().prepare("UPDATE site_pages SET status = 'old', updated_at = ? WHERE workspace_id = ? AND status = 'live'").run(now(), ws);
}
