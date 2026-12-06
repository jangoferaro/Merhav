import type { Locale } from "../locale";
import { itAgriturismo, itBnb } from "./it-hospitality";
import type { Template } from "./types";

export type { Template, TemplateAgent, TemplateDoc, TemplateRoutine, ToolKey } from "./types";

/** Ready starts for new workspaces. Each one is written in its own language. */
export const TEMPLATES: Template[] = [itBnb, itAgriturismo];

export const templatesFor = (locale: Locale) => TEMPLATES.filter((t) => t.locale === locale);
export const findTemplate = (key: string) => TEMPLATES.find((t) => t.key === key);
