import { z } from "zod";
import { db, now, logActivity } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import { parseProfile } from "../../shared/profile";
import { saveProfile } from "./profile";
import { installTemplate, listTemplates } from "./templates";
import { addFrontDesk, ceoOf, installTeam } from "./team";
import { getTemplate } from "../../shared/templates";
import { frontDeskOf } from "../upgrades/frontDesk";
import { notifyOwner, ownerOf, ownerPhones, setOwnerPhones } from "./ownerline";
import { mailConfigured, sendMail } from "../mailer";
import { whatsappConfigured, whatsappSender } from "../channels";
import { ENV } from "../env";
import { wsText } from "../locale";
import { suggestBrand } from "./brandkit";
import { isStandInName } from "../../shared/businessName";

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
  businessName: z.string().describe("the business's name if given (in the answers, else the registered name), else a short natural name from the answers"),
  about: z.string().describe("3-6 sentences about the business, in its own voice (we), rewritten well: only facts from the answers, never copied word for word"),
  services: z.array(z.object({ name: z.string(), price: z.string(), notes: z.string() })).describe("what it sells, prices only if given"),
  address: z.string(),
  serviceArea: z.string(),
  hours: z.string(),
  tone: z.enum(["warm", "professional", "casual", "luxury"]),
  template: z.string().describe("the key of the template that fits best, or 'none'"),
});

