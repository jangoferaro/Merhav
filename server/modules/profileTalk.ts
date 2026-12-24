import { z } from "zod";
import { db } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { languageName } from "../../shared/locale";
import { notHere, parseProfile, unpaid, type Profile, type Quick } from "../../shared/profile";
import { autoFillPlaceholders, fillPlaceholders, getProfile, listPlaceholders, saveProfile } from "./profile";

/**
 * The business profile without a form: the owner answers one plain question at a time, or just writes what
 * changed ("a haircut is 90 now, closed on Fridays"), and the system puts it in the right place.
 */

/** What is still missing, most useful first. Each is one plain question on the screen. */
const ASK: { key: string; missing: (p: Profile, about: string) => boolean }[] = [
  { key: "about", missing: (_p, about) => about.trim().length <= 30 },
  { key: "services", missing: (p) => !p.services.some((s) => s.name.trim()) },
  { key: "prices", missing: (p) => p.services.some((s) => s.name.trim()) && !unpaid(p) && !p.services.some((s) => s.price.trim()) },
  { key: "hours", missing: (p) => !p.hours.trim() },
  { key: "where", missing: (p) => !(p.address.trim() || p.serviceArea.trim()) },
  { key: "contact", missing: (p) => !(p.phone.trim() || p.email.trim()) },
  { key: "booking", missing: (p) => !(p.bookingInfo.trim() || p.bookingLink.trim()) },
  { key: "payment", missing: (p) => !p.paymentMethods.trim() },
  { key: "cancel", missing: (p) => !p.cancellationPolicy.trim() },
];

/** A template's blank about money, in either language: nothing to ask where nobody pays. */
const MONEY = /מחיר|תשלום|מקדמה|מע"מ|prezz|pagament|costo|caparra|acconto|tariff|listino|\bIVA\b|\bIBAN\b/i;

/** The next question, skipping what the owner chose to leave for now. Template blanks come after the basics. */
export function nextQuestion(ws: string, skip: string[] = []) {
  const { about, profile } = getProfile(ws);
  // A business that told us it has no appointments isn't asked how customers book or cancel.
  const needs = (db().prepare("SELECT owner_needs FROM workspaces WHERE id = ?").get(ws) as { owner_needs: string } | undefined)?.owner_needs ?? "";
  if (needs && !needs.split(",").includes("booking")) skip = [...skip, "booking", "cancel"];
  const basic = ASK.find((a) => !skip.includes(a.key) && !notHere(profile, a.key) && a.missing(profile, about));
  if (basic) return { key: basic.key, token: "" };
  const blank = listPlaceholders(ws).find((p) => !skip.includes(`blank:${p.token}`) && !(unpaid(profile) && MONEY.test(p.token)));
  if (blank) return { key: `blank:${blank.token}`, token: blank.token.replace(/_/g, " ") };
  return null;
}

/** An answer of one press ("nobody pays", "no fixed hours"): it goes in as it is, without asking the model. */
export function quickAnswer(ws: string, key: string, quick: Quick): { changed: string[]; now: string[] } {
  const was = getProfile(ws), p = parseProfile(JSON.stringify(was.profile));
  if (quick === "free" || quick === "donation") give(p, quick);
  else if (quick === "arrange") p.hours = wsText(ws, "profile.quick.arrange");
  else if (quick === "online") p.serviceArea = wsText(ws, "profile.quick.online");
  else p.notHere = [...new Set([...p.notHere, key])].slice(0, 20);
  const now = differences(was, saveProfile(ws, was.about, p));
  return { changed: now.length && quick !== "none" ? [wsText(ws, `profile.quick.${quick}`)] : [], now };
}

/** Where nobody has to pay, what stood there about paying goes (it stays with the record of the change). */
function give(p: Profile, given: Profile["given"]) {
  p.given = given;
  if (!unpaid(p)) return;
  p.services = p.services.map((s) => ({ ...s, price: "" }));
  p.depositPolicy = "";
  if (given === "free") (p.paymentMethods = ""), (p.paymentLink = "");
}

