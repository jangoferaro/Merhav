/**
 * 7D.5 parts 6/7: concepts before looks, and references by principle.
 *
 * The collaboration of Alon (creative lead), Tamar (designer) and Adi (copywriter) on an ad, at three costs:
 *   solo   Tamar writes the concepts herself with Alon's method (propose_directions with a concept each): free.
 *   team   ask_concept_team: Alon's insight-to-idea and Adi's copy role in ONE structured call (not three agent
 *          turns, each with its own system prompt and tools). About $0.05-0.15.
 *   full   ask_teammate to Alon and to Adi: two full agent turns. Only when the owner asks for their work by name.
 * Tamar stays the designer: she weighs the concepts, may reject all of them, and produces the chosen one.
 *
 * References: retrieved for the job by the brief and by facet (principle, emotion, composition, execution),
 * from any industry; what was retrieved is kept on the job, and a concept that applies one names it and its
 * principle. Only the analysis text is used: no picture of a reference is fetched or reproduced.
 */
import { z } from "zod";
import { generateStructured } from "../../llm";
import { db } from "../../db";
import { DesignDirection, conceptProblems, directionProblems, saveDirections } from "./directions";
import { allRefs, type DesignRef } from "./library";
import { queryTokens } from "./glossary";
import { tokens } from "../studio/refbank.js";
import type { AdJob } from "./adJob";

export type Facet = "brief" | "principle" | "emotion" | "composition" | "execution";
export type Retrieved = { id: string; facet: Facet; score: number; principle: string; industry: string; evidence: string; /** 7D.5-D: what reached the model: text only, or text and a licensed thumbnail. */ passedAs?: "text" | "text+thumbnail"; passedChars?: number };

/**
 * References for a job, by facet. Each facet reads the fields that carry it; industry is never a filter (a
 * bakery may learn from an airline). Returns at most k, the best facet per reference.
 */
export function retrieveRefs(q: Partial<Record<Facet, string>>, k = 4): { ref: DesignRef; hit: Retrieved }[] {
  const FIELDS: Record<Facet, (r: DesignRef) => string> = {
    brief: (r) => [r.challenge, r.idea, r.area, ...r.tags].join(" "),
    principle: (r) => [r.principle, r.idea, r.learnWithoutCopying].join(" "),
    emotion: (r) => [r.strength, r.observed, r.idea].join(" "),
    composition: (r) => [r.observed, r.execution].join(" "),
    execution: (r) => [r.execution, r.apply].join(" "),
  };
  const best = new Map<string, { ref: DesignRef; hit: Retrieved }>();
  for (const [facet, text] of Object.entries(q) as [Facet, string][]) {
    const qt = queryTokens(text ?? "");
    if (!qt.size) continue;
    for (const r of allRefs()) {
      if (r.status !== "analysed") continue;
      const body = tokens(FIELDS[facet](r));
      let sc = 0;
      for (const w of qt) if (body.has(w)) sc++;
      const score = sc / Math.sqrt(qt.size);
      if (score <= 0) continue;
      const had = best.get(r.id);
      if (!had || had.hit.score < score) best.set(r.id, { ref: r, hit: { id: r.id, facet, score: Math.round(score * 100) / 100, principle: r.principle.slice(0, 240), industry: r.industries.join(", ") || r.area, evidence: r.evidence } });
    }
  }
  return [...best.values()].sort((a, b) => b.hit.score - a.hit.score).slice(0, k);
}

/** Keeps what was retrieved for a job (and why), so the report can say which principle was applied. */
export function recordRetrieved(ws: string, jobId: string, hits: Retrieved[]) {
  const row = db().prepare("SELECT refs FROM ad_jobs WHERE id = ? AND workspace_id = ?").get(jobId, ws) as { refs: string } | undefined;
  if (!row) return;
  const had = JSON.parse(row.refs || "[]") as Retrieved[];
  const ids = new Set(had.map((h) => h.id));
  db().prepare("UPDATE ad_jobs SET refs = ? WHERE id = ? AND workspace_id = ?").run(JSON.stringify([...had, ...hits.filter((h) => !ids.has(h.id))]), jobId, ws);
}

