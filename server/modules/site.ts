import crypto from "node:crypto";
import { db } from "../db";
import { UserError } from "../errors";
import { assertFeature, workspacePlan } from "../plans";
import { parseProfile } from "../../shared/profile";
import { workspaceLocale } from "../locale";
import { getBookingSettings } from "./booking";
import { parseDuration } from "../../shared/booking";
import { publicPrivacy } from "../privacy";

type SiteRow = { id: string; name: string; site_slug: string | null; site_enabled: number; custom_domain: string | null };

const slugFrom = (name: string) =>
  `${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24) || "biz"
  }-${crypto.randomBytes(3).toString("hex")}`;

export function getSiteSettings(workspaceId: string) {
  let w = db().prepare("SELECT id, name, site_slug, site_enabled, custom_domain FROM workspaces WHERE id = ?").get(workspaceId) as SiteRow;
  if (!w.site_slug) {
    db().prepare("UPDATE workspaces SET site_slug = ? WHERE id = ?").run(slugFrom(w.name), workspaceId);
    w = db().prepare("SELECT id, name, site_slug, site_enabled, custom_domain FROM workspaces WHERE id = ?").get(workspaceId) as SiteRow;
  }
  return { slug: w.site_slug!, enabled: !!w.site_enabled, customDomain: w.custom_domain ?? "" };
}

const DOMAIN_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

export function saveSiteSettings(workspaceId: string, input: { enabled: boolean; slug?: string; customDomain?: string }) {
  const cur = getSiteSettings(workspaceId);
  const slug = (input.slug ?? cur.slug).toLowerCase().trim();
  if (!/^[a-z0-9][a-z0-9-]{2,40}$/.test(slug)) throw new UserError("err.siteSlug");
  const domain = (input.customDomain ?? cur.customDomain).toLowerCase().trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  if (domain && !DOMAIN_RE.test(domain)) throw new UserError("err.siteDomain");
  if (domain && domain !== cur.customDomain) assertFeature(workspaceId, "customDomain");
  try {
    db()
      .prepare("UPDATE workspaces SET site_enabled = ?, site_slug = ?, custom_domain = ? WHERE id = ?")
      .run(input.enabled ? 1 : 0, slug, domain || null, workspaceId);
  } catch {
    throw new UserError("err.siteTaken", undefined, 409);
  }
  return getSiteSettings(workspaceId);
}

export function workspaceBySite(slug: string): string | null {
  const w = db().prepare("SELECT id FROM workspaces WHERE site_slug = ? AND site_enabled = 1").get(slug.toLowerCase()) as { id: string } | undefined;
  return w?.id ?? null;
}

/** The business whose own domain this host is (www. or not). */
export function siteForHost(host: string): string | null {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  const w = db()
    .prepare("SELECT site_slug FROM workspaces WHERE site_enabled = 1 AND (custom_domain = ? OR 'www.' || custom_domain = ?)")
    .get(h, h) as { site_slug: string } | undefined;
  return w?.site_slug ?? null;
}

/** Everything the public page shows, from the profile and the workspace settings. */
export function publicSite(workspaceId: string) {
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as {
    name: string;
    business_description: string;
    profile: string;
  };
  const p = parseProfile(w.profile);
  const booking = getBookingSettings(workspaceId);
  const widget = db()
    .prepare("SELECT public_token FROM agents WHERE workspace_id = ? AND widget_enabled = 1 ORDER BY (role = 'manager') DESC, created_at LIMIT 1")
    .get(workspaceId) as { public_token: string } | undefined;
  const forms = db().prepare("SELECT slug FROM apps WHERE workspace_id = ? AND published = 1 ORDER BY updated_at DESC LIMIT 1").get(workspaceId) as
    | { slug: string }
    | undefined;
  return {
    business: w.name,
    locale: workspaceLocale(workspaceId),
    about: w.business_description.replace(/\[[^\]]*\]/g, "").trim(),
    // A duration shows only when the owner wrote one (not the default appointment length).
    services: p.services.filter((s) => s.name.trim()).map((s) => ({ name: s.name, price: s.price, minutes: s.duration ? parseDuration(s.duration, 0) : 0 })),
    hours: p.hours,
    address: p.address,
    serviceArea: p.serviceArea,
    phone: p.phone,
    email: p.email,
    website: p.website,
    reviewLink: p.reviewLink,
    faq: p.faq.filter((f) => f.q.trim() && f.a.trim()),
    bookingPath: booking.settings.enabled ? `/b/${booking.publicToken}` : null,
    externalBooking: p.bookingLink || null,
    contactFormPath: forms ? `/a/${forms.slug}` : null,
    widgetToken: widget?.public_token ?? null,
    branding: !workspacePlan(workspaceId).limits.removeBranding,
    privacy: publicPrivacy(workspaceId, widget ? `/privacy/w/${widget.public_token}` : forms ? `/privacy/a/${forms.slug}` : `/privacy/b/${booking.publicToken}`),
  };
}