/** What the model writes in a field takes the place of what stands there. Where an owner may add to a text, or change a part of it, all of it is asked for. */
const whole = (what: string) => z.string().describe(`${what}. When they say something about it: all of it as it should read from now on, with what stands there today and still holds; else empty`);
const Patch = z.object({
  about: z.string().describe("only when the text adds to the description or asks to change it: the whole description again, merged with the current one and written well; else empty"),
  services: z.array(z.object({ name: z.string(), price: z.string(), duration: z.string(), notes: z.string() })).describe("services named or changed in the text, else empty"),
  removeServices: z.array(z.string()).describe("names of services the owner says they no longer offer"),
  given: z.enum(["unsaid", "paid", "free", "donation"]).describe("only when they say how it is given: free = nobody pays for anything (volunteering, a free service, a community); donation = it lives on donations and nobody has to give; paid = it costs money, also when only a part of it is free (then that service's price says so in words). Else unsaid"),
  hours: whole("when the business works, on every day it works; no fixed hours, or only by arrangement: say so in a few words"),
  address: z.string(),
  serviceArea: whole("where it comes to its customers"),
  phone: z.string(),
  email: z.string(),
  website: z.string(),
  bookingInfo: whole("how customers book"),
  paymentMethods: whole("how customers can pay"),
  depositPolicy: whole("payment in advance"),
  cancellationPolicy: whole("cancelling, moving an appointment and being late"),
  otherPolicies: whole("every other rule of the business: warranty, delivery, returns and the like"),
  faq: z.array(z.object({ q: z.string(), a: z.string() })).describe("a question customers ask and its answer, when the text gives one; a question that is there already is written word for word as it is there"),
  changed: z.array(z.string()).describe("what changed, in a few plain words each, in the owner's language"),
});

/** What reads otherwise than before, field by field, as it is now: whoever passes it on can say it back to the owner. */
function differences(was: ReturnType<typeof getProfile>, is: ReturnType<typeof getProfile>) {
  const a: Record<string, unknown> = { about: was.about, ...was.profile }, b: Record<string, unknown> = { about: is.about, ...is.profile };
  const line = (x: unknown) => (typeof x === "object" && x ? Object.values(x).filter(Boolean).join(", ") : String(x)), id = (x: unknown) => Object.values(x as object)[0];
  return Object.keys(b).flatMap((k) => {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) return [];
    if (!Array.isArray(b[k])) return [`${k}: ${line(b[k]).slice(0, 600)}`];
    // Of a list, only what is new or different, and what is gone.
    const old = a[k] as unknown[], list = b[k] as unknown[], had = new Set(old.map((x) => JSON.stringify(x)));
    const fresh = list.filter((x) => !had.has(JSON.stringify(x))).map(line), gone = old.filter((x) => !list.some((y) => id(y) === id(x))).map((x) => String(id(x)));
    return [`${k}: ${[...fresh, ...(gone.length ? [`no longer there: ${gone.join(", ")}`] : [])].join("; ").slice(0, 600)}`];
  });
}

