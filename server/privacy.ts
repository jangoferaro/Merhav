import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db, newId, now } from "./db";
import { ENV } from "./env";
import { workspaceLocale } from "./locale";
import { brandFor } from "../shared/brand";
import { safeLink } from "../shared/profile";
import { translate, type MessageKey } from "../shared/i18n";

export const PRIVACY_FIELDS = ["legal_name", "vat_id", "address", "privacy_email", "privacy_url"] as const;

type PrivacyRow = { name: string; legal_name: string; vat_id: string; address: string; privacy_email: string; privacy_url: string; marketing_consent: number };

export function workspacePrivacy(workspaceId: string) {
  const w = db()
    .prepare("SELECT name, legal_name, vat_id, address, privacy_email, privacy_url, marketing_consent FROM workspaces WHERE id = ?")
    .get(workspaceId) as PrivacyRow;
  return { ...w, controller: w.legal_name || w.name, marketing_consent: !!w.marketing_consent };
}

/**
 * The VAT number an Italian business must show on the home page of its site, also of one that sells nothing there
 * (art. 35 DPR 633/1972). "" when it gave none, and in the other markets. A person's tax code (codice fiscale, letters
 * and digits) says when and where they were born: it is never shown.
 */
export function publicVat(workspaceId: string) {
  if (workspaceLocale(workspaceId) !== "it") return "";
  const said = workspacePrivacy(workspaceId).vat_id, eleven = /(?<!\d)\d{11}(?!\d)/;
  return (eleven.exec(said) ?? eleven.exec(said.replace(/(\d)[\s.]+(?=\d)/g, "$1")))?.[0] ?? "";
}

/** The exact consent sentence shown under a public form (stored with the consent as proof). */
export function marketingConsentText(workspaceId: string) {
  return translate(workspaceLocale(workspaceId), "privacy.marketingConsent", { business: workspacePrivacy(workspaceId).controller });
}

/** Privacy details a public page needs: who the controller is and where the notice lives. */
export function publicPrivacy(workspaceId: string, noticePath: string) {
  const p = workspacePrivacy(workspaceId);
  return {
    controller: p.controller,
    url: safeLink(p.privacy_url) || noticePath,
    marketing_consent: p.marketing_consent ? marketingConsentText(workspaceId) : null,
  };
}

/**
 * Privacy notice generated from the workspace details. It describes what the platform
 * really does (AI processing by Anthropic, storage on our server, kept until the business
 * deletes it) and says it is a template the business should review.
 */
export function privacyNotice(workspaceId: string) {
  const locale = workspaceLocale(workspaceId);
  const p = workspacePrivacy(workspaceId);
  const t = (key: MessageKey, vars?: Record<string, string>) => translate(locale, key, vars);
  const details = [p.vat_id && t("privacy.vat", { vat: p.vat_id }), p.address].filter(Boolean).join(" · ");
  const vars = {
    business: p.controller,
    controller: p.controller,
    details: details ? ` (${details})` : "",
    email: p.privacy_email || t("privacy.noEmail"),
    contact: p.privacy_email ? t("privacy.writeTo", { email: p.privacy_email }) : t("privacy.contactFallback"),
    platform: brandFor(locale).name,
  };
  const section = (k: "controller" | "data" | "purpose" | "ai" | "retention" | "rights") => ({
    title: t(`privacy.${k}.title`),
    body: t(`privacy.${k}.body`, vars),
  });
  return {
    locale,
    business: p.controller,
    title: t("privacy.title"),
    subtitle: t("privacy.subtitle"),
    sections: [section("controller"), section("data"), section("purpose"), section("ai"), section("retention"), section("rights")],
    note: t("privacy.draftNote"),
  };
}

let salt: string | null = null;
/** Server-side salt for IP hashes: CONSENT_SALT, else a random one kept in the data folder. */
function consentSalt() {
  if (salt) return salt;
  if (process.env.CONSENT_SALT) return (salt = process.env.CONSENT_SALT);
  const file = path.join(ENV.dataDir, "consent-salt");
  try {
    salt = fs.readFileSync(file, "utf8").trim();
  } catch {
    salt = crypto.randomBytes(32).toString("hex");
    try {
      fs.mkdirSync(ENV.dataDir, { recursive: true });
      fs.writeFileSync(file, salt, { mode: 0o600 });
    } catch {
      // Read-only disk: the salt lives for this process only.
    }
  }
  return salt!;
}

export const ipHash = (ip: string | undefined) => (ip ? crypto.createHash("sha256").update(consentSalt() + ip).digest("hex") : "");

/** Proof of what a person was asked and what they chose (GDPR art. 7(1)). */
export function recordConsent(c: {
  workspaceId: string;
  appId?: string;
  recordId?: string;
  purpose: "marketing";
  granted: boolean;
  text: string;
  ip?: string;
  userAgent?: string;
}) {
  db()
    .prepare(
      "INSERT INTO consents (id, workspace_id, app_id, record_id, purpose, granted, text, locale, ip_hash, user_agent, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
    )
    .run(newId(), c.workspaceId, c.appId ?? null, c.recordId ?? null, c.purpose, c.granted ? 1 : 0, c.text, workspaceLocale(c.workspaceId), ipHash(c.ip), (c.userAgent ?? "").slice(0, 300), now());
}
