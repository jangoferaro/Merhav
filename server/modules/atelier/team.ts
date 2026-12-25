/**
 * What the team knows of the site our designer builds for this business, and what it may do about it for the owner: offer
 * it, gather what makes it good, start it, have something changed, and tell them what became of it. Where the work stands
 * is read from the pages each time, so nobody in the team offers or promises what is not so. A yes to new pictures out of
 * the owner's own photos, a yes to every picture made with AI, and going online stay theirs, on the screen. Where the
 * workshop is not open for a business (workshopOn), its team hears nothing of all this.
 */
import { z } from "zod";
import { ENV } from "../../env";
import { UserError } from "../../errors";
import type { ToolImpl } from "../../llm";
import { wsText } from "../../locale";
import { mailConfigured, sendMail } from "../../mailer";
import { logActivity, now } from "../../db";
import { ownerPhoto } from "../../profession/design/carry";
import { PRICES, SITE_PRICE } from "../../../shared/plans";
import { FARS, LOOKS, type Far, type Look } from "../../../shared/siteLook";
import { localHour } from "../nudges";
import { ownerChannel, ownerEmail, teamLead, writeToOwner } from "../ownerline";
import { getSiteContent, getSiteSettings } from "../site";
import { canDraw } from "./draw";
import { examplesFor } from "./examples";
import { waHref } from "./page";
import { addPhoto, aiChoice, asleep, chooseAi, chooseLook, factsFor, factsOf, freeMonth, freeUntil, keepWords, KINDS, livePage, localeOf, locked, markTrial, nextPage, pageOnline, pagesOf, photosOf, trialPages, wishOf, wordsOf, workshopOn, type Kind } from "./store";

/** The job is heavy (the browser, the picture model) and tells the owner through here: it is asked for only when it is needed. */
const job = () => import("./job");
const at = (path: string) => `${ENV.publicUrl ?? ""}${path}`;
const refused = (ws: string, e: unknown) => {
  if (e instanceof UserError) return wsText(ws, e.key, e.vars);
  throw e;
};

// ---- What they know ------------------------------------------------------------------------------------------------

/** The designer works for this business, and has built it nothing yet. */
export const noneYet = (ws: string) => workshopOn(ws) && !locked(ws) && !livePage(ws) && !nextPage(ws);
/** The designer has begun their site, or finished it: what they are asked for its texts now would come too late. */
export const begun = (ws: string) => workshopOn(ws) && !!(livePage(ws) ?? nextPage(ws));
/** A site can begin today. */
export async function mayBegin(ws: string) {
  if (!noneYet(ws)) return false;
  const j = await job();
  return !j.gaveUp(ws) && j.leftOf(ws).builds > 0;
}

const WAYS = "That is the only way a website is made here: never as an app in the app builder, never as a picture, never as a task for a specialist.";
/** How the owner hears that it is ready. */
const hears = (ws: string) => ({ wa: "They get a WhatsApp message when it is ready", mail: "They get an e-mail when it is ready", "": "It waits for them on that screen when it is ready" })[ownerChannel(ws)];

/** What a plan costs, for an owner who has to be on one first. */
const plans = (ws: string) => {
  const loc = localeOf(ws);
  return `${at("/plan")} (a month: ${(["starter", "pro", "business"] as const).map((k) => `${wsText(ws, `plan.name.${k}`)} ${PRICES[loc][k]}`).join(", ")}, ${loc === "it" ? "before VAT" : "VAT included"}; they press the one they want there, and we write back to arrange it; on the same screen they can buy the finished site as files, once, for ${SITE_PRICE[loc]}, and go on without a plan)`;
};
/** What they answered about pictures made with AI: nobody asks twice, and nobody promises the designer what they did not allow. */
const AI = { me: "new pictures of the owner out of their own photos too", things: "only of things and places, none of the owner", none: "none" } as const;

