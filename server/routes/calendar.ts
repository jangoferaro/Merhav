import { getBrandKit } from "../modules/brandkit";
import { hideAccessSecretsDeep } from "../modules/accessSecrets";
import { Router } from "express";
import { actorFromRequest, assertCanApprove } from "../authority";
import { z } from "zod";
import { db, now } from "../db";
import { requireAuth, ipBucket, rateLimit } from "../auth";
import {
  availability,
  bookableServices,
  createBooking,
  getBookingSettings,
  listBookings,
  MAX_CUSTOMER_SEATS,
  moveBooking,
  saveBookingSettings,
  setBookingStatus,
  SettingsSchema,
  workspaceByBookingToken,
} from "../modules/booking";
import { workspaceLocale, tr, wsText } from "../locale";
import { publicPrivacy } from "../privacy";
import { h, isOwnerUser, long, ws } from "./util";
import { ownerOnly as ownerOnlyMw } from "./util";
import * as sched from "../modules/schedule";
import * as lodging from "../modules/lodging";
import { workspacePlan } from "../plans";
import { requestCallback } from "../modules/leadCallback";
import { addToWaitlist, listWaitlist, removeFromWaitlist, WaitInput } from "../modules/waitlist";
import { languageAllowance, setSiteLanguages, translateSite, translationStatus } from "../modules/siteLanguages";
import { SITE_LANGS, siteLangOptions } from "../../shared/siteLangs";
import { pageOnline } from "../modules/atelier/store";
import { getSiteContent, getSiteSettings, publicSite, saveSiteContent, saveSiteSettings, workspaceBySite } from "../modules/site";
import { writeSite } from "../modules/siteDesign";
import { checkView, freshCheck, isDesigned, OWNERS, publishSite, setContact, startCheck, visiblePage } from "../modules/siteInspect";
import { getMedia, mediaPath } from "../modules/studio";
import { freshBusy } from "../modules/google";
import { during } from "../modules/now";
import { imageGenReady } from "../modules/studio/imagegen";
import { UserError } from "../errors";
import { noLinks } from "../../shared/noLinks";
import { addDays, utcToZoned } from "../../shared/booking";
import { localeInfo } from "../../shared/locale";

export const calendar = Router();

const BookingBody = z.object({
  service: z.string().max(120).default(""),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  customer_name: z.string().min(1).max(120),
  phone: z.string().max(40).default(""),
  email: z.string().max(120).default(""),
  notes: z.string().max(1000).default(""),
  // 7D.13-B: a staff member (name or id) and more services in the same visit; seats in a group session.
  staff: z.string().max(80).optional(),
  add_services: z.array(z.string().max(120)).max(4).optional(),
  seats: z.number().int().min(1).max(50).optional(),
});

// ---- The business's side --------------------------------------------------

calendar.get(
  "/calendar",
  requireAuth,
  h((req, res) => {
    const { settings, publicToken } = getBookingSettings(ws(req));
    const from = now() - 864e5;
    res.json({ settings, publicToken, services: bookableServices(ws(req)), bookings: listBookings(ws(req), from, from + 15 * 864e5), waitlist: listWaitlist(ws(req)) });
  })
);

calendar.post(
  "/calendar/waitlist",
  requireAuth,
  h((req, res) => {
    res.json(addToWaitlist(ws(req), WaitInput.parse(req.body)));
  })
);

calendar.delete(
  "/calendar/waitlist/:id",
  requireAuth,
  h((req, res) => {
    removeFromWaitlist(ws(req), req.params.id);
    res.json({ ok: true });
  })
);

calendar.put(
  "/calendar/settings",
  requireAuth,
  h((req, res) => {
    res.json(saveBookingSettings(ws(req), SettingsSchema.parse(req.body)));
  })
);

calendar.get(
  "/calendar/availability",
  requireAuth,
  h(async (req, res) => {
    await freshBusy(ws(req));
    const date = String(req.query.date ?? "");
    res.json(availability(ws(req), { fromDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined, days: 1, service: String(req.query.service ?? "") || undefined, staff: String(req.query.staff ?? "") || undefined }));
  })
);

calendar.post(
  "/calendar/bookings",
  requireAuth,
  h((req, res) => {
    const b = BookingBody.parse(req.body);
    // The owner may book outside the online rules (e.g. a late slot), but never on top of another booking.
    res.json(createBooking(ws(req), { ...b, source: "manual" }, { ignoreRules: true }));
  })
);

