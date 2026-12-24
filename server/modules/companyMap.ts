import { db } from "../db";
import { ENV } from "../env";
import { wsText } from "../locale";
import { workspacePlan } from "../plans";
import { ADDON_KEYS, formatPrice, productPrice, soldIn } from "../../shared/addons";
import { workspaceLocale } from "../locale";
import { listAgents } from "./agents";
import { addonCatalog, sellable } from "./addons";
import { workshopOn } from "./atelier/store";
import { growReady } from "./grow";

/**
 * The CEO knows the whole company: who is on the team, what the plan includes, every add-on (on,
 * available to turn on, or coming), what is connected, and where each thing lives in the app. Built
 * from the live data each turn, so she never answers "who is that?" about her own team or product.
 */

const PAGES: { path: string; label: string; what: string }[] = [
  { path: "/dashboard", label: "nav.dashboard", what: "home: a box to ask the team for anything, what waits for the owner, the next step, and the brand, the site, the gallery and what goes up next at a glance" },
  { path: "/office", label: "nav.office", what: "the team at work, live; leaving the page does not stop anyone" },
  { path: "/gallery", label: "nav.gallery", what: "everything made for the business, by category (brand, site, posts, videos, pictures, articles, apps, documents): see it, download it, ask the team to change it" },
  { path: "/launch", label: "nav.launch", what: "the first-customers plan" },
  { path: "/business", label: "nav.business", what: "what the team knows about the business (a short conversation)" },
  { path: "/site", label: "nav.site", what: "the business's web page: address, look, putting it live, reading an existing site" },
  { path: "/brand", label: "nav.brand", what: "the logo (one can be made here), the colours and the letters" },
  { path: "/inbox", label: "nav.inbox", what: "customer conversations, and taking one over" },
  { path: "/calendar", label: "nav.calendar", what: "appointments and online booking" },
  { path: "/studio", label: "nav.studio", what: "makes a post, a story or a short video from a few words and the owner's photos; cuts a video of theirs into vertical clips with captions; films them with a teleprompter (the length they choose, the words lit in time) and makes the video only after they approve the words" },
  { path: "/social", label: "nav.social", what: "what went out and what goes up next on Facebook, Instagram and Google, messages to all customers on WhatsApp, reviews on Google" },
  { path: "/blog", label: "nav.blog", what: "articles for the blog on the site: written on a topic, corrected, put online, turned into a carousel" },
  { path: "/results", label: "nav.results", what: "numbers and results" },
  { path: "/apps", label: "nav.apps", what: "small apps the team builds for the business" },
  { path: "/agents", label: "nav.agents", what: "the team members and what each one does" },
  { path: "/brain", label: "nav.brain", what: "documents and knowledge the team answers from" },
  { path: "/outbox", label: "nav.outbox", what: "messages waiting for the owner's yes" },
  { path: "/plan", label: "nav.plan", what: "the plan, what is used and what is left this month, and the add-ons (turn one on here)" },
  { path: "/settings", label: "nav.settings", what: "WhatsApp, phone and the assistant; connecting Google, the social networks and invoices; who else works here, and a pause for the whole team; password and deleting the account" },
];

/** Whom we work for. Not every owner sells, and what is missing from a shop's list may simply not exist with them. */
const WHO = `Whom we work for: not only whoever sells. An owner may give a service and have nothing for a shelf, volunteer, run an association, a community, a club or a cause, live on donations, do it beside another job, and have no price, no premises and no fixed hours. That is a whole activity, not an unfinished business. Take it as it is told, save it with update_business_info, and don't ask again for what it doesn't have.
What helps such an owner: a page that says whom it is for and how to join, an easy way to write and fix a time, people who hear of it (neighbourhood groups, schools, community centres, the municipality, similar places), a reminder so that they come, volunteers and partners, stories told with permission; with donations, a plain word on what the money does.
Whoever has a skill and isn't sure how to give it hears the ways there are, with what each asks of them, and chooses: by the hour, a package or a subscription, a group or a workshop, online, a service to other businesses, a talk, together with a school or a community centre, for free or for a donation to begin with. Say which you would begin with and why. Opening a business, registering an association, receipts and tax: for an accountant or a lawyer; state no rule yourself.`;

export function companyMapPrompt(ws: string) {
  const loc = workspaceLocale(ws);
  const base = ENV.publicUrl ?? "";
  const p = workspacePlan(ws);
  const team = listAgents(ws)
    .map((a) => `- ${a.name}${a.department ? ` (${a.department})` : ""}: ${(a.description || a.role).replace(/\s+/g, " ").slice(0, 90)}`)
    .slice(0, 40);
  const { canBuy } = addonCatalog(ws);
  const pay = growReady();
  const addons = ADDON_KEYS.filter((k) => soldIn(k, loc)).map((k) => {
    const s = p.addons[k];
    const state = s.active
      ? "ON"
      : !sellable(k)
        ? "coming soon"
        : canBuy
          ? `off; can be turned on at ${base}/plan (${formatPrice(productPrice(k, loc), loc)}/month)${pay ? "" : ", by contacting us from that page"}`
          : p.trial
            ? `off; can be added at ${base}/plan once the free trial ends (${formatPrice(productPrice(k, loc), loc)}/month)`
            : `off; comes with a paid plan, at ${base}/plan`;
    return `- ${wsText(ws, `addons.${k}.name` as never)}: ${wsText(ws, `addons.${k}.desc` as never)} [${state}]`;
  });
  const w = db().prepare("SELECT owner_whatsapp, site_enabled FROM workspaces WHERE id = ?").get(ws) as { owner_whatsapp: string; site_enabled: number } | undefined;
  const google = !!db().prepare("SELECT 1 FROM google_accounts WHERE workspace_id = ? LIMIT 1").get(ws);
  const connected = [
    `owner's WhatsApp line: ${w?.owner_whatsapp ? "connected" : "not set"}`,
    `business web page: ${w?.site_enabled ? "live" : "not live yet"}`,
    `Google (calendar, Gmail): ${google ? "connected" : "not connected"}`,
  ];
  return [
    "You are the CEO and you know the whole company. Use this to answer about anything in it, point to the exact page with its link, and never say you don't know a team member, a feature or a page listed here.",
    `Plan: ${p.plan}${p.trial ? " (free trial)" : ""}.`,
    `The team:\n${team.join("\n") || "- (not set up yet)"}`,
    `Add-ons:\n${addons.join("\n")}`,
    `Connected: ${connected.join("; ")}.`,
    WHO,
    `The app (${base}). On every page: a thin bar at the top says what is being made now, what waits for the owner and what goes up next, and "${wsText(ws, "create.open")}" in the menu makes something new.\n${PAGES.map((x) => `- ${wsText(ws, x.label as never)} ${base}${x.path}: ${x.path === "/site" && workshopOn(ws) ? "the website our designer builds for this business alone (kinds of site, their photos, starting it, changes), and the standard web page: address, putting it live" : x.what}`).join("\n")}`,
  ].join("\n");
}