/** Where it stands, in a line anybody in the team may repeat; and what whoever talks with the owner does about it. */
async function stands(ws: string): Promise<{ is: string; todo: string }> {
  const j = await job(), live = livePage(ws), next = nextPage(ws), wait = j.waits(ws), n = j.leftOf(ws).changes;
  // What it costs them, and what is left: an owner asks for the price before anything else.
  const free = freeMonth(ws), mine = `part of their ${free ? "free month" : "plan"}`;
  // A site made in the free month: online in that month, and after it with a plan. Nobody may find that out only when it is gone.
  const month = freeUntil(ws), kept = "without one the standard page takes its place, and this site is kept as it is until they are";
  const stays = month && !month.over ? ` It is ${mine}, which ends on ${j.dayOf(ws, month.until)}. After that day it stays online only when they are on a plan (${plans(ws)}); ${kept}. Say so when they ask what it costs or how long it stays, plainly and never as a threat.` : "";
  const why = (key: "builds" | "changes" | NonNullable<typeof wait>["why"], date?: number) => `say why as it is: "${wsText(ws, `sitePage.err.${key}`, { n: j.LIMITS().changes, date: date ? j.dayOf(ws, date) : "" })}"`;
  const change = `What they want different goes to change_site_page, in their words. ${n ? `Changes are ${mine}, at no extra price; ${n} can still be asked for within these 30 days.` : `For now no change can begin; ${wait ? why(wait.why, wait.until) : why("changes")}${wait?.why === "trial" ? ` The plans: ${plans(ws)}.` : ""}`} What does not work or cannot be seen goes there too, with broken: true: putting that right is on us.`;
  const again = j.nextSite(ws), anew = ` A whole new site in its place: only when they ask for exactly that${j.leftOf(ws).builds ? "" : again ? `; the next one can begin from ${j.dayOf(ws, again)}, at no extra price, and none can be bought before that` : "; none can begin for now"}.`;
  const idea = (plan: string) => (j.ideaOf(plan) ? ` Its idea: ${j.ideaOf(plan)}.` : "");
  if (next?.status === "making")
    return {
      is: `${next.wrong ? "Something on it that did not work is being put right" : next.ask ? "A change to it is being made" : "It is being built"} right now, for ${Math.max(1, Math.round((now() - next.created) / 60e3))} minutes so far.`,
      todo: `A whole site takes about 45 minutes, a change less. Do not start anything else on it: what they send or wish for meanwhile comes in with a change, once it is ready. ${hears(ws)}; nothing goes online before they have seen it.`,
    };
  if (next) {
    const waiting = j.toApprove(next).filter((x) => x.approved !== true).length;
    if (asleep(next)) return { is: `A site was built for them in their free month, and never put online. That month is over.${idea(next.plan)}`, todo: `It is kept as it is, and goes online once they are on a plan: ${plans(ws)}. Until then visitors see the standard page.` };
    return {
      is: `A ${live ? "new version" : "site"} is ready and waits for the owner to look at it; it is not online yet.${idea(next.plan)}`,
      todo: `On that screen they scroll through it,${waiting ? ` say yes or no to each picture made with AI (${waiting} still wait for that),` : ""} and put it online with one press. You cannot do that for them (publish_business_page is only for the standard page). ${locked(ws) ? "Changes are for businesses on a paid plan, and this one is not on one now." : `${change} What they sent or asked for while it was being built is not on it yet: it goes into their next change.${anew}`}${stays}`,
    };
  }
  if (live) {
    const s = getSiteSettings(ws);
    if (asleep(live))
      return {
        is: `It was built in their free month, which is over, and they are on no plan: visitors see the standard page now, and the site is kept as it is.${idea(live.plan)}`,
        todo: `It is back online by itself the moment they are on a plan: ${plans(ws)}. Changes come with a plan too. Say it plainly when the site comes up; never say that it is lost.`,
      };
    return {
      is: `${!s.enabled ? "It is finished, and switched off now: publish_business_page puts it back online after a yes." : pageOnline(ws) ? `It is online: ${at(`/p/${s.slug}`)}.` : "It is finished, but visitors see the standard page, because there is no phone or e-mail for them to write to: ask for one, and save it with update_business_info."}${idea(live.plan)}`,
      todo: locked(ws)
        ? `It stays online. Changes and new sites are for businesses on a paid plan, and this one is not on one now: ${at("/plan")}`
        : `${change}${factsFor(live).stale ? " Their list of services has changed since it was built: offer to bring the site up to date." : ""}${anew}${stays}`,
    };
  }
  if (locked(ws))
    return {
      is: "It is for businesses on a paid plan, and this one is not on one yet.",
      todo: `When a website comes up, say so plainly, once, with that link${examplesFor(localeOf(ws)).length ? " (finished examples can be opened there)" : ""} and the plans: ${plans(ws)}. Never say that it has begun, or that it is free. Until then the standard page is theirs.`,
    };
  if (j.gaveUp(ws)) return { is: "We tried to build it, and it did not come out well enough to show. Our people are looking into it.", todo: "If it comes up, say so, and promise no day." };
  if (wait || !j.leftOf(ws).builds) return { is: "No new site can begin for this business at the moment.", todo: `If it comes up, ${wait ? why(wait.why, wait.until) : why("builds")}` };
  const b = getSiteContent(ws).brief, words = (["story", "praise", "different", "detail"] as const).filter((q) => !b[q].trim()), photos = photosOf(ws).length;
  const later = j.changesAfter(ws), sites = j.leftOf(ws).builds, first = [
    waHref(factsOf(ws), "") ? "" : "It cannot begin without a phone or an e-mail for customers to write to: ask for that first, and save it with update_business_info.",
    !canDraw() ? "" : aiChoice(ws) ? `Pictures made with AI: they have answered already (${AI[aiChoice(ws) as keyof typeof AI]}); do not ask again.` : "It cannot begin without their answer whether the designer may make pictures with AI (ai_pictures): once they want a site, ask that before anything else, so that their yes can start it at once.",
  ].filter(Boolean).join(" ");
  return {
    is: "None has been built for them yet, and it can begin now.",
    todo: `It is ${mine}, at no extra price, the pictures made for it too: ${sites === 1 ? "one new site" : `${sites} new sites`}${free ? "" : " in any 30 days"}${later ? `, and after it ${later < j.LIMITS().changes ? "at least " : ""}${later === 1 ? "one change" : `${later} changes`} to it in that time` : ""}.${month ? ` That month ends on ${j.dayOf(ws, month.until)}: after it the site stays online only with a paid plan; ${kept}. Say that together with the offer, in the same message. Changes to it, and further sites, come with a plan too: ${plans(ws)}.` : ""} It is one page, for phone and computer, with their services, prices, hours and contact details straight from the business profile (a price changed there changes on it too), and, when their number has WhatsApp, a button that opens a ready message there. Offer it in one line when they want a website or more customers, or find their page ordinary: once, never pushing. ${first} What makes it good is theirs: photos from their phone, of themselves, the place, the work and what they sell (${photos || "none"} so far; best added on that screen, many at once and in their full size; one they send here can go in too), and their own words (${words.length ? `still missing: ${words.join(", ")}` : "all there"}). Ask for one thing at a time, and begin without it when they would rather not wait. They may choose the kind of site and how far its idea goes${examplesFor(localeOf(ws)).length ? " (finished examples of the kinds can be opened on that screen: tell them so once)" : ""}, or leave both to the designer; what else they ask for on it goes along in their own words (wants)${wordsOf(ws) ? `, and this they have asked for already: "${wordsOf(ws)}"` : ""}. After a clear yes to exactly this, start it with build_site_page.`.replace(/ {2,}/g, " "),
  };
}

