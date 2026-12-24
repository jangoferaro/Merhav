import { z } from "zod";
import { db, logActivity } from "../db";
import { parseProfile, ProfileSchema, completeness, findPlaceholders, type Profile } from "../../shared/profile";
import { generateStructured } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { languageName } from "../../shared/locale";
import { replaceDocumentContent } from "./brain";
import { listAgents, saveAgent } from "./agents";

export function getProfile(workspaceId: string) {
  const w = db().prepare("SELECT business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { business_description: string; profile: string };
  const profile = parseProfile(w.profile);
  return { about: w.business_description, profile, completeness: completeness(profile, w.business_description) };
}

export function saveProfile(workspaceId: string, about: string, profile: Profile) {
  const clean = ProfileSchema.parse(profile), before = getProfile(workspaceId);
  db().prepare("UPDATE workspaces SET business_description = ?, profile = ? WHERE id = ?").run(about.slice(0, 4000), JSON.stringify(clean), workspaceId);
  // What this took the place of stays with the record (nobody is shown it): a text lost by mistake can be put back.
  const after = getProfile(workspaceId), is: Record<string, unknown> = { about: after.about, ...after.profile };
  const was = Object.entries({ about: before.about, ...before.profile }).filter(([k, v]) => v.length && JSON.stringify(v) !== JSON.stringify(is[k]));
  logActivity(workspaceId, "profile", wsText(workspaceId, "activity.profileSaved"), was.length ? { was: Object.fromEntries(was) } : {});
  return after;
}

type Place = { kind: "doc" | "agent" | "about"; id: string; title: string };

/** Every [placeholder] still left in the documents, the agents and the business description. */
export function listPlaceholders(workspaceId: string) {
  const found = new Map<string, Place[]>();
  const note = (text: string, place: Place) => {
    for (const token of findPlaceholders(text)) {
      const list = found.get(token) ?? [];
      if (!list.some((p) => p.kind === place.kind && p.id === place.id)) list.push(place);
      found.set(token, list);
    }
  };
  const ws = db().prepare("SELECT business_description FROM workspaces WHERE id = ?").get(workspaceId) as { business_description: string };
  note(ws.business_description, { kind: "about", id: workspaceId, title: "" });
  for (const d of db().prepare("SELECT id, title, content FROM docs WHERE workspace_id = ?").all(workspaceId) as { id: string; title: string; content: string }[]) {
    note(d.content, { kind: "doc", id: d.id, title: d.title });
  }
  for (const a of listAgents(workspaceId)) note([a.description, a.instructions, a.rules, a.greeting].join("\n"), { kind: "agent", id: a.id, title: a.name });
  return [...found.entries()].map(([token, places]) => ({ token, places }));
}

/** Replaces "[token]" with the owner's value everywhere it appears. Returns how many places changed. */
export function fillPlaceholders(workspaceId: string, values: Record<string, string>) {
  const entries = Object.entries(values).filter(([, v]) => v.trim());
  if (!entries.length) return { changed: 0 };
  const fill = (text: string) => entries.reduce((t, [token, value]) => t.split(`[${token}]`).join(value.trim()), text);
  let changed = 0;

  const ws = db().prepare("SELECT business_description FROM workspaces WHERE id = ?").get(workspaceId) as { business_description: string };
  const about = fill(ws.business_description);
  if (about !== ws.business_description) {
    db().prepare("UPDATE workspaces SET business_description = ? WHERE id = ?").run(about, workspaceId);
    changed++;
  }
  for (const d of db().prepare("SELECT id, content FROM docs WHERE workspace_id = ?").all(workspaceId) as { id: string; content: string }[]) {
    const next = fill(d.content);
    if (next !== d.content) {
      replaceDocumentContent(workspaceId, d.id, next);
      changed++;
    }
  }
  for (const a of listAgents(workspaceId)) {
    const next = { description: fill(a.description), instructions: fill(a.instructions), rules: fill(a.rules), greeting: fill(a.greeting) };
    if (next.description !== a.description || next.instructions !== a.instructions || next.rules !== a.rules || next.greeting !== a.greeting) {
      saveAgent(workspaceId, { ...a, ...next }, a.id);
      changed++;
    }
  }
  logActivity(workspaceId, "profile", wsText(workspaceId, "activity.placeholdersFilled", { n: changed }));
  return { changed };
}

const AgentBrief = z.object({
  instructions: z.string().describe("working instructions for this agent, in the business language: what to do in the common situations, step by step, specific to this business"),
  rules: z.string().describe("hard rules, one per line, in the business language"),
  greeting: z.string().describe("first message to customers, in the business language, or empty for agents that don't talk to customers"),
});
const Briefs = z.object({ agents: z.array(z.object({ id: z.string(), brief: AgentBrief })) });

/**
 * Rewrites every agent's instructions, rules and greeting from the profile, with the model.
 * The facts themselves stay in the profile (agents receive it on every turn); the instructions
 * say how to work with them. Needs the API key.
 */
export async function compileAgentBriefs(workspaceId: string) {
  const { about, profile } = getProfile(workspaceId);
  const agents = listAgents(workspaceId);
  if (!agents.length) return { updated: 0 };
  const lang = languageName(workspaceLocale(workspaceId));
  const result = await generateStructured({
    workspaceId,
    feature: "profile_compile",
    schema: Briefs,
    system: `You write the working instructions for a small business's AI agents. Each agent will also receive the full business profile on every turn, so do not copy prices, hours or policies into the instructions: refer to them ("quote the price from the profile"). Write instructions that make the agent excellent at its role for this specific business: what to ask, in what order, when to record a lead or booking, when to hand off to a person, how to close. Keep each agent's instructions under 250 words. Write everything in ${lang}. Greetings: one or two short, warm sentences, no placeholders, no brackets.`,
    prompt: `About the business:\n${about}\n\nProfile (JSON):\n${JSON.stringify(profile)}\n\nAgents:\n${agents
      .map((a) => `- id ${a.id} | ${a.name} | ${a.role} | role: ${a.description} | tools: ${a.tools.join(", ")} | talks to customers: ${a.widget_enabled || a.role === "manager" ? "yes" : "no"}\n  current instructions: ${a.instructions.slice(0, 800)}`)
      .join("\n")}`,
  });
  let updated = 0;
  for (const { id, brief } of result.agents) {
    const a = agents.find((x) => x.id === id);
    if (!a) continue;
    saveAgent(workspaceId, { ...a, instructions: brief.instructions, rules: brief.rules, greeting: a.role === "manager" || a.widget_enabled ? brief.greeting : a.greeting }, a.id);
    updated++;
  }
  logActivity(workspaceId, "profile", wsText(workspaceId, "activity.briefsCompiled", { n: updated }));
  return { updated };
}

/**
 * The template's [blanks] filled from what we already know: the profile, the owner's first answers and their
 * website. Only facts they gave; what nobody said (a price, a payment term) stays blank for the owner.
 */
export async function autoFillPlaceholders(workspaceId: string) {
  const tokens = listPlaceholders(workspaceId).map((p) => p.token);
  if (!tokens.length) return { changed: 0, filled: 0 };
  const w = db().prepare("SELECT business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { business_description: string; profile: string };
  const answers = (db().prepare("SELECT input FROM onboarding_jobs WHERE workspace_id = ?").get(workspaceId) as { input: string } | undefined)?.input ?? "";
  const site = (db().prepare("SELECT result FROM site_imports WHERE workspace_id = ? AND status IN ('ready','dismissed')").get(workspaceId) as { result: string } | undefined)?.result ?? "";
  const facts = [
    `About: ${w.business_description}`,
    `Profile: ${w.profile}`,
    answers && `First answers: ${JSON.stringify((JSON.parse(answers) as { answers: unknown }).answers)}`,
    site && `From their website: ${JSON.stringify((JSON.parse(site) as { extract?: unknown }).extract ?? {}).slice(0, 8000)}`,
  ].filter(Boolean).join("\n\n");
  const out = await generateStructured({
    workspaceId,
    feature: "placeholders",
    schema: z.object({ values: z.array(z.object({ token: z.string(), value: z.string() })) }),
    system:
      `You fill blanks in a business's texts from facts the owner gave. Write each value in ${languageName(workspaceLocale(workspaceId))}, short, ` +
      "as it would read in a sentence. Use only the facts below. Never invent prices, terms, policies, names or numbers: " +
      "when the facts don't say it, return an empty value. When \"given\" in the profile is free, nobody pays here: a blank about prices or payment says so, in a word or two.",
    prompt: `Facts:\n${facts.slice(0, 16000)}\n\nBlanks to fill: ${tokens.join(", ")}`,
  });
  const values = Object.fromEntries(out.values.filter((v) => tokens.includes(v.token) && v.value.trim()).map((v) => [v.token, v.value.trim().slice(0, 600)]));
  const filled = Object.keys(values).length;
  return { ...fillPlaceholders(workspaceId, values), filled };
}