calendar.patch(
  "/calendar/bookings/:id",
  requireAuth,
  h(async (req, res) => {
    const { status } = z.object({ status: z.enum(["confirmed", "cancelled", "completed", "no_show"]) }).parse(req.body);
    // 7D.13: confirming a booking request that waits for approval is the owner's (or a granted staff member's).
    const cur = db().prepare("SELECT status FROM bookings WHERE id = ? AND workspace_id = ?").get(req.params.id, ws(req)) as { status: string } | undefined;
    if (cur?.status === "pending" && status === "confirmed") assertCanApprove(ws(req), actorFromRequest(req), "bookings", `confirm booking ${req.params.id}`);
    res.json(await setBookingStatus(ws(req), req.params.id, status));
  })
);

// ---- 7D.13-B: staff, services, rooms, time off; lodging units and stays ------------------------------
// The set-up (who works, what is sold, which rooms) is the owner's; time off, stays and moves are the team's.

calendar.get(
  "/calendar/setup",
  requireAuth,
  h((req, res) => {
    const w = ws(req);
    res.json({
      staff: sched.listStaff(w, true),
      services: sched.listServices(w, true),
      rooms: sched.listRooms(w, true),
      timeoff: sched.listTimeOff(w, now() - 864e5),
      units: lodging.listUnits(w, true),
      stays: lodging.listStays(w),
      pro: sched.proMode(w),
    });
  })
);
const idParam = (req: { params: Record<string, string> }) => req.params.id;
calendar.post("/calendar/staff", requireAuth, ownerOnlyMw, h((req, res) => res.json(sched.saveStaff(ws(req), sched.StaffInput.parse(req.body)))));
calendar.put("/calendar/staff/:id", requireAuth, ownerOnlyMw, h((req, res) => res.json(sched.saveStaff(ws(req), sched.StaffInput.parse(req.body), idParam(req)))));
calendar.delete("/calendar/staff/:id", requireAuth, ownerOnlyMw, h((req, res) => (sched.retire(ws(req), "staff", idParam(req)), res.json({ ok: true }))));
calendar.post("/calendar/services", requireAuth, ownerOnlyMw, h((req, res) => res.json(sched.saveService(ws(req), sched.ServiceInput.parse(req.body)))));
calendar.put("/calendar/services/:id", requireAuth, ownerOnlyMw, h((req, res) => res.json(sched.saveService(ws(req), sched.ServiceInput.parse(req.body), idParam(req)))));
calendar.delete("/calendar/services/:id", requireAuth, ownerOnlyMw, h((req, res) => (sched.retire(ws(req), "service", idParam(req)), res.json({ ok: true }))));
calendar.post("/calendar/rooms", requireAuth, ownerOnlyMw, h((req, res) => res.json(sched.saveRoom(ws(req), sched.RoomInput.parse(req.body)))));
calendar.put("/calendar/rooms/:id", requireAuth, ownerOnlyMw, h((req, res) => res.json(sched.saveRoom(ws(req), sched.RoomInput.parse(req.body), idParam(req)))));
calendar.delete("/calendar/rooms/:id", requireAuth, ownerOnlyMw, h((req, res) => (sched.retire(ws(req), "room", idParam(req)), res.json({ ok: true }))));
calendar.post("/calendar/timeoff", requireAuth, h((req, res) => res.json(sched.addTimeOff(ws(req), sched.TimeOffInput.parse(req.body)))));
calendar.delete("/calendar/timeoff/:id", requireAuth, h((req, res) => (sched.removeTimeOff(ws(req), idParam(req)), res.json({ ok: true }))));
calendar.post("/calendar/units", requireAuth, ownerOnlyMw, h((req, res) => res.json(lodging.saveUnit(ws(req), lodging.UnitInput.parse(req.body)))));
calendar.put("/calendar/units/:id", requireAuth, ownerOnlyMw, h((req, res) => res.json(lodging.saveUnit(ws(req), lodging.UnitInput.parse(req.body), idParam(req)))));
calendar.delete(
  "/calendar/units/:id",
  requireAuth,
  ownerOnlyMw,
  h((req, res) => {
    const u = lodging.listUnits(ws(req), true).find((x) => x.id === idParam(req));
    if (!u) return res.status(404).json({ error: tr(req, "err.notFound") });
    // Retired, not deleted: its stays keep their unit.
    lodging.saveUnit(ws(req), { ...u, active: false }, u.id);
    res.json({ ok: true });
  })
);
calendar.post("/calendar/stays", requireAuth, h((req, res) => res.json(lodging.createStay(ws(req), { ...lodging.StayInput.parse(req.body), source: "manual" }))));
calendar.patch(
  "/calendar/stays/:id",
  requireAuth,
  h(async (req, res) => {
    const b = z
      .object({ status: z.enum(["confirmed", "cancelled", "completed"]).optional(), check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), unit: z.string().optional(), adults: z.number().int().min(1).max(40).optional(), children: z.number().int().min(0).max(40).optional() })
      .parse(req.body);
    let s = lodging.getStay(ws(req), idParam(req));
    if (!s) return res.status(404).json({ error: tr(req, "err.notFound") });
    // 7D.13-S: confirming a stay request that waits for approval (it sends the guest a confirmation) is the
    // owner's, or a staff member's with the owner's grant for bookings; never an API key's. Same rule as bookings.
    if (s.status === "pending" && b.status === "confirmed") assertCanApprove(ws(req), actorFromRequest(req), "bookings", `confirm stay ${s.id}`);
    if (b.check_in || b.check_out || b.unit || b.adults || b.children !== undefined) s = lodging.changeStay(ws(req), s.id, b, { allowPast: true });
    if (b.status === "confirmed") return res.json(await lodging.confirmStay(ws(req), s.id));
    if (b.status) s = lodging.setStayStatus(ws(req), s.id, b.status);
    res.json(s);
  })
);
// The team moves a booking (same booking, another time and/or staff member), never on top of another one.
calendar.post(
  "/calendar/bookings/:id/move",
  requireAuth,
  h(async (req, res) => {
    const b = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/), staff: z.string().max(80).optional() }).parse(req.body);
    res.json(await moveBooking(ws(req), idParam(req), b.date, b.time, { ignoreRules: true, by: "manual", staff: b.staff }));
  })
);