/** Whose work touches on websites: they hear of it whoever asks them. */
const HEARS = new Set(["ceo", "designer", "cmo", "creative", "brand", "seo", "copywriter"]);
/** `starts`: this agent talks with the owner now and holds the tools below. The others get a line, so that nobody offers to make a website in some other way. */
export async function sitePrompt(ws: string, agent: { id: string; catalog_key?: string }, o: { starts: boolean }): Promise<string> {
  if (!workshopOn(ws) || (!o.starts && !HEARS.has(agent.catalog_key ?? ""))) return "";
  const { is, todo } = await stands(ws), where = `the screen "${wsText(ws, "nav.site")}": ${at("/site")}`, you = agent.catalog_key === "designer" ? " (you)" : "";
  if (o.starts)
    return `The website of this business. Besides the standard page there is the best thing this team makes: our designer${you} builds a site for this one business, from an empty file, around an idea that fits nobody else. ${WAYS} The owner finds it on ${where}\n${is} ${todo}`;
  const lead = teamLead(ws);
  return `Websites: our designer${you} builds one for this business alone, from an empty file, on ${where}\n${is} Never offer to make a website or its code in this conversation: send the owner to that screen${lead && lead.id !== agent.id ? `, or to ${lead.name.split(" · ")[0]}, who can start it for them` : ""}.`;
}

