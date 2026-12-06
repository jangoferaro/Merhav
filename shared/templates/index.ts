import type { Locale } from "../locale";
import type { Template } from "./types";
import { heBeauty } from "./he-beauty";
import { heTrades } from "./he-trades";
import { heFreelancer } from "./he-freelancer";
import { heLessons } from "./he-lessons";
import { heFitness } from "./he-fitness";
import { heBnb, heFarmstay } from "./he-hospitality";
import { itAgriturismo, itBnb } from "./it-hospitality";
import { itLessons } from "./it-lessons";
import { itFitness } from "./it-fitness";
import { itBeauty } from "./it-beauty";
import { itTrades } from "./it-trades";
import { itProfessional } from "./it-professional";

export type { Template, TemplateAgent, TemplateDoc, TemplateRoutine } from "./types";

/** Every template. Market sessions add theirs here (one file per template). */
export const TEMPLATES: Template[] = [
  heBeauty, heTrades, heFreelancer, heLessons, heFitness, heBnb, heFarmstay,
  itBnb, itAgriturismo, itLessons, itFitness, itBeauty, itTrades, itProfessional,
];

export const templatesFor = (locale: Locale) => TEMPLATES.filter((t) => t.locale === locale);
export const getTemplate = (key: string) => TEMPLATES.find((t) => t.key === key) ?? null;
export const findTemplate = getTemplate;
