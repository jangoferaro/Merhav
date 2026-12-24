import { z } from "zod";
import { at } from "../atWork";
import { db, now } from "../db";
import { ENV } from "../env";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import { languageName } from "../../shared/locale";
import { parseProfile } from "../../shared/profile";
import { getSiteContent, getSiteSettings } from "./site";
import { gbpChosen } from "./gbp";
import { keepToTold, slots } from "./facts";
import { givenLine } from "./given";

/**
 * The Google kit: for a business with no Google Business Profile, the team prepares every field the
 * owner will be asked for, so opening the profile is a few minutes of copy and paste. Google lets only
 * the owner create and verify it, so we don't do that part; once verified, the owner connects it here.
 */

const Kit = z.object({
  name: z.string().describe("the business name exactly as customers see it on the sign or the door; no keywords, city or slogans added (Google forbids it)"),
  category: z.string().describe("the single best primary category, worded as Google shows categories in this language (e.g. 'מספרה', 'Parrucchiere')"),
  moreCategories: z.array(z.string()).max(3).describe("up to three additional categories that truly apply"),
  description: z.string().describe("the 'from the business' description: up to 700 characters, plain and specific, what they do and for whom, no links, phone numbers, prices, promotions or ALL CAPS"),
  services: z.array(z.string()).max(15).describe("the services to list, short names"),
  firstPost: z.string().describe("a first update to publish once the profile is live: 2-4 short warm lines, no invented offers, prices or dates"),
  photos: z.array(z.string()).max(5).describe("the photos to take with the phone for the profile, each a short concrete instruction (the entrance from the street, the work space, the owner at work...)"),
});
export type GoogleKit = z.infer<typeof Kit> & { phone: string; website: string; hours: string; address: string; serviceArea: string; createdAt: number };

export function googleKitNeeded(ws: string) {
  return !gbpChosen(ws);
}

export function getGoogleKit(ws: string): GoogleKit | null {
  const r = db().prepare("SELECT kit FROM google_kits WHERE workspace_id = ?").get(ws) as { kit: string } | undefined;
  if (!r) return null;
  const kit = JSON.parse(r.kit) as GoogleKit;
  // Made before the business page went live (starting from nothing): the page's address joins once there is one.
  if (!kit.website) {
    const site = getSiteSettings(ws);
    if (site.enabled && ENV.publicUrl) kit.website = site.customDomain ? `https://${site.customDomain}` : `${ENV.publicUrl}/p/${site.slug}`;
  }
  return kit;
}

/** Prepares the kit (or again, when the owner asks after changing their details). */
export async function makeGoogleKit(ws: string): Promise<GoogleKit> {
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const locale = workspaceLocale(ws);
  const story = getSiteContent(ws).brief.story.trim();
  at("google-kit", "google-kit:facts");
  const out = await generateStructured({
    workspaceId: ws,
    feature: "google-kit",
    schema: Kit,
    system:
      `You prepare a small business's Google Business Profile, following Google's rules for names, categories and descriptions. Write in ${languageName(locale)}. ` +
      "Use only what is in the business's details below: never invent services, prices, awards or years in business. The profile stays up for years: no \"two weeks ago\" or \"just opened\" in the description.",
    prompt: [
      `Business: ${w.name}`,
      `About: ${w.business_description.slice(0, 2000)}${givenLine(ws)}`,
      ...(story ? [`How it started, in the owner's words: ${story}`] : []),
      `Services: ${p.services.map((s) => s.name).join(", ") || "-"}`,
      `Address: ${p.address || "-"} | Serves: ${p.serviceArea || "-"}`,
    ].join("\n"),
  });
  await keepToTold(ws, "google-kit", slots(out, "description", "firstPost"));
  const site = getSiteSettings(ws);
  const kit: GoogleKit = {
    ...out,
    phone: p.phone,
    website: site.customDomain ? `https://${site.customDomain}` : site.enabled && ENV.publicUrl ? `${ENV.publicUrl}/p/${site.slug}` : p.website,
    hours: p.hours,
    address: p.address,
    serviceArea: p.serviceArea,
    createdAt: now(),
  };
  db()
    .prepare("INSERT INTO google_kits (workspace_id, kit, created_at) VALUES (?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET kit = excluded.kit, created_at = excluded.created_at")
    .run(ws, JSON.stringify(kit), now());
  return kit;
}