// ---- What they can do ----------------------------------------------------------------------------------------------

/** Only in the owner's own conversation (agents.ts). */
export function siteTools(ws: string): ToolImpl[] {
  if (!workshopOn(ws)) return [];
  const screen = wsText(ws, "nav.site"), theirs = pagesOf(ws).find((p) => p.status === "ready" || p.status === "live"), open = !locked(ws);
  return [
    ...(open && nextPage(ws)?.status !== "making"
      ? [
          {
            name: "build_site_page",
            description: `Has our designer build this business a website of its own, from an empty file. Only after the owner clearly said yes to exactly this. It takes about 45 minutes, in the background; nothing goes online before they have seen it.${theirs ? " They have a site already: for a change use change_site_page." : ""}`,
            schema: z.object({ look: z.enum([...LOOKS, "designer"]).optional(), far: z.union(FARS.map((n) => z.literal(n)) as [z.ZodLiteral<Far>, z.ZodLiteral<Far>, ...z.ZodLiteral<Far>[]]).optional(), wants: z.string().max(1000).optional(), ai_pictures: z.enum(["things", "none"]).optional(), instead: z.boolean().optional() }),
            inputSchema: {
              type: "object",
              properties: {
                look: { type: "string", enum: [...LOOKS, "designer"], description: "the kind of site the owner chose, or plainly described. classic: calm and solid, no surprises. minimal: very little on the screen, all of it exact. professional: clear answers for whoever checks before calling. experience: visitors do something, not only read. different: does not look like a website, and is understood at once. tech: for a digital product or service. designer: they leave it to the designer. Leave it out when it could be more than one of these: the designer reads their own words" },
                far: { type: "integer", enum: [...FARS], description: "how far the idea may go, if they said. 1: as people expect in this trade, only well made. 2: that, with one surprise. 3: the whole site grows out of one idea. 4: an idea nobody has seen on a website" },
                wants: { type: "string", description: "what the owner asked for on the site, in their own words: what comes first, colours, what must not be there. It is added to what they wrote on the screen. Leave out when they asked for nothing" },
                ai_pictures: { type: "string", enum: ["things", "none"], description: "the owner's own answer, when they have not given it on the screen. things: the designer may make pictures of things and places with AI, and each is shown to them before it is used. none: only their photos. New pictures of themselves out of their own photos: only they can allow that, signed in, on the screen; if they want them, their photos and that yes come first, and then it is started" },
                ...(theirs ? { instead: { type: "boolean", description: "true only when the owner asked for a whole new site in place of the one they have" } } : {}),
              },
            },
            run: async (o: { look?: Look | "designer"; far?: Far; wants?: string; ai_pictures?: "things" | "none"; instead?: boolean }) => {
              if (theirs && !o.instead) return "Not started: they have a site already. For a change to it use change_site_page. Only if they want a whole new one in its place, ask them, and call this again with instead: true.";
              if (o.look || o.far) {
                const was = wishOf(ws);
                chooseLook(ws, { look: o.look === "designer" ? "" : o.look ?? was.look, far: o.far ?? was.far });
              }
              const wants = o.wants?.trim() ?? "", were = wordsOf(ws);
              if (!were.includes(wants)) keepWords(ws, `${were}\n${wants}`);
              // An answer they gave on the screen stands: another one would delete what was made of their photos.
              if (o.ai_pictures && !aiChoice(ws)) chooseAi(ws, o.ai_pictures, { text: "", by: "" });
              try {
                (await job()).buildPage(ws);
              } catch (e) {
                const why = refused(ws, e);
                if ((e as UserError).key === "sitePage.err.choose") return `Not started yet: whether the designer may make pictures with AI is the owner's to say. Ask them: only of things and places (ai_pictures: things), or none at all (ai_pictures: none)? If they also want new pictures of themselves, made out of their own photos, only they can allow it, signed in: ${at("/site")}. The button that starts it is there too.`;
                if ((e as UserError).key === "sitePage.err.contact") return "Not started yet: customers have no phone or e-mail to write to. Ask the owner for one, save it with update_business_info, and call this again.";
                return `Not started: ${why}`;
              }
              const n = photosOf(ws).length;
              return `The designer started, with ${n ? `${n} of their photos` : "no photos of theirs"}${canDraw() ? `; pictures made with AI: ${AI[aiChoice(ws) as keyof typeof AI] ?? "none"}` : ""}. What they send or allow from now on comes in only with a change, once it is ready: do not ask them for more now. It takes about 45 minutes. ${hears(ws)}: they look at it on the screen "${screen}" (${at("/site")}) and put it online there themselves. Nothing online has changed yet.`;
            },
          },
        ]
      : []),
    ...(open
      ? [
          {
            name: "add_site_photos",
            description: "Puts photos the owner sent in this conversation with the material for their website. Only photos they want on it. When people other than the owner can be recognised in one, first ask once whether those people agreed to be on the site. What goes on the site they see before it is online.",
            schema: z.object({ photos: z.array(z.object({ id: z.string().min(1).max(90), kind: z.enum(KINDS), about: z.string().max(200).optional() })).min(1).max(8) }),
            inputSchema: {
              type: "object",
              properties: {
                photos: {
                  type: "array",
                  items: { type: "object", properties: { id: { type: "string", description: "the id that stands in the owner's message, media:…" }, kind: { type: "string", enum: [...KINDS], description: "me: the owner. place: where they work. work: what they do or made. product: something they sell" }, about: { type: "string", description: "what it is, in their words; for something they sell, its name as in their services" } }, required: ["id", "kind"] },
                },
              },
              required: ["photos"],
            },
            run: async ({ photos }: { photos: { id: string; kind: Kind; about?: string }[] }) => {
              const no: string[] = [];
              let added = 0;
              for (const p of photos) {
                const id = p.id.replace(/^media:/, "").trim();
                try {
                  if (!ownerPhoto(ws, id)) throw new Error("not a photo the owner sent");
                  await addPhoto(ws, { id, kind: p.kind, about: p.about ?? "" });
                  added++;
                } catch (e) {
                  no.push(`${p.id}: ${e instanceof UserError ? wsText(ws, e.key, e.vars) : (e as Error).message}`);
                }
              }
              const all = photosOf(ws), have = KINDS.map((k) => [k, all.filter((x) => x.kind === k).length] as const).filter(([, n]) => n);
              return `${added ? `Added: ${added}.` : "Nothing was added."}${no.length ? ` Not added: ${no.join("; ")}.` : ""} The site has now: ${have.map(([k, n]) => `${k} ${n}`).join(", ") || "no photos"}.${nextPage(ws)?.status === "making" ? " The one being made now was begun without what is new here: that comes in with a change, once it is ready." : theirs ? " They come onto the site they have only with a change (change_site_page)." : ""}`;
            },
          },
        ]
      : []),
    ...(theirs
      ? [
          {
            name: "change_site_page",
            description: `Has the designer change something on the business's own page (its words, pictures, sizes, a part of it). Only what the owner asked for, in their words. The designer works in the background; the new version waits for the owner on the screen "${screen}", and nothing online changes until they put it there. broken: true when something on the page does not work or cannot be seen: putting that right is not counted among their changes.`,
            schema: z.object({ ask: z.string().min(3).max(2000), broken: z.boolean().optional() }),
            inputSchema: { type: "object", properties: { ask: { type: "string", description: "what the owner wants changed, as they said it" }, broken: { type: "boolean", description: "something on the page does not work, is hidden or is cut off (not a wish)" } }, required: ["ask"] },
            run: async ({ ask, broken }: { ask: string; broken?: boolean }) => {
              let left = 0;
              const from = pagesOf(ws).find((p) => p.status === "ready" || p.status === "live");
              if (!from) return "There is no page to change yet.";
              try {
                const j = await job();
                if (!broken) {
                  j.buildPage(ws, { from: from.id, ask });
                  left = j.leftOf(ws).changes;
                }
                else if (await j.putRight(ws, { from: from.id, ask })) return "Passed on to the people of the platform, who look at it themselves. Nothing was changed yet, and no time can be promised.";
              } catch (e) {
                return `Not started: ${refused(ws, e)}`;
              }
              return `The designer started.${broken ? " This is on us, and not counted among their changes." : left ? ` They can ask for at least ${left === 1 ? "one more change" : `${left} more changes`} within these 30 days.` : ""} ${hears(ws)}: they look at the new version on the screen "${screen}" (${at("/site")}) and put it online there themselves. Nothing online has changed yet.`;
            },
          },
        ]
      : []),
  ] as unknown as ToolImpl[];
}

