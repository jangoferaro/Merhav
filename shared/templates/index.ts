import type { Locale } from "../locale";
import type { Template } from "./types";
import { heBeauty } from "./he-beauty";
import { heTrades } from "./he-trades";
import { heFreelancer } from "./he-freelancer";
import { itAgriturismo, itBnb } from "./it-hospitality";

export type { Template, TemplateAgent, TemplateDoc, TemplateRoutine } from "./types";

/** Every template. Market sessions add theirs here (one file per template). */
export const TEMPLATES: Template[] = [heBeauty, heTrades, heFreelancer, itBnb, itAgriturismo];

export const templatesFor = (locale: Locale) => TEMPLATES.filter((t) => t.locale === locale);
export const getTemplate = (key: string) => TEMPLATES.find((t) => t.key === key) ?? null;
export const findTemplate = getTemplate;
