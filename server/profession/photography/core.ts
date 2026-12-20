/**
 * THE PHOTOGRAPHY PROFESSION (commercial shots): the second profession on the shared core + locale pattern
 * (../core.ts). One core for every market; the Hebrew and Italian wording is each market's own (the library ships
 * native he / it text for every card, written per market, not translated); nothing here names a business.
 *
 * Source: "Studio 24 Shots HE-IT" (sources/studio-24-shots.json, kept byte for byte as received; SOURCE_SHA256 below).
 * 24 technique cards with stable ids. `kind`, `goals` and `asset_signals` are RETRIEVAL HINTS (the library's own
 * mapping note): never detected facts, never gates, never API fields. They rank cards; they decide nothing about
 * the business. The only hard filters in retrieval are truth ones (a technique that would fabricate something the
 * real material does not show) and the owner's ban on generated video (retrieve.ts).
 *
 * The cards are a creative toolbox: an agent may use one, combine several, change them, invent its own or use none.
 *
 * checkProfession() (the shared drift guard) and auditKnowledge() (the shared market-leak guard, with the markers the
 * design locales already declare) run on load; any problem keeps the capability silent (mode.ts), as with the switch
 * off. The profession's tests run both on the real file.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { auditKnowledge, checkProfession, type Core, type CoreCard, type LocaleLayer, type MarketMarkers } from "../core";
import { HE as DESIGN_HE } from "../design/locales/he";
import { IT as DESIGN_IT } from "../design/locales/it";

export const SOURCE_FILE = path.join(path.dirname(new URL(import.meta.url).pathname), "sources", "studio-24-shots.json");
/** sha256 of the library as received (knowledge-inbox/Studio-24-Shots-HE-IT.json); the test checks the file still matches. */
export const SOURCE_SHA256 = "2c02f26a53c5e6d18cfc05eb8f65871160716151def01ce93c48368183aa6ee6";
export const SOURCE_ID = "studio-24-shots@1";

const Fields = z.object({ name: z.string().min(1), use_when: z.string().min(1), from_existing: z.string().min(1), phone_tip: z.string().min(1), check: z.string().min(1) }).strict();
const CardSchema = z
  .object({
    number: z.number().int(),
    id: z.string().regex(/^[a-z][a-z_]{1,40}$/),
    source_label: z.string(),
    kind: z.string().min(1),
    goals: z.array(z.string().min(1)).min(1),
    asset_signals: z.array(z.string().min(1)).min(1),
    he: Fields,
    it: Fields,
  })
  .strict();
const LibrarySchema = z
  .object({
    version: z.number().int(),
    source: z.object({ title: z.string(), scope: z.string() }).strict(),
    usage: z.object({ he: z.array(z.string().min(1)).length(4), it: z.array(z.string().min(1)).length(4), mapping: z.string() }).strict(),
    cards: z.array(CardSchema).length(24),
    smoke_checks: z.array(z.object({ scenario: z.string(), given: z.string(), expect: z.string() }).strict()),
  })
  .strict();
export type ShotFields = z.infer<typeof Fields>;
export type ShotField = keyof ShotFields;
export type Library = z.infer<typeof LibrarySchema>;

export function loadLibrary(file = SOURCE_FILE): { lib: Library | null; sha: string; error?: string } {
  try {
    const raw = fs.readFileSync(file);
    const sha = crypto.createHash("sha256").update(raw).digest("hex");
    return { lib: LibrarySchema.parse(JSON.parse(raw.toString("utf8"))), sha };
  } catch (e) {
    return { lib: null, sha: "", error: (e as Error).message };
  }
}

const loaded = loadLibrary();
export const LIBRARY: Library | null = loaded.lib;

/** Logic of a shot card (market-neutral). */
export type ShotCard = CoreCard & { shot: string; kind: string; goals: string[]; hints: string[] };

