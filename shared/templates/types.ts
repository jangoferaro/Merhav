import type { AppSpec } from "../appSpec";
import type { Locale } from "../locale";
import type { ToolKey } from "../tools";

export type TemplateAgent = {
  name: string;
  description: string;
  instructions: string;
  rules: string;
  tools: ToolKey[];
  greeting: string;
  /** Exactly one "manager" per template; every specialist is placed under it. */
  role: "manager" | "specialist";
  widget_enabled?: boolean;
};

export type TemplateDoc = { title: string; body: string };

export type TemplateRoutine = {
  name: string;
  prompt: string;
  every_minutes: number;
  /** Name of the template agent that runs it. */
  agent: string;
};

/** A ready-made starting point for one kind of business, written in the market's language. */
export type Template = {
  key: string;
  locale: Locale;
  vertical: string;
  /** Shown in the picker, in the template language. */
  name: string;
  description: string;
  icon: string;
  /** Prefills the workspace description, only when the owner hasn't written one. */
  businessDescription: string;
  apps: AppSpec[];
  agents: TemplateAgent[];
  docs: TemplateDoc[];
  routines?: TemplateRoutine[];
  /**
   * What the owner must fill in after installing, without brackets (e.g. "שעות_פעילות"). In the text
   * they appear as [שעות_פעילות]. Greetings never contain them: customers see greetings as they are.
   */
  placeholders: string[];
};