/** The owner's own words go into the profile: only what they said, nothing guessed. `now`: what reads otherwise since; empty when nothing does, whatever the model says of it. */
export async function tellBusiness(ws: string, text: string, key = ""): Promise<{ changed: string[]; now: string[] }> {
  // A template blank answered directly: the words go in as they are.
  if (key.startsWith("blank:")) {
    const token = key.slice(6);
    const r = fillPlaceholders(ws, { [token]: text });
    return { changed: r.changed ? [token.replace(/_/g, " ")] : [], now: r.changed ? [`${token.replace(/_/g, " ")}: ${text}`] : [] };
  }
  const cur = getProfile(ws);
  const lang = languageName(workspaceLocale(ws));
  const patch = await generateStructured({
    workspaceId: ws,
    feature: "profile-talk",
    schema: Patch,
    system:
      `A business owner tells you about their business in their own words${key ? ` (answering the question about: ${key})` : ""}. ` +
      `Put what they said into the matching fields, written in ${lang}. Use only what they said: never invent a price, an hour, ` +
      "a policy or a detail. Leave every field they didn't mention empty. A service with a new price keeps its name as it is now. " +
      "What you write in a field takes the place of what stands there today: when they add to it, or change a part of it, write all of it again, the rest as it is " +
      "(whoever says that they also work on Fridays has not changed their other days). " +
      "Never copy their words as they are: write every text clearly and naturally, with correct spelling and grammar, " +
      "as a good copywriter would, no hype. Keep every fact, add none.",
    prompt: `Current profile:\n${JSON.stringify({ about: cur.about, ...cur.profile })}\n\nWhat the owner wrote:\n${text}`,
  });
  const p = parseProfile(JSON.stringify(cur.profile));
  const set = (k: keyof Profile, v: string, max: number) => {
    if (v.trim()) (p as Record<string, unknown>)[k] = v.trim().slice(0, max);
  };
  // First how it is given: a price told in the same breath then stands.
  if (patch.given && patch.given !== "unsaid") give(p, patch.given);
  set("hours", patch.hours, 500);
  set("address", patch.address, 300);
  set("serviceArea", patch.serviceArea, 300);
  set("phone", patch.phone, 40);
  set("email", patch.email, 120);
  set("website", patch.website, 300);
  set("bookingInfo", patch.bookingInfo, 1000);
  set("paymentMethods", patch.paymentMethods, 300);
  set("depositPolicy", patch.depositPolicy, 1000);
  set("cancellationPolicy", patch.cancellationPolicy, 1500);
  set("otherPolicies", patch.otherPolicies, 3000);
  const gone = new Set(patch.removeServices.map((n) => n.trim()));
  p.services = p.services.filter((s) => !gone.has(s.name.trim()));
  for (const s of patch.services.filter((x) => x.name.trim())) {
    const same = p.services.find((x) => x.name.trim() === s.name.trim());
    if (same) {
      if (s.price.trim()) same.price = s.price.trim().slice(0, 60);
      if (s.duration.trim()) same.duration = s.duration.trim().slice(0, 60);
      if (s.notes.trim()) same.notes = s.notes.trim().slice(0, 500);
    } else if (p.services.length < 60) {
      p.services.push({ name: s.name.trim().slice(0, 120), price: s.price.trim().slice(0, 60), duration: s.duration.trim().slice(0, 60), notes: s.notes.trim().slice(0, 500) });
    }
  }
  for (const f of patch.faq.filter((x) => x.q.trim() && x.a.trim())) {
    // A new answer to a question that is there already takes its place: customers must not find two.
    const same = p.faq.find((x) => x.q.trim().toLowerCase() === f.q.trim().toLowerCase());
    if (same) same.a = f.a.trim().slice(0, 2000);
    else if (p.faq.length < 60) p.faq.push({ q: f.q.trim().slice(0, 300), a: f.a.trim().slice(0, 2000) });
  }
  const about = patch.about.trim() ? patch.about.trim().slice(0, 4000) : cur.about;
  const now = differences(cur, saveProfile(ws, about, p));
  // What they said may also fill the template's blanks.
  if (listPlaceholders(ws).length) await autoFillPlaceholders(ws).catch(() => {});
  return { changed: now.length ? patch.changed.filter((c) => c.trim()).slice(0, 8) : [], now };
}

/** For the summary: the services line by line, as a customer would read them. */
export function profileSummary(ws: string) {
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  const { about, profile } = getProfile(ws);
  return {
    name: w.name,
    about,
    services: profile.services.filter((s) => s.name.trim()).map((s) => ({ name: s.name, price: s.price, duration: s.duration })),
    given: profile.given,
    hours: profile.hours,
    where: profile.address || profile.serviceArea,
    contact: [profile.phone, profile.email].filter(Boolean).join(" · "),
  };
}