// ---- Public booking page ----------------------------------------------------

/** How far ahead a visitor may ask for a stay (B&Bs are booked months ahead, unlike appointments). */
const STAY_DAYS_AHEAD = 365;

/**
 * 7D.13-H2: what the public page offers. A business with lodging units offers stays; it offers hourly times
 * only for the services the owner set up in the calendar (a restaurant, a tour): the profile's price list of
 * a B&B names rooms and packages, not appointments.
 */
function publicOffer(w: string) {
  const units = lodging.listUnits(w);
  const services = bookableServices(w);
  if (!units.length) return { units, services, hourly: true };
  const own = new Set(sched.listServices(w).map((x) => x.name.trim().toLowerCase()));
  const timed = services.filter((x) => own.has(x.name.trim().toLowerCase()));
  return { units, services: timed, hourly: timed.length > 0 };
}

calendar.get(
  "/public/booking/:token",
  h((req, res) => {
    const w = workspaceByBookingToken(req.params.token);
    if (!w) return res.status(404).json({ error: tr(req, "err.notFound") });
    const { settings } = getBookingSettings(w);
    const info = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(w) as { name: string };
    const offer = publicOffer(w);
    res.json({
      business: info.name,
      locale: workspaceLocale(w),
      enabled: settings.enabled,
      services: offer.hourly ? offer.services : [],
      // 7D.13-H2: a B&B / agriturismo offers stays (its units); hourly times only when it has them too.
      hourly: offer.hourly,
      units: offer.units.map((u) => ({ id: u.id, name: u.name, max_adults: u.max_adults, max_children: u.max_children, max_guests: u.max_guests, pets: u.pets, price_night: u.price_night, notes: u.notes })),
      maxStayNights: lodging.MAX_NIGHTS,
      stayDaysAhead: STAY_DAYS_AHEAD,
      // 7D.13-B: who the customer may ask for (names only).
      staff: sched.listStaff(w).map((x) => ({ id: x.id, name: x.name })),
      maxDaysAhead: settings.maxDaysAhead,
      branding: !workspacePlan(w).limits.removeBranding,
      waitlist: settings.waitlist !== false,
      privacy: publicPrivacy(w, `/privacy/b/${req.params.token}`),
    });
  })
);

