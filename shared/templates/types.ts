import type { AppSpec } from "../appSpec";
import type { Locale } from "../locale";

/** Tool keys an agent can get (mirrors TOOL_CATALOG in server/modules/tools.ts; a test keeps them in step). */
export const TEMPLATE_TOOL_KEYS = ["knowledge", "read_data", "write_data", "messaging", "web_search"] as const;
export type ToolKey = (typeof TEMPLATE_TOOL_KEYS)[number];

/** Same fields as AgentDraft in server/routes/agents.ts, plus where the agent sits in the team. */
export type TemplateAgent = {
  name: string;
  role: "manager" | "specialist";
  description: string;
  instructions: string;
  rules: string;
  tools: ToolKey[];
  /** First message for customers; empty for agents that don't talk to customers. */
  greeting: string;
  widget_enabled?: boolean;
};

export type TemplateDoc = { title: string; body: string };

/** A recurring job for one agent. The agent only drafts: messages wait in the outbox for the owner. */
export type TemplateRoutine = { name: string; agent: string; prompt: string; everyMinutes: number };

/**
 * A ready start for one kind of business: apps, an agent team and sample knowledge,
 * all written in the template's language. Text in [square brackets] is for the owner to fill in.
 */
export type Template = {
  key: string;
  locale: Locale;
  vertical: "hospitality";
  /** Shown in the picker, in the template's language. */
  name: string;
  description: string;
  icon: string;
  /** Prefills workspaces.business_description. */
  businessDescription: string;
  apps: AppSpec[];
  agents: TemplateAgent[];
  docs: TemplateDoc[];
  routines: TemplateRoutine[];
  /** The main things the owner fills in after installing; each starts a [bracket] in the docs. */
  placeholders: string[];
};
