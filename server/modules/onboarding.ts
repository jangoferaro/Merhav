import { z } from "zod";
import { db, now, logActivity } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import { parseProfile } from "../../shared/profile";
import { saveProfile } from "./profile";
import { installTemplate, listTemplates } from "./templates";
import { ceoOf } from "./team";
import { installTeam } from "./team";
import { notifyOwner, setOwnerPhones } from "./ownerline";
import { whatsappSender } from "../channels";
import { wsText } from "../locale";
import { suggestBrand } from "./brandkit";

/**
 * The first conversation with a new owner: a few plain questions, one at a time. Each answer is read by the
 * model, which may ask one simple follow-up when the answer is too thin to work with. At the end the answers
 * become the business profile, the agent team and the template that fits the business, with no choices to make.
 */

const lang = (ws: string) => (workspaceLocale(ws) === "it" ? "Italian (address the owner as tu, never voi or Lei; say \"assistenti\", not \"agenti\")" : "Hebrew (plural address, never gendered singular)");

const Check = z.object({
  clear: z.boolean().describe("true when the answer is enough to act on"),
  followup: z.string().describe("when not clear: one short, simple follow-up question, else empty"),
});

/**
 * How to call the owner. Google gives the name as written there, often in Latin letters ("Tal Itzhaik");
 * a Hebrew owner should be greeted "טל". The first name, written the way the market writes it, is a guess
 * the owner confirms or corrects on the first screen.
 */
export async function guessFirstName(ws: string, fullName: string) {
  const first = fullName.trim().split(/\s+/)[0] ?? "";
  if (workspaceLocale(ws) !== "he" || !/[A-Za-z]/.test(first)) return first;
  try {
    const r = await generateStructured({
      workspaceId: ws,
      feature: "onboarding",
      schema: z.object({ name: z.string() }),
      system: "Write this Israeli first name in Hebrew letters, the way its owner would write it. Only the name.",
      prompt: first,
    });
    return r.name.trim().slice(0, 40) || first;
  } catch {
    return first;
  }
}

/** The name the owner chose: every screen and every message from the team calls them by it. */
export function saveOwnerName(userId: string, name: string) {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (clean) db().prepare("UPDATE users SET name = ? WHERE id = ?").run(clean, userId);
  return clean;
}

/** Is this answer enough? If not, one simple follow-up question. */
export async function checkAnswer(ws: string, question: string, answer: string, before: { q: string; a: string }[]) {
  if (answer.trim().length < 2) return { clear: false, followup: "" };
  const r = await generateStructured({
    workspaceId: ws,
    feature: "onboarding",
    schema: Check,
    system:
      `You help a small-business owner set up their AI team. The owner may be not technical at all; talk like to a friend, ` +
      `short and simple, no jargon. Write in ${lang(ws)}. Judge only whether the answer lets us understand what is asked. ` +
      `Be generous: a short but concrete answer is clear. Ask a follow-up only if the answer is vague (e.g. "a business", "stuff"), ` +
      `and then ask one easy question with a tiny example in parentheses.`,
    prompt: `${before.map((b) => `Q: ${b.q}\nA: ${b.a}`).join("\n\n")}\n\nQ: ${question}\nA: ${answer}`,
  });
  return r.clear ? { clear: true, followup: "" } : r;
}

const Plan = z.object({
  businessName: z.string().describe("the business's name if given, else a short natural name from the answers"),
  about: z.string().describe("3-6 plain sentences about the business, in its own voice, only facts from the answers"),
  services: z.array(z.object({ name: z.string(), price: z.string(), notes: z.string() })).describe("what it sells, prices only if given"),
  address: z.string(),
  serviceArea: z.string(),
  hours: z.string(),
  tone: z.enum(["warm", "professional", "casual", "luxury"]),
  template: z.string().describe("the key of the template that fits best, or 'none'"),
});

