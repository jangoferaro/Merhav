import crypto from "node:crypto";
import { db, now, logActivity } from "../db";
import { trialDaysOf } from "../../shared/plans";
import { wsText } from "../locale";

/**
 * One free trial per business. A trial is tied to what identifies the business and its owner: the
 * owner's e-mail (verified), the owner's WhatsApp number (verified with the code) and the business's
 * website or domain. Each is kept only as a one-way hash, and stays after an account is deleted, so
 * a new e-mail, or deleting and signing up again, doesn't bring another trial.
 *
 * Signing up gives a short trial to set everything up; verifying the e-mail turns it into the full one.
 */
export const PROVISIONAL_DAYS = 3;

/**
 * Many new businesses from one network in a month (the same person signing up again and again with
 * new addresses): past this many full trials, a new one stays the short one. Mobile networks put many
 * people behind one address, so the bar is not low, and the short trial still lets anyone start.
 */
export const FULL_TRIALS_PER_NETWORK = 4;
const NETWORK_WINDOW = 30 * 864e5;
const netHash = (bucket: string) => crypto.createHash("sha256").update(`beesness-net:${bucket}`).digest("hex");

/** At sign-up: the network the business was opened from (one-way hash). */
export function noteSignupNetwork(ws: string, bucket: string) {
  if (bucket) db().prepare("INSERT INTO trial_networks (net, business, at) VALUES (?,?,?)").run(netHash(bucket), ws, now());
}

/** Have other businesses from this business's sign-up network already had their full trials lately? */
export function networkCrowded(ws: string) {
  const mine = db().prepare("SELECT net FROM trial_networks WHERE business = ?").get(ws) as { net: string } | undefined;
  if (!mine) return false;
  const others = db()
    .prepare("SELECT count(DISTINCT t.business) AS n FROM trial_networks t JOIN workspaces w ON w.id = t.business WHERE t.net = ? AND t.business <> ? AND t.at > ? AND w.trial_full = 1")
    .get(mine.net, ws, now() - NETWORK_WINDOW) as { n: number };
  return others.n >= FULL_TRIALS_PER_NETWORK;
}

/** A sign-up that came already verified (Google) from a crowded network: back to the short trial. */
export function shortenIfCrowded(ws: string) {
  if (!networkCrowded(ws)) return;
  db().prepare("UPDATE workspaces SET trial_full = 0, trial_ends_at = min(coalesce(trial_ends_at, 0), ?) WHERE id = ? AND plan = 'free'").run(now() + PROVISIONAL_DAYS * 864e5, ws);
  console.log(`[trial] short trial for ${ws}: many full trials from its network`);
}

/** One person, however the address is written (case, dots and +tags in Gmail, +tags anywhere). */
export function emailKey(email: string) {
  let [user, domain] = email.toLowerCase().trim().split("@");
  if (!user || !domain) return "";
  user = user.replace(/\+.*$/, "");
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") user = user.replace(/\./g, "");
  return `email:${user}@${domain}`;
}
export const phoneKey = (phone: string) => `phone:${phone.replace(/[^\d+]/g, "")}`;
export function siteKey(urlOrHost: string) {
  const host = urlOrHost.toLowerCase().trim().replace(/^https?:\/\//, "").split(/[/?#:]/)[0].replace(/\.+$/, "").replace(/^www\./, "");
  return host.includes(".") ? `site:${host}` : "";
}

const hash = (key: string) => crypto.createHash("sha256").update(`beesness-trial:${key}`).digest("hex");

/** The business (other than this one) that already had a trial with this identity, if any. */
function usedBy(key: string, ws: string) {
  if (!key) return null;
  const r = db().prepare("SELECT business FROM trial_ledger WHERE key = ?").get(hash(key)) as { business: string } | undefined;
  return r && r.business !== ws ? r.business : null;
}
function remember(key: string, ws: string) {
  if (key) db().prepare("INSERT OR IGNORE INTO trial_ledger (key, business, at) VALUES (?,?,?)").run(hash(key), ws, now());
}

const inTrial = (ws: string) => {
  const w = db().prepare("SELECT trial_ends_at, plan FROM workspaces WHERE id = ?").get(ws) as { trial_ends_at: number | null; plan: string } | undefined;
  return Boolean(w && w.plan === "free" && w.trial_ends_at && w.trial_ends_at > now());
};

function endTrial(ws: string) {
  if (!inTrial(ws)) return;
  db().prepare("UPDATE workspaces SET trial_ends_at = ?, trial_full = 1 WHERE id = ?").run(now(), ws);
  logActivity(ws, "plan", wsText(ws, "trial.duplicate"));
}

/** At sign-up: the trial's length (0 when this e-mail already had one). */
export function signupTrialEnd(email: string, verified: boolean) {
  if (usedBy(emailKey(email), "")) return now();
  return now() + (verified ? trialDaysOf(now()) : PROVISIONAL_DAYS) * 864e5;
}

/** The new business is recorded under its owner's e-mail (once verified, the trial is the full one). */
export function afterSignup(ws: string, email: string, verified: boolean) {
  if (verified) {
    remember(emailKey(email), ws);
    db().prepare("UPDATE workspaces SET trial_full = 1 WHERE id = ?").run(ws);
  }
}

/** The owner proved their e-mail: the short trial becomes the full one, unless the e-mail had a trial before. */
export function onEmailVerified(userId: string) {
  const u = db().prepare("SELECT email FROM users WHERE id = ?").get(userId) as { email: string } | undefined;
  if (!u) return;
  const key = emailKey(u.email);
  const owned = db().prepare("SELECT w.id, w.trial_full, w.created_at FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? AND m.role = 'owner'").all(userId) as { id: string; trial_full: number; created_at: number }[];
  for (const w of owned) {
    if (w.trial_full) continue;
    if (usedBy(key, w.id)) {
      endTrial(w.id);
      continue;
    }
    remember(key, w.id);
    // Many full trials from this network already: this one stays the short taste (the owner can still buy).
    if (networkCrowded(w.id)) {
      console.log(`[trial] no full trial for ${w.id}: many full trials from its network`);
      continue;
    }
    // Verifying late (after the short trial ran out) still gets the rest of the full one.
    const plan = (db().prepare("SELECT plan FROM workspaces WHERE id = ?").get(w.id) as { plan: string }).plan;
    const full = w.created_at + trialDaysOf(w.created_at) * 864e5;
    if (plan === "free" && full > now()) db().prepare("UPDATE workspaces SET trial_ends_at = ?, trial_full = 1 WHERE id = ?").run(full, w.id);
    else db().prepare("UPDATE workspaces SET trial_full = 1 WHERE id = ?").run(w.id);
  }
}

/** The owner's WhatsApp number or the business's website: a business already seen ends this trial. */
export function noteIdentity(ws: string, kind: "phone" | "site", value: string) {
  const key = kind === "phone" ? phoneKey(value) : siteKey(value);
  if (!key) return;
  if (usedBy(key, ws)) endTrial(ws);
  else if (inTrial(ws) || db().prepare("SELECT 1 FROM trial_ledger WHERE business = ? LIMIT 1").get(ws)) remember(key, ws);
}
