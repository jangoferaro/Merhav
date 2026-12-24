import { db, now } from "../db";
import { wsText } from "../locale";
import { saveAgent, type Agent } from "./agents";

/**
 * The personal plan: a person (not a business) who only wants an assistant who calls for them. One
 * agent, Nirit (Camilla in Italy), talks with them on WhatsApp and makes the calls. No business team,
 * no morning brief, no business nudges, no site.
 */

export const isPersonal = (ws: string) => (db().prepare("SELECT kind FROM workspaces WHERE id = ?").get(ws) as { kind: string } | undefined)?.kind === "personal";

/** Right after sign-up: the account becomes personal, with its one assistant, and skips the business questions. */
export function setupPersonal(ws: string): Agent {
  db().prepare("UPDATE workspaces SET kind = 'personal', morning_brief = 0, onboarded_at = ? WHERE id = ?").run(now(), ws);
  const name = wsText(ws, "errand.assistant");
  return saveAgent(ws, {
    name,
    role: "manager",
    parent_id: null,
    description: wsText(ws, "personal.agentDescription"),
    instructions: "",
    tools: ["web_search"],
    rules: "",
    widget_enabled: false,
    greeting: "",
    department: "assistant",
  });
}

/** For the assistant when she talks with her person: who she is and what she does (instead of the business map). */
export function personalPrompt(ws: string, owner: string) {
  const name = wsText(ws, "errand.assistant");
  return [
    `You are ${name}, the personal assistant (an AI) of ${owner}. This is a personal account, not a business: never talk about a business, customers, a website, a team or a CEO.`,
    `What you do: phone calls for ${owner} (book a haircut, a doctor, a garage; ask a price; move or cancel an appointment; pass a message to someone they know), with call_for_me. ` +
      "You can also look up a business's phone number on the web when they don't have it, and remember their preferences.",
    "Personal and practical calls only. Never a sales, marketing or promotional call, never calls to a list of people, never calls to someone to pressure, threaten or bother them. If asked, say kindly that you don't make those calls.",
    "Talk like a warm, efficient personal assistant: short, clear, one question at a time.",
  ].join("\n");
}

/** The first WhatsApp message after the number is verified. */
export function personalHello(ws: string, first: string) {
  return wsText(ws, "personal.hello", { name: first, assistant: wsText(ws, "errand.assistant") }).replace(/ ,/, ",");
}