/** Builds the business from the answers: profile, team, the fitting template, the owner's WhatsApp. */
export async function finishOnboarding(ws: string, answers: { q: string; a: string }[], phone: string) {
  const templates = listTemplates(ws);
  const plan = await generateStructured({
    workspaceId: ws,
    feature: "onboarding",
    schema: Plan,
    system:
      `You turn a new owner's short answers into their business profile. Write in ${lang(ws)}. Use only what they said; ` +
      `never invent prices, addresses or hours (leave empty). Choose the template whose business fits best, or 'none'.`,
    prompt:
      answers.map((b) => `Q: ${b.q}\nA: ${b.a}`).join("\n\n") +
      `\n\nTemplates:\n${templates.map((t) => `- ${t.key}: ${t.name}. ${t.description}`).join("\n")}`,
  });

  const w = db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string };
  const p = parseProfile(w.profile);
  const keep = (a: string, b: string) => (a.trim() ? a : b.slice(0, 280));
  saveProfile(ws, plan.about, {
    ...p,
    services: p.services.length ? p.services : plan.services.slice(0, 30).map((s) => ({ name: s.name.slice(0, 120), price: s.price.slice(0, 60), duration: "", notes: s.notes.slice(0, 500) })),
    address: keep(p.address, plan.address),
    serviceArea: keep(p.serviceArea, plan.serviceArea),
    hours: keep(p.hours, plan.hours),
    tone: plan.tone,
  });
  if (plan.businessName.trim()) db().prepare("UPDATE workspaces SET name = ? WHERE id = ?").run(plan.businessName.trim().slice(0, 120), ws);

  const done = { team: false, template: "", phone: false };
  // The full team first, so the template's agents join its service department.
  if (!ceoOf(ws)) {
    try {
      installTeam(ws);
      done.team = true;
    } catch {
      /* no team for this market, or no room on the plan: the template still helps */
    }
  }
  const t = templates.find((x) => x.key === plan.template);
  const hasApps = !!db().prepare("SELECT 1 FROM apps WHERE workspace_id = ? LIMIT 1").get(ws);
  if (t && !hasApps) {
    try {
      installTemplate(ws, t.key);
      done.template = t.name;
    } catch {
      /* plan limits: the profile and the team are enough to start */
    }
  }
  if (phone.trim()) {
    try {
      done.phone = setOwnerPhones(ws, [phone]).length > 0;
    } catch {
      /* a number we cannot read: they can add it in the settings */
    }
  }
  // A brand from day one: a logo set in type, colours and fonts that fit the business (changed any time).
  let brand = false;
  try {
    await suggestBrand(ws, { apply: true });
    brand = true;
  } catch {
    /* the brand screen offers it again */
  }
  db().prepare("UPDATE workspaces SET onboarded_at = ? WHERE id = ?").run(now(), ws);
  // Noa writes first: the owner never has to start the conversation. Outside WhatsApp's 24-hour window
  // this goes as the approved template once there is one; the button on the last screen covers the rest.
  let greeted = false;
  if (done.phone) {
    const first = ((db().prepare("SELECT u.name FROM users u JOIN members m ON m.user_id = u.id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(ws) as { name: string } | undefined)?.name ?? "").split(" ")[0];
    greeted = await notifyOwner(ws, wsText(ws, "welcome.waHello", { name: first })).catch(() => false);
  }
  const line = whatsappSender(ws).replace(/\D/g, "");
  logActivity(ws, "profile", plan.businessName);
  const agents = (db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ?").get(ws) as { n: number }).n;
  const { ownerCode } = await import("./ownerline");
  return { name: plan.businessName, about: plan.about, services: plan.services.map((s) => s.name), agents, ...done, greeted, line, brand, code: ownerCode(ws) };
}

/** Marks the questions as seen without answering (the owner chose to skip). */
export function skipOnboarding(ws: string) {
  db().prepare("UPDATE workspaces SET onboarded_at = ? WHERE id = ?").run(now(), ws);
}