// ---- What the owner hears ------------------------------------------------------------------------------------------

export type News = "ready" | "changed" | "fixed" | "failed" | "failedChange" | "fell" | "monthEnds" | "monthOver";
/** What became of it reaches them where they are: in their WhatsApp conversation with the team, where an answer finds its way, or else by mail. Never throws: the work itself is done. */
export async function tellOwner(ws: string, news: News) {
  try {
    const vars = { business: factsOf(ws).name, link: at(/^month/.test(news) ? "/plan" : "/site"), date: (await job()).dayOf(ws, freeUntil(ws)?.until ?? 0) }, text = wsText(ws, `sitePage.tell.${news}`, vars);
    // They may simply answer it, as long as the designer can do something about what they say.
    const open = /^(ready|changed|fixed)$/.test(news) && !locked(ws) && (await job()).leftOf(ws).changes > 0;
    if (await writeToOwner(ws, "site", open ? `${text}\n${wsText(ws, "sitePage.tell.reply")}` : text, { recorded: true })) return;
    const to = ownerEmail(ws);
    if (to && mailConfigured()) await sendMail({ to, subject: wsText(ws, "sitePage.tell.subject", vars), text });
  } catch (e) {
    console.error("[atelier] telling the owner:", ws, (e as Error).message);
  }
}

const SOON = 5 * 86_400_000;
/**
 * By the clock (scheduler.ts), in daytime: a site made in the free month goes back to the standard page when that month
 * ends without a plan (`asleep`). Its owner hears of it some days before, and again on the day: each once.
 */
export async function dueTrialPages() {
  for (const p of trialPages()) {
    const month = p.status === "live" ? freeUntil(p.ws) : null, h = localHour(p.ws);
    if (!month || h < 10 || h >= 19) continue;
    if (month.over ? p.trial < 3 : p.trial < 2 && month.until - now() < SOON) {
      markTrial(p.id, month.over ? 3 : 2);
      if (month.over) logActivity(p.ws, "site", wsText(p.ws, "sitePage.monthOver"), { page: p.id });
      await tellOwner(p.ws, month.over ? "monthOver" : "monthEnds");
    }
  }
}