/**
 * One signal for every card: the work is visual (a role that makes, plans, guides or judges pictures is doing visual
 * work: the caller decides, from the role and the task, in code). The cards are not fired by signals like the
 * design cards; they are retrieved by goal and material (retrieve.ts). The signal exists so the shared drift check
 * applies unchanged.
 */
export const SIGNALS = {
  visual_work: { source: "code: a role with a photography slice (roles.ts) is planning, making, guiding or judging a picture or footage", stages: ["shots"] },
};
const cards: ShotCard[] = (LIBRARY?.cards ?? []).map((c) =>
  Object.freeze({ id: `shots.${c.id}`, shot: c.id, stage: "shots", signal: "visual_work", refs: [`${SOURCE_ID}:${c.id}`], pairs: [], domain: c.kind, priority: c.number, kind: c.kind, goals: [...c.goals], hints: [...c.asset_signals] }) as ShotCard
);
export const CORE: Core = { profession: "photography", signals: SIGNALS, cards };
export const SHOT_IDS: readonly string[] = Object.freeze(cards.map((c) => c.shot));
export const GOALS: readonly string[] = Object.freeze([...new Set(cards.flatMap((c) => c.goals))].sort());
export const HINTS: readonly string[] = Object.freeze([...new Set(cards.flatMap((c) => c.hints))].sort());

/** A market's layer: the generic layer (every card's rendering = its name and when to use it) plus every field. */
export type ShotLocale = LocaleLayer & { fields: Record<string, ShotFields>; usage: string[] };
function layer(market: "he" | "it", markers: MarketMarkers | undefined): ShotLocale {
  const byId: Record<string, ShotFields> = {};
  const text: Record<string, string> = {};
  for (const c of LIBRARY?.cards ?? []) {
    byId[`shots.${c.id}`] = c[market];
    text[`shots.${c.id}`] = `${c[market].name}: ${c[market].use_when}`;
  }
  return { locale: market, cards: text, localSignals: {}, local: [], markers, fields: byId, usage: [...(LIBRARY?.usage[market] ?? [])] };
}
/** The market markers are the ones the design locales already declare (one definition per market). */
export const MARKERS: Record<string, MarketMarkers | undefined> = { he: DESIGN_HE.markers, it: DESIGN_IT.markers };
export const LOCALES: Readonly<Record<string, ShotLocale>> = Object.freeze({ he: layer("he", MARKERS.he), it: layer("it", MARKERS.it) });

/** Every field of every card, and the usage notes, as each market reads them: no other market's markers. */
export function shotPieces() {
  const pieces = cards.map((c) => ({
    id: c.id,
    // Each market has its own text for every card: a card reaches every market, in that market's words.
    scope: undefined,
    text: (m: string) => {
      const f = LOCALES[m]?.fields[c.id];
      return f ? Object.values(f).join("\n") : "";
    },
  }));
  pieces.push({ id: "shots.usage", scope: undefined, text: (m: string) => (LOCALES[m]?.usage ?? []).join("\n") });
  return pieces;
}

export const PROBLEMS: readonly string[] = Object.freeze([
  ...(LIBRARY ? [] : [`library: ${loaded.error ?? "not loaded"}`]),
  ...(LIBRARY && loaded.sha !== SOURCE_SHA256 ? [`library: sha256 ${loaded.sha.slice(0, 16)} is not the received ${SOURCE_SHA256.slice(0, 16)}`] : []),
  ...(LIBRARY && new Set(SHOT_IDS).size !== SHOT_IDS.length ? ["library: duplicate card id"] : []),
  ...checkProfession(CORE, Object.values(LOCALES)),
  ...auditKnowledge(shotPieces(), MARKERS),
]);

export const cardOf = (shot: string): ShotCard | undefined => cards.find((c) => c.shot === shot || c.id === shot);
export const fieldsOf = (market: string, shot: string): ShotFields | undefined => LOCALES[market]?.fields[`shots.${shot.replace(/^shots\./, "")}`];