const TeamConcept = DesignDirection.extend({
  concept: DesignDirection.shape.concept.unwrap(),
  /** The reference whose principle this concept applies, if any (its id from the list given), and how. */
  reference: z.object({ id: z.string(), principleApplied: z.string().min(10).max(300) }).nullable(),
});
const TeamOut = z.object({ concepts: z.array(TeamConcept).length(3) });

const SYSTEM = `You are two people of a small business's team working together in one answer.
Alon, the creative lead: finds the human insight behind the purchase, the customer's real need, the promise the business can credibly make, and ONE advertising idea that turns them into something seen.
Adi, the copywriter: decides what the words do (the copy's role) and what they leave to the picture.
Give three concepts that differ in substance: a different insight or need or promise, and a different idea. A new colour, font, crop or photo treatment is NOT a new concept.
Rules: state only facts from the business's verified details (prices, hours, offers); never invent a price, a date, an offer or a contact. The designer works with free local tools (the owner's photo, local processing, cut-out, sets built in code, typography); a paid AI picture or edit only when it adds real artistic value, with its cost.
Each concept also has the craft fields (composition, typography, colour, materiality, imagery) so the designer can weigh it.
References are given as principles from other work, any industry: you may apply one principle (name it); never copy a look.`;

export async function conceptTeam(ws: string, j: AdJob, question: string, facets: Partial<Record<Exclude<Facet, "brief">, string>> = {}): Promise<{ ok: true; id: string; shown: DesignDirection[] } | { ok: false; problems: string[] }> {
  const b = j.brief;
  // 7D.5-D: knowledge retrieval as a structured step: by facet, at most 4, what was passed written down per reference.
  const hits = retrieveRefs({ brief: `${b.sells} ${b.audience} ${b.goal}`, emotion: b.desire, principle: `${b.stopper} ${b.unique}`, ...Object.fromEntries(Object.entries(facets).filter(([, v]) => v?.trim())) }, 4);
  const { refsForModel } = await import("./refVisuals");
  const given = await refsForModel(hits.map((h) => h.ref));
  recordRetrieved(ws, j.id, hits.map((h) => { const p = given.passed.find((x) => x.id === h.hit.id); return { ...h.hit, passedAs: p?.as ?? "text", passedChars: p?.chars ?? 0 }; }));
  const d = j.delivery;
  const prompt = [
    `The owner asked: ${j.request}`,
    `Brief (Tamar's reading; "unknown" means not known): sells ${b.sells}; audience ${b.audience}; goal ${b.goal}; what stops a viewer ${b.stopper}; what makes them want it ${b.desire}; unique ${b.unique}.`,
    j.photo ? `The owner's photo, as Tamar read it: composition ${j.photo.composition}; light ${j.photo.light}; product ${j.photo.productQuality}; distractions ${j.photo.distractions}; commercial potential ${j.photo.commercialPotential}.` : "",
    d ? `Delivery: ${d.platform}, ${d.format} ${d.width}x${d.height}, ${d.language}. Verified facts: ${d.facts.join("; ") || "none"}. Real contact: ${d.business.contact.join("; ") || "none"}.` : "",
    `Tamar asks: ${question}`,
    hits.length ? `References (principles to learn from: composition, light, idea, type, visual language; never a look to copy):\n${given.text}` : "References: none matched.",
  ]
    .filter(Boolean)
    .join("\n\n");
  const out = await generateStructured({ workspaceId: ws, feature: "design_concepts", schema: TeamOut, system: SYSTEM, prompt, effort: "medium", maxTokens: 6000, ...(given.images.length ? { images: given.images.map((i) => ({ mime: i.source.media_type, data: i.source.data })) } : {}) });
  const ds: DesignDirection[] = out.concepts.map(({ reference, ...c }) => ({ ...c, ...(reference ? { reference } : {}) }) as DesignDirection);
  const known = new Set(hits.map((h) => h.ref.id));
  const problems = [
    ...directionProblems(ds),
    ...conceptProblems(ds),
    ...out.concepts.filter((c) => c.reference && !known.has(c.reference.id)).map((c) => `"${c.name}" names a reference that was not given (${c.reference!.id})`),
  ];
  if (problems.length) return { ok: false, problems };
  const { id, shown } = saveDirections(ws, j.request, ds, { source: "alon+adi (one combined call)" });
  return { ok: true, id, shown };
}