calendar.get(
  "/public/booking/:token/slots",
  h(async (req, res) => {
    const w = workspaceByBookingToken(req.params.token);
    if (!w || !getBookingSettings(w).settings.enabled || !publicOffer(w).hourly) return res.status(404).json({ error: tr(req, "err.notFound") });
    await freshBusy(w);
    const date = String(req.query.date ?? "");
    const staffId = String(req.query.staff ?? "");
    if (staffId && !sched.listStaff(w).some((x) => x.id === staffId)) return res.status(400).json({ error: wsText(w, "err.invalidInput") });
    const r = availability(w, { fromDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined, days: 1, service: String(req.query.service ?? "") || undefined, staff: staffId || undefined });
    res.json({ minutes: r.minutes, slots: r.slots.map((s) => s.time) });
  })
);

calendar.post(
  "/public/booking/:token",
  h((req, res) => {
    const w = workspaceByBookingToken(req.params.token);
    if (!w || !getBookingSettings(w).settings.enabled || !publicOffer(w).hourly) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (!rateLimit(`book:${ipBucket(req.ip)}`, 10, 3600e3)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    // A cap per business too, so many addresses can't fill the calendar or message strangers through it.
    if (!rateLimit(`book-ws:${w}`, Number(process.env.PUBLIC_BOOKINGS_PER_DAY) || 40, 864e5)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    const b = BookingBody.parse(req.body);
    if (!b.phone && !b.email) return res.status(400).json({ error: wsText(w, "err.invalidInput") });
    // 7D.14-T1A: a visitor takes at most as many places as the customer's agent may book (one request
    // could fill a whole class); more is arranged with the team.
    if ((b.seats ?? 1) > MAX_CUSTOMER_SEATS) return res.status(400).json({ error: wsText(w, "err.invalidInput") });
    const booking = createBooking(w, { ...b, source: "public" });
    res.json({ ok: true, id: booking.id, pending: booking.status === "pending" });
  })
);

// ---- 7D.13-H2: stays on the public booking page ----------------------------------
// The same lodging code as the agents and the owner (lodging.ts): every night held in stay_nights (never sold
// twice), the party must fit the unit. A visitor only ever makes a REQUEST: always pending, whatever the
// approval rules say; confirming it (and the one guest notice) stays the owner's, on /calendar/stays/:id.

const StaySearch = z.object({
  check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.coerce.number().int().min(1).max(40),
  children: z.coerce.number().int().min(0).max(40).default(0),
});
const StayBody = StaySearch.extend({
  adults: z.number().int().min(1).max(40),
  children: z.number().int().min(0).max(40).default(0),
  unit: z.string().min(1).max(80),
  guest_name: z.string().trim().min(1).max(120),
  phone: z.string().max(40).default(""),
  email: z.string().max(120).default(""),
  notes: z.string().max(1000).default(""),
});

/** A workspace whose online booking is on and that lets units, or null. */
function stayWorkspace(token: string) {
  const w = workspaceByBookingToken(token);
  return w && getBookingSettings(w).settings.enabled && lodging.hasLodging(w) ? w : null;
}
/** Dates a visitor may ask for: check-out after check-in, not in the past, within the stay window. */
function stayDatesOk(w: string, q: { check_in: string; check_out: string }) {
  const today = utcToZoned(Date.now(), localeInfo(workspaceLocale(w)).timeZone).date;
  const n = lodging.nightsOf(q.check_in, q.check_out).length;
  return n >= 1 && n <= lodging.MAX_NIGHTS && q.check_in >= today && q.check_in <= addDays(today, STAY_DAYS_AHEAD);
}

calendar.get(
  "/public/booking/:token/stays",
  h((req, res) => {
    const w = stayWorkspace(req.params.token);
    if (!w) return res.status(404).json({ error: tr(req, "err.notFound") });
    const q = StaySearch.safeParse(req.query);
    if (!q.success || !stayDatesOk(w, q.data)) return res.status(400).json({ error: wsText(w, "err.invalidInput") });
    // Only units that fit the party and are free for every night: never who holds the others, or when.
    const units = lodging
      .stayOptions(w, q.data)
      .filter((o) => !o.fits && !o.taken.length)
      .map((o) => ({ id: o.unit.id, name: o.unit.name, max_adults: o.unit.max_adults, max_children: o.unit.max_children, max_guests: o.unit.max_guests, pets: o.unit.pets, price_night: o.unit.price_night, notes: o.unit.notes, earlyCheckIn: o.earlyCheckIn }));
    res.json({ nights: lodging.nightsOf(q.data.check_in, q.data.check_out).length, units });
  })
);

calendar.post(
  "/public/booking/:token/stay",
  h((req, res) => {
    const w = stayWorkspace(req.params.token);
    if (!w) return res.status(404).json({ error: tr(req, "err.notFound") });
    // The same caps as hourly bookings: per address and per business.
    if (!rateLimit(`book:${ipBucket(req.ip)}`, 10, 3600e3)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    if (!rateLimit(`book-ws:${w}`, Number(process.env.PUBLIC_BOOKINGS_PER_DAY) || 40, 864e5)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    const p = StayBody.safeParse(req.body);
    if (!p.success || (!p.data.phone && !p.data.email) || !stayDatesOk(w, p.data)) return res.status(400).json({ error: wsText(w, "err.invalidInput") });
    const b = p.data;
    // Only this business's own units, by id (a name typed by a visitor is not a unit).
    if (!lodging.listUnits(w).some((u) => u.id === b.unit)) return res.status(404).json({ error: wsText(w, "err.notFound") });
    try {
      // Outside text: the guest's notes reach the owner and the team, never as a link.
      const s = lodging.createStay(w, { unit: b.unit, guest_name: b.guest_name, phone: b.phone, email: b.email, adults: b.adults, children: b.children, check_in: b.check_in, check_out: b.check_out, notes: b.notes ? noLinks(b.notes, 300) : "", source: "public" }, { needsConfirm: true });
      res.json({ ok: true, id: s.id, pending: s.status === "pending", nights: lodging.nightsOf(s.check_in, s.check_out).length });
    } catch (e) {
      if (e instanceof UserError) return res.status(e.status).json({ error: wsText(w, e.key === "err.slotTaken" ? "err.nightsTaken" : e.key, e.vars) });
      throw e;
    }
  })
);

// A visitor who found no time on the booking page: on the waiting list for those days.
calendar.post(
  "/public/booking/:token/waitlist",
  h((req, res) => {
    const w = workspaceByBookingToken(req.params.token);
    const settings = w ? getBookingSettings(w).settings : null;
    if (!w || !settings?.enabled || settings.waitlist === false) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (!rateLimit(`waitlist:${ipBucket(req.ip)}`, 5, 3600e3) || !rateLimit(`waitlist-ws:${w}`, 40, 864e5)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    const b = WaitInput.parse(req.body);
    const services = bookableServices(w);
    if (b.service && services.length && !services.some((x) => x.name === b.service)) return res.status(400).json({ error: wsText(w, "err.invalidInput") });
    const e = addToWaitlist(w, b);
    res.json({ ok: true, from: e.from_date, to: e.to_date });
  })
);

// ---- The business's public page ---------------------------------------------

calendar.get("/site", requireAuth, h((req, res) => res.json(getSiteSettings(ws(req)))));
calendar.put(
  "/site",
  requireAuth,
  h((req, res) => {
    // The own domain is set only through /site/domain (owner only, attached and verified there).
    const { anyway, ...input } = z.object({ enabled: z.boolean(), slug: z.string().max(60).optional(), anyway: z.boolean().optional() }).parse(req.body);
    const w = ws(req);
    // Going online passes the delivery check when our designer laid the page out (siteInspect.ts); when it is not
    // ready yet the answer says so (enabled: false), and the page goes online by itself once it passes.
    const going = input.enabled && !getSiteSettings(w).enabled;
    saveSiteSettings(w, { ...input, enabled: input.enabled && !going });
    if (going) publishSite(w, { anyway });
    res.json(getSiteSettings(w));
  })
);
// The delivery check: what was found, look again, and the number customers write to when it was missing.
const checkAnswer = (w: string) => {
  const v = checkView(w);
  // A page built from an empty file was tried before it went online, by its own check; this one is about the standard page.
  return { designed: isDesigned(w) && !pageOnline(w), ...v, report: v.report && { ...v.report, look: undefined, found: v.report.found.map((f) => ({ ...f, ours: !OWNERS.has(f.key) })) } };
};
calendar.get(
  "/site/check",
  requireAuth,
  h((req, res) => {
    freshCheck(ws(req));
    res.json(checkAnswer(ws(req)));
  })
);
calendar.post(
  "/site/check",
  requireAuth,
  h((req, res) => {
    const w = ws(req);
    if (!rateLimit(`site-check:${w}`, 30, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    if (isDesigned(w)) void startCheck(w);
    res.json(checkAnswer(w));
  })
);
calendar.post(
  "/site/contact",
  requireAuth,
  ownerOnlyMw, // it goes into the business profile, which is the owner's to change
  h((req, res) => {
    setContact(ws(req), z.object({ phone: z.string().max(40) }).parse(req.body).phone);
    freshCheck(ws(req));
    res.json(checkAnswer(ws(req)));
  })
);
// The business's own domain (modules/domains.ts): connect, look again, disconnect. Owner only.
calendar.get(
  "/site/domain",
  requireAuth,
  h(async (req, res) => {
    const d = await import("../modules/domains");
    res.json({ domain: d.domainView(ws(req)), buy: d.domainBuyLink(ws(req)) });
  })
);
calendar.post(
  "/site/domain",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const body = z.object({ domain: z.string().min(4).max(253), keepSite: z.boolean().optional() }).parse(req.body);
    res.json({ domain: await (await import("../modules/domains")).connectDomain(ws(req), body.domain, { keepSite: body.keepSite }) });
  })
);
calendar.post(
  "/site/domain/check",
  requireAuth,
  h(async (req, res) => {
    if (!rateLimit(`domain-check:${ws(req)}`, 60, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    res.json({ domain: await (await import("../modules/domains")).checkDomain(ws(req)) });
  })
);
calendar.delete(
  "/site/domain",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    await (await import("../modules/domains")).removeDomain(ws(req));
    res.json({ domain: null });
  })
);
calendar.get(
  "/site/languages",
  requireAuth,
  h((req, res) => res.json({ allowance: languageAllowance(ws(req)), base: workspaceLocale(ws(req)), options: siteLangOptions(workspaceLocale(ws(req))).map((code) => ({ code, label: SITE_LANGS[code].label })), langs: translationStatus(ws(req)) }))
);
calendar.put(
  "/site/languages",
  requireAuth,
  h((req, res) => {
    const { langs } = z.object({ langs: z.array(z.string().max(5)).max(10) }).parse(req.body);
    const w = ws(req);
    setSiteLanguages(w, langs);
    // Translating takes a little while: it runs in the background, and the page shows the change when it's done.
    if (langs.length) void during(w, { kind: "languages", by: req.auth!.user?.id }, () => translateSite(w)).catch((e) => console.error("site translate", e));
    res.json({ langs: translationStatus(w) });
  })
);
calendar.get("/site/content", requireAuth, h((req, res) => res.json({ content: getSiteContent(ws(req)), imageGen: imageGenReady() })));
calendar.put(
  "/site/content",
  requireAuth,
  h((req, res) => {
    const content = saveSiteContent(ws(req), req.body);
    freshCheck(ws(req));
    res.json({ content, imageGen: imageGenReady() });
  })
);
calendar.post(
  "/site/content/generate",
  requireAuth,
  long("copy", async (req, res) => {
    const { images } = z.object({ images: z.boolean().default(false) }).parse(req.body ?? {});
    res.json({ content: await writeSite(ws(req), { images }), imageGen: imageGenReady() });
  }, () => ({ href: "/site" }))
);
/** Pictures on a public page: only the ones the business put on it, and its logo. */
calendar.get(
  "/public/site/:slug/media/:id",
  h((req, res) => {
    const page = visiblePage(req, req.params.slug);
    const w = page?.ws ?? null;
    const c = w ? getSiteContent(w) : null;
    const logo = w ? getBrandKit(w).logoMediaId : "";
    const m = w && c && (c.heroId === req.params.id || c.gallery.includes(req.params.id) || (logo && logo === req.params.id)) ? getMedia(w, req.params.id) : null;
    if (!m) return res.status(404).json({ error: tr(req, "err.notFound") });
    res.setHeader("Content-Type", m.mime);
    res.setHeader("Cache-Control", page!.draft ? "private, no-store" : "public, max-age=86400");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.sendFile(mediaPath(m));
  })
);
calendar.get(
  "/public/site/:slug",
  h((req, res) => {
    // A page that is off: only the business's own people, signed in, see it (and the delivery check).
    const page = visiblePage(req, req.params.slug);
    if (!page) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (page.draft) res.setHeader("Cache-Control", "private, no-store").setHeader("X-Robots-Tag", "noindex");
    const site = hideAccessSecretsDeep(page.ws, publicSite(page.ws, typeof req.query.lang === "string" ? req.query.lang : "")); // no entry codes on the public page
    res.json(page.draft && page.own ? { ...site, draft: true } : site);
  })
);
// The twin's training video, for Tavus to download (an unguessable address, removed after training).
calendar.get(
  "/public/twin-training/:token",
  h(async (req, res) => {
    const f = (await import("../modules/twin")).trainingFile(req.params.token);
    if (!f) return res.status(404).end();
    res.type("video/mp4").sendFile(f);
  })
);
// A visitor starts a live video call with the assistant (the "videoAgent" add-on), and ends it.
calendar.post(
  "/public/site/:slug/video",
  h(async (req, res) => {
    const w = workspaceBySite(req.params.slug);
    if (!w) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (!rateLimit(`video:${ipBucket(req.ip)}`, 4, 3600e3)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    if (!rateLimit(`video-ws:${w}`, Number(process.env.SITE_VIDEO_PER_HOUR) || 12, 3600e3)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    const { startVideoCall } = await import("../modules/videoAgent");
    res.json(await startVideoCall(w));
  })
);
calendar.post(
  "/public/site/:slug/video/:id/end",
  h(async (req, res) => {
    const w = workspaceBySite(req.params.slug);
    if (!w) return res.status(404).json({ error: tr(req, "err.notFound") });
    const { endVideoCall } = await import("../modules/videoAgent");
    await endVideoCall(w, req.params.id);
    res.json({ ok: true });
  })
);
calendar.get(
  "/video-agent",
  requireAuth,
  h(async (req, res) => res.json((await import("../modules/videoAgent")).videoAgentStatus(ws(req))))
);
// The owner's video meeting with the CEO (the "videoAgent" add-on): status, start, end.
const ownerOnly = (req: Parameters<typeof isOwnerUser>[0], res: { status: (n: number) => { json: (b: unknown) => void } }) => {
  if (isOwnerUser(req)) return true;
  res.status(403).json({ error: tr(req, "err.forbidden") });
  return false;
};
calendar.get(
  "/meeting",
  requireAuth,
  h(async (req, res) => res.json((await import("../modules/meeting")).meetingStatus(ws(req))))
);
calendar.post(
  "/meeting",
  requireAuth,
  h(async (req, res) => {
    if (!ownerOnly(req, res)) return;
    if (!rateLimit(`meeting:${ws(req)}`, 6, 3600e3)) return res.status(429).json({ error: tr(req, "server.tooManySubmissions") });
    res.json(await (await import("../modules/meeting")).startMeeting(ws(req), req.auth?.user?.name ?? ""));
  })
);
calendar.post(
  "/meeting/:id/end",
  requireAuth,
  h(async (req, res) => {
    if (!ownerOnly(req, res)) return;
    const m = await import("../modules/meeting");
    // Answer at once; the summary to WhatsApp is written after.
    res.json({ ok: true });
    void m.endMeeting(ws(req), req.params.id).catch((e) => console.error("meeting end:", (e as Error).message));
  })
);
// A visitor asks the business to call them back (the "leadCallback" add-on). Pressing the button is the request.
calendar.post(
  "/public/site/:slug/callback",
  h((req, res) => {
    const w = workspaceBySite(req.params.slug);
    if (!w) return res.status(404).json({ error: tr(req, "err.notFound") });
    if (!rateLimit(`callback:${ipBucket(req.ip)}`, 5, 3600e3)) return res.status(429).json({ error: wsText(w, "server.tooManySubmissions") });
    const b = z.object({ name: z.string().max(80).default(""), phone: z.string().min(6).max(30), note: z.string().max(300).default("") }).parse(req.body);
    const r = requestCallback(w, { ...b, source: "site" });
    res.json({ ok: true, now: r.due <= Date.now() + 60e3 });
  })
);