/** Builds the business from the answers: profile, team, the fitting template, the owner's WhatsApp. */
export async function finishOnboarding(ws: string, answers: { q: string; a: string }[], phone: string, onStage: (s: Stage) => void = () => {}) {
  onStage("reading");
  const templates = listTemplates(ws);
  // The name they typed when they signed up is their name: a name made up from the answers never replaces it.
  const registered = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string }).name;
  const plan = await generateStructured({
    workspaceId: ws,
    feature: "onboarding",
    schema: Plan,
    system:
      `You turn a new owner's short answers into their business profile. Write in ${lang(ws)}. Use only what they said; ` +
      `never invent prices, addresses or hours (leave empty). Choose the template made for this very kind of business, or 'none' when none is (a dog groomer is not a beauty salon: its questions would be wrong). ` +
      `Owners write fast and not always well: write the description as a good copywriter would, clear, warm and natural, ` +
      `with correct spelling and grammar, facts in a sensible order, no repetition and no hype. Keep every fact, add none.`,
    prompt:
      answers.map((b) => `Q: ${b.q}\nA: ${b.a}`).join("\n\n") +
      (isStandInName(registered) ? "" : `\n\nRegistered name: ${registered}`) +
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

  onStage("team");
  const done = { team: false, template: "", phone: false };
  // The full team first, so the template's agents join its service department.
  const t = templates.find((x) => x.key === plan.template);
  const hasApps = !!db().prepare("SELECT 1 FROM apps WHERE workspace_id = ? LIMIT 1").get(ws);
  // X7: one front desk. When the chosen template brings its own receptionist (it knows the trade),
  // the team is installed without its generic front desk, and the receptionist answers customers.
  const templateDesk = !!(t && !hasApps && getTemplate(t.key)?.agents.some((a) => a.widget_enabled));
  if (!ceoOf(ws)) {
    try {
      installTeam(ws, { skipFrontDesk: templateDesk });
      done.team = true;
    } catch {
      /* no team for this market, or no room on the plan: the template still helps */
    }
  }
  if (t && !hasApps) {
    try {
      installTemplate(ws, t.key);
      done.template = t.name;
    } catch {
      /* plan limits: the profile and the team are enough to start */
    }
  }
  // The template could not be installed after all: the team's own front desk answers instead.
  if (done.team && templateDesk && !frontDeskOf(ws)) addFrontDesk(ws);
  if (phone.trim()) {
    try {
      done.phone = setOwnerPhones(ws, [phone]).length > 0;
    } catch {
      /* a number we cannot read: they can add it in the settings */
    }
  }
  onStage("brand");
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
  const greeted = false; // Maya's first message goes from the job, with the website news in the same message.
  const line = whatsappSender(ws).replace(/\D/g, "");
  logActivity(ws, "profile", plan.businessName);
  const agents = (db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ?").get(ws) as { n: number }).n;
  const { ownerCode } = await import("./ownerline");
  return { name: plan.businessName, about: plan.about, services: plan.services.map((s) => s.name), agents, ...done, greeted, line, brand, code: ownerCode(ws) };
}

export type Stage = "reading" | "team" | "brand";
/** fromZero: the owner said they have no website and asked us to build it all (starter.ts); story: how it started, in their words; publicPhone: the number they want on the page. */
export type FinishInput = { answers: { q: string; a: string }[]; phone: string; website: string; fromZero?: boolean; story?: string; publicPhone?: string };
type JobRow = { status: "running" | "done" | "failed"; stage: string; input: string; result: string; error: string; attempts: number; started_at: number };

/**
 * Building the business runs on the server, apart from the request that asked for it: a phone that goes to
 * another app, a closed tab or a dropped connection don't stop it, and the screen finds it again by asking.
 * The answers are kept with the job, so a restart in the middle starts it again by itself.
 */
const jobs = new Map<string, Promise<void>>();
export const finishDone = (ws: string) => jobs.get(ws) ?? Promise.resolve();

function runJob(ws: string, input: FinishInput) {
  const job = (async () => {
    db().prepare("UPDATE onboarding_jobs SET attempts = attempts + 1 WHERE workspace_id = ?").run(ws);
    try {
      // Their website is read alongside the building (quietly: what it found goes into Maya's one message).
      let site = false;
      const imports = await import("./siteImport");
      if (input.website.trim()) {
        try {
          imports.quietImport(ws, true);
          imports.startImport(ws, input.website);
          site = true;
        } catch {
          imports.quietImport(ws, false);
          /* an address we can't open: they can try again from the business page */
        }
      }
      const built = await finishOnboarding(ws, input.answers, input.phone, (stage) =>
        db().prepare("UPDATE onboarding_jobs SET stage = ? WHERE workspace_id = ?").run(stage, ws)
      );
      // Nothing online yet: the page draft, the Google kit and the first-customers plan are made next, in the background.
      const zero = !!input.fromZero && !input.website.trim();
      if (zero) {
        // The number customers will write to: only the one the owner gave for the page, never their own line with us.
        if (input.publicPhone?.trim() && !parseProfile((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string }).profile).phone.trim()) {
          try {
            (await import("./siteInspect")).setContact(ws, input.publicPhone);
          } catch {
            /* a number we cannot read: the page's check asks for it again */
          }
        }
        try {
          (await import("./starter")).startStarter(ws, input.story);
        } catch (e) {
          console.warn("starter:", (e as Error).message); // a help, never a wall: the business itself is ready
        }
      }
      // The screen shows "ready" at once; Maya's message may wait a little for the website reading.
      const willGreet = readyChannel(ws) === "wa";
      db().prepare("UPDATE onboarding_jobs SET status = 'done', result = ?, finished_at = ? WHERE workspace_id = ?").run(JSON.stringify({ ...built, greeted: willGreet, site, ...(zero ? { starter: true } : {}) }), now(), ws);
      // One message from Maya: hello, the business is ready, and what the website gave (if it's read by now;
      // else it's told on its own when it is).
      let siteNews = "";
      if (site) {
        await Promise.race([imports.importDone(ws), new Promise((r) => setTimeout(r, 90e3))]);
        const st = imports.importStatus(ws);
        siteNews = st.status === "ready" ? wsText(ws, "welcome.waSite", { pages: st.result?.pages.length ?? 0 }) : st.status === "running" ? wsText(ws, "welcome.waSiteLater") : "";
        imports.quietImport(ws, false);
      }
      let greeted = false;
      if (readyChannel(ws) === "wa") {
        const first = ((db().prepare("SELECT u.name FROM users u JOIN members m ON m.user_id = u.id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(ws) as { name: string } | undefined)?.name ?? "").split(" ")[0];
        const siteReady = siteNews && imports.importStatus(ws).status === "ready";
        const { needsOptions } = await import("./nudges");
        const text = wsText(ws, "welcome.waHello", { options: needsOptions(ws), name: first, site: siteNews ? `${siteNews}\n\n` : "", link: `${ENV.publicUrl ?? ""}/${siteReady ? "business" : "dashboard"}` }).replace(/ ,/, ",");
        greeted = await notifyOwner(ws, text).catch(() => false);
        if (greeted) {
          // The hello ends with what the owner needs: kept in their conversation with Maya, so the answer has context.
          const { markNudge } = await import("./nudges");
          markNudge(ws, "needs");
          const { teamLead } = await import("./ownerline");
          const { appendMessages, findOrCreateConversation, OUTSIDE_NOTICE } = await import("./agents");
          const lead = teamLead(ws);
          const phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
          if (lead && phone) {
            const conv = findOrCreateConversation(ws, lead.id, "agent", "owner_whatsapp", `whatsapp:${phone}`, wsText(ws, "ownerLine.title"));
            appendMessages(conv, [
              { role: "user", content: wsText(ws, "nudge.trigger", { key: "welcome" }) },
              { role: "assistant", content: [{ type: "text", text }] },
            ], OUTSIDE_NOTICE);
          }
        }
      }
      const r = { ...built, greeted };
      // They may have left the page: when Maya couldn't write on WhatsApp, an e-mail says it's ready.
      if (!r.greeted && readyChannel(ws) === "mail")
        await sendMail({ to: ownerEmail(ws), subject: wsText(ws, "welcome.mailReadySubject"), text: wsText(ws, whatsappConfigured() ? "welcome.mailReadyText" : "welcome.mailReadyTextNoWa", { link: `${ENV.publicUrl}/welcome` }) }).catch(() => false);
      // Then the template's blanks, from what they just told us (after "ready": nobody waits for it).
      await import("./profile").then((m) => m.autoFillPlaceholders(ws)).catch(() => {});
    } catch (e) {
      db().prepare("UPDATE onboarding_jobs SET status = 'failed', error = ?, finished_at = ? WHERE workspace_id = ?").run(String((e as Error).message).slice(0, 300), now(), ws);
    }
  })().finally(() => jobs.delete(ws));
  jobs.set(ws, job);
}

const ownerEmail = (ws: string) =>
  (db().prepare("SELECT u.email FROM users u JOIN members m ON m.user_id = u.id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(ws) as { email: string } | undefined)?.email ?? "";
function readyChannel(ws: string): "wa" | "mail" | "" {
  if (whatsappConfigured() && ownerPhones(ws).some((p) => ownerOf(p) === ws)) return "wa";
  if (mailConfigured() && ownerEmail(ws)) return "mail";
  return "";
}

/** Where the building stands: what the screen shows, whenever it asks. */
export function finishStatus(ws: string) {
  const r = db().prepare("SELECT status, stage, input, result, error FROM onboarding_jobs WHERE workspace_id = ?").get(ws) as Pick<JobRow, "status" | "stage" | "input" | "result" | "error"> | undefined;
  if (!r) return { status: "none" as const };
  // "We'll tell you when it's ready" is promised only where it will happen: WhatsApp goes only to a number this
  // business has verified (a typed number may be someone else's), else the account's e-mail.
  const tell = readyChannel(ws);
  return { status: r.status, stage: r.stage, tell, result: r.status === "done" ? JSON.parse(r.result) : undefined, failed: r.status === "failed" };
}

/** Starts building (or joins the building already under way); asking again after a failure tries again. */
export function startFinish(ws: string, input: FinishInput) {
  const r = db().prepare("SELECT status, started_at FROM onboarding_jobs WHERE workspace_id = ?").get(ws) as Pick<JobRow, "status" | "started_at"> | undefined;
  if (r?.status === "done") return finishStatus(ws);
  if (r?.status === "running" && (jobs.has(ws) || now() - r.started_at < 3 * 60e3)) return finishStatus(ws);
  db()
    .prepare("INSERT INTO onboarding_jobs (workspace_id, status, stage, input, result, error, attempts, started_at, finished_at) VALUES (?, 'running', '', ?, '', '', 0, ?, 0) ON CONFLICT(workspace_id) DO UPDATE SET status = 'running', stage = '', input = excluded.input, result = '', error = '', attempts = 0, started_at = excluded.started_at, finished_at = 0")
    .run(ws, JSON.stringify(input), now());
  runJob(ws, input);
  return finishStatus(ws);
}

/** Tries a failed building again with the answers it kept (the screen may no longer have them). */
export function retryFinish(ws: string) {
  const r = db().prepare("SELECT status, input FROM onboarding_jobs WHERE workspace_id = ?").get(ws) as Pick<JobRow, "status" | "input"> | undefined;
  if (!r) return finishStatus(ws);
  if (r.status === "failed") db().prepare("UPDATE onboarding_jobs SET status = 'running', started_at = 0 WHERE workspace_id = ?").run(ws);
  return r.status === "failed" ? startFinish(ws, JSON.parse(r.input) as FinishInput) : finishStatus(ws);
}

/** At start-up: a building that a restart cut off starts again (twice at most), so nobody waits for nothing. */
export function resumeFinishes() {
  const rows = db().prepare("SELECT workspace_id, input, attempts FROM onboarding_jobs WHERE status = 'running'").all() as { workspace_id: string; input: string; attempts: number }[];
  for (const r of rows) {
    if (r.attempts >= 3) {
      db().prepare("UPDATE onboarding_jobs SET status = 'failed', error = 'interrupted', finished_at = ? WHERE workspace_id = ?").run(now(), r.workspace_id);
      continue;
    }
    db().prepare("UPDATE onboarding_jobs SET started_at = ? WHERE workspace_id = ?").run(now(), r.workspace_id);
    runJob(r.workspace_id, JSON.parse(r.input) as FinishInput);
  }
  return rows.length;
}

/** Marks the questions as seen without answering (the owner chose to skip). */
export function skipOnboarding(ws: string) {
  db().prepare("UPDATE workspaces SET onboarded_at = ? WHERE id = ?").run(now(), ws);
}
