/**
 * The design toolkit in the product's real work paths, behind DESIGN_TOOLKIT (default off: every function below
 * returns null / "" / the list it was given before reading anything, so requests are byte-identical to before).
 *
 *  - agent turns (agents.ts runTurn), roles with a real use only (ROLES):
 *      a short role note at the end of the system prompt (when to use the toolkit and when not), and
 *      the design_toolkit tool, which retrieves a focused slice DURING the work (a tool result) or runs the local
 *      copy check on a draft; the owner-facing CEO also gets set_page_signature (a ready Hairline figure, after the
 *      owner's yes). Never on a customer channel, never for a personal account.
 *  - checks inside tool results (wrapKitTools): render_still (the designer) gets the still check of the HTML it
 *    rendered; rewrite_site_page and publish_business_page (the CEO) get the page check. Advice only: nothing is
 *    blocked, nothing extra is spent.
 *  - code paths that are not agents: the page writer (site.ts), the art critic's judge (blindCritic.ts) and the app
 *    builder (apps.ts) get their slice in their own request.
 * Knowledge and local checks only: no tool here spends money, sends anything, changes a permission or calls a model.
 * Truth, permission, privacy and consent rules are unchanged; set_page_signature writes one field of the page, the
 * same way the owner's own site editor does, and only a figure from the curated list.
 */
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import { db } from "../../db";
import { parseProfile } from "../../../shared/profile";
import { HAIRLINE_FIGURES, HAIRLINE_INFO } from "../../../shared/hairline";
import { kitMarket, type KitMarket } from "./mode";
import type { KitStage } from "./core";
import { selectKit } from "./retrieve";
import { renderCards } from "./render";
import { businessSignals, signalsFor } from "./signals";
import { checkCopy, checkPage, checkStill, renderFindings, type Finding } from "./check";
import { LOCALES } from "./locale";
import { roleToolAllowed } from "../../precedence";

/** Catalog roles with a slice, and the toolkit tasks each one's work really has. Everyone else gets nothing. */
export const ROLES: Readonly<Record<string, readonly KitStage[]>> = Object.freeze({
  designer: ["still", "copy", "critique"],
  ceo: ["site", "figure", "copy"],
  cmo: ["critique", "copy"],
  copywriter: ["copy"],
  social: ["copy"],
  ads: ["copy", "critique"],
  quality: ["copy", "critique"],
});
/** Roles that only get the toolkit when they talk to the owner directly (the page tools exist only there). */
const OWNER_ONLY = new Set(["ceo"]);

// ---------------------------------------------------------------------------------------------- record (ids only)
export type KitTrace = { ws: string; role: string; via: "prompt" | "tool" | "check" | "site" | "critic" | "app"; task: string; cards: string[]; findings: string[]; chars: number };
const TRACE: KitTrace[] = [];
export const kitTrace = () => TRACE.slice();
export const clearKitTrace = () => void TRACE.splice(0);
function trace(t: KitTrace) {
  TRACE.push(t);
  if (TRACE.length > 500) TRACE.splice(0, TRACE.length - 500);
}

/** The business's own facts as one text (what a proof claim or a number is checked against). */
export function businessFacts(ws: string): string {
  try {
    const w = db().prepare("SELECT business_description d, profile p, site_content s FROM workspaces WHERE id = ?").get(ws) as { d: string; p: string; s: string } | undefined;
    if (!w) return "";
    const p = parseProfile(w.p);
    let site = "";
    try {
      const c = JSON.parse(w.s || "{}") as { brief?: Record<string, string>; testimonials?: { quote: string; detail: string }[] };
      site = [...Object.values(c.brief ?? {}), ...(c.testimonials ?? []).flatMap((t) => [t.quote, t.detail])].join("\n");
    } catch {
      /* no page content */
    }
    return [w.d, JSON.stringify(p), site].join("\n");
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------------------------- the role note
const ROLE_NOTE: Record<string, string> = {
  designer:
    "Design toolkit (optional, principles adapted from Hallmark and Unslop): with design_toolkit you can pull the few principles that fit the stage you are in (still, copy, critique) and run the local copy check on a draft line. Every render_still result also carries the toolkit's still check of your HTML (advice, never a block). Use it when a piece is new work or a check flags something; skip it for a price-only change or when the business's locked visual language already decides.",
  ceo:
    "Design toolkit for the business page (optional): before you rewrite or publish the page with the owner, design_toolkit task site gives the page's anatomy from the business's real booking, address and photos, and task figure lists the ready line figures (Hairline) a page may carry as a signature, which set_page_signature puts on the page only after the owner's yes. rewrite_site_page and publish_business_page results carry the page check. Do not use it for anything that is not the page or its words.",
  cmo: "Design toolkit for reviewing pieces (optional): design_toolkit task critique gives the signs of AI-looking and template work to look for, judged against the piece's own intent; task copy and check_copy for the words. A sign the maker chose on purpose, with a reason, is not a defect.",
  copywriter: "Copy toolkit (optional, principles adapted from Unslop): design_toolkit task copy gives the copy principles for this market, and check_copy runs the local check on your draft (hype words, exclamation marks, gender forms, invented proof numbers) before you hand it in. It never replaces the business's facts or tone.",
  social: "Copy toolkit (optional): before you hand in post texts, design_toolkit check_copy runs the local check on a draft (hype words, exclamation marks, emoji used as icons, gender forms, invented proof numbers). Task copy gives the principles. It never replaces the business's facts or tone.",
  ads: "Toolkit for ad copy and pictures (optional): design_toolkit check_copy checks a draft ad text locally (hype, invented proof numbers, gender forms); task critique gives the signs of AI-looking ad pictures to avoid when you suggest a picture. Facts stay the business's.",
  quality: "Toolkit for checking drafts (optional): design_toolkit check_copy runs the local copy check on a draft before it goes out (hype words, exclamation marks, invented proof numbers that are not in the business's facts, gender forms); task critique gives what to look for in a picture. Report what it finds with your other corrections; it decides nothing on its own.",
};

type Who = { ws: string; role: string; customer: boolean; personal: boolean; ownerDirect: boolean; /** the agent of the turn: a role-bound permission is checked on it */ agentId?: string };
/**
 * null when off, on a customer channel, for a personal account, for a role without a slice, the CEO not with the
 * owner, or a role whose toolkit use is the work of a permission the agent does not hold now (the designer without
 * "design": precedence.ts roleToolAllowed). Off is decided first, before anything is read.
 */
function eligible(o: Who): KitMarket | null {
  if (o.customer || o.personal || !ROLES[o.role]) return null;
  if (OWNER_ONLY.has(o.role) && !o.ownerDirect) return null;
  const m = kitMarket(o.ws);
  if (!m || !roleToolAllowed(o.agentId, o.role, "design_toolkit")) return null;
  return m;
}

export function kitPrompt(ws: string, role: string, market: KitMarket): string {
  const text = `${ROLE_NOTE[role]}\n${LOCALES[market].freedom}\n${LOCALES[market].truth}`;
  trace({ ws, role, via: "prompt", task: "", cards: [], findings: [], chars: text.length });
  return text;
}

// ---------------------------------------------------------------------------------------------- the tools
const TASKS = ["still", "site", "copy", "critique", "admin", "figure", "check_copy"] as const;
const Input = z.object({ task: z.enum(TASKS), text: z.string().max(8000).optional() });

export function kitTool(ws: string, role: string, agentId?: string): ToolImpl | null {
  const stages = ROLES[role];
  if (!stages || !kitMarket(ws)) return null;
  const tasks = [...stages, "check_copy"];
  return {
    name: "design_toolkit",
    description:
      "Professional design toolkit (optional; principles adapted from Hallmark, MIT, and Unslop by Damir Sokolovsky, CC BY 4.0): a FEW focused principles for the task, chosen from this business's real records, never the whole library; or check_copy, a local check of a draft text (no model, no cost). Tasks: " +
      tasks.join(", ") +
      ". Knowledge and checks only: it changes nothing, sends nothing and grants no permission.",
    schema: Input,
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", enum: tasks, description: "still = a designed picture; site = the business page; copy = public words; critique = what to look for in a piece; figure = the ready line figures for the page; check_copy = check the draft in text" },
        text: { type: "string", description: "for check_copy: the draft text to check" },
      },
      required: ["task"],
    },
    run: async (raw: unknown) => {
      const p = Input.safeParse(raw);
      if (!p.success) return `Not understood: ${p.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}.`;
      const m = kitMarket(ws);
      if (!m) return "The design toolkit is not available now.";
      // Checked again when it runs: a design permission the owner took away in this conversation stops it at once.
      if (!roleToolAllowed(agentId, role, "design_toolkit")) return "Not available: the owner took the design permission away from you, and the design toolkit goes with it. Say so if the owner asks for design work.";
      const { task, text } = p.data;
      if (!tasks.includes(task)) return `Not part of your work: ${task}. Your tasks: ${tasks.join(", ")}.`;
      if (task === "check_copy") {
        if (!text?.trim()) return "Give the draft in text.";
        const f = checkCopy(text, m, businessFacts(ws));
        trace({ ws, role, via: "check", task, cards: [], findings: f.map((x) => x.rule), chars: text.length });
        return renderFindings(m, f) || "Toolkit check: nothing found. (The business's facts and tone still decide.)";
      }
      const b = await businessSignals(ws);
      const r = selectKit({ market: m, stage: task as KitStage, signals: signalsFor(task as KitStage, b, m) });
      let out = renderCards(m, r.cards);
      if (task === "figure") out += `\nReady figures (id: what it shows; whose real object it is):\n${HAIRLINE_FIGURES.map((f) => `- ${f}: ${HAIRLINE_INFO[f].shows}; ${HAIRLINE_INFO[f].fits}`).join("\n")}\nIf none is this business's real object, use none. Put one on the page with set_page_signature only after the owner said yes.`;
      trace({ ws, role, via: "tool", task, cards: r.cards.map((c) => c.id), findings: [], chars: out.length });
      return out || "Nothing in the toolkit fits this task for this business.";
    },
  } as ToolImpl;
}

const Sig = z.object({ figure: z.enum([...HAIRLINE_FIGURES, "none"]) });
/** The owner-facing CEO: put a ready Hairline figure on the page (or take it off), after the owner's yes. */
export function signatureTool(ws: string): ToolImpl {
  return {
    name: "set_page_signature",
    description: "Put one ready line figure (Hairline, MIT) on the business page as its signature, or take it off (none). Only after the owner said yes, and only a figure that shows the business's real object.",
    schema: Sig,
    inputSchema: { type: "object", properties: { figure: { type: "string", enum: [...HAIRLINE_FIGURES, "none"] } }, required: ["figure"] },
    run: async (raw: unknown) => {
      const p = Sig.safeParse(raw);
      if (!p.success) return "Not understood: figure must be one of the ready figures, or none.";
      if (!kitMarket(ws)) return "The design toolkit is not available now.";
      if ((await import("../../modules/atelier/store")).pageOnline(ws)) return "Nothing was changed: the page that is online was built for this business from an empty file and carries no ready figures.";
      const { getSiteContent, saveSiteContent } = await import("../../modules/site");
      const c = getSiteContent(ws);
      const next = { ...c } as typeof c & { figure?: string };
      if (p.data.figure === "none") delete next.figure;
      else next.figure = p.data.figure;
      saveSiteContent(ws, next);
      trace({ ws, role: "ceo", via: "tool", task: "set_page_signature", cards: [], findings: [], chars: 0 });
      return p.data.figure === "none" ? "The page has no figure now." : `The page now carries the ${p.data.figure} figure (with its licence notice), after the story section.`;
    },
  } as ToolImpl;
}

/** Everything for one agent turn: null when off or not eligible. */
export function kitForTurn(o: Who): { prompt: string; tools: ToolImpl[] } | null {
  const m = eligible(o);
  if (!m) return null;
  const tool = kitTool(o.ws, o.role, o.agentId);
  if (!tool) return null;
  const tools = [tool];
  if (o.role === "ceo") tools.push(signatureTool(o.ws));
  return { prompt: kitPrompt(o.ws, o.role, m), tools };
}

// ---------------------------------------------------------------------------------------------- checks in results
/**
 * The toolkit's checks appended to the results of the tools that make the work, in place: render_still (the HTML
 * the designer rendered), rewrite_site_page (the page just written) and publish_business_page (the page going live).
 * The original result comes first, unchanged; nothing is blocked. Off or not eligible: the list is not touched.
 */
export function wrapKitTools(o: Who, tools: ToolImpl[]): void {
  const m = eligible(o);
  if (!m) return;
  const ws = o.ws;
  for (const t of tools) {
    if (o.role === "designer" && t.name === "render_still") {
      const run = t.run;
      t.run = async (input: unknown) => {
        const out = await run(input as never);
        const mm = kitMarket(ws);
        const html = (input as { html?: string })?.html;
        if (!mm || typeof html !== "string" || /^(Not |Already made)/.test(out)) return out;
        const f = checkStill(html, mm, businessFacts(ws));
        trace({ ws, role: o.role, via: "check", task: "render_still", cards: [], findings: f.map((x) => x.rule), chars: html.length });
        const text = renderFindings(mm, f);
        return text ? `${out}\n\n${text}` : out;
      };
    }
    if (o.role === "ceo" && (t.name === "rewrite_site_page" || t.name === "publish_business_page")) {
      const run = t.run;
      t.run = async (input: unknown) => {
        const out = await run(input as never);
        const mm = kitMarket(ws);
        if (!mm || (t.name === "publish_business_page" && !(input as { live?: boolean })?.live)) return out;
        const f = await pageFindings(ws, mm);
        trace({ ws, role: o.role, via: "check", task: t.name, cards: [], findings: f.map((x) => x.rule), chars: 0 });
        const text = renderFindings(mm, f);
        return text ? `${out}\n\n${text}\nTell the owner plainly what is worth changing; the owner decides.` : out;
      };
    }
  }
}

async function pageFindings(ws: string, m: KitMarket): Promise<Finding[]> {
  const { getSiteContent } = await import("../../modules/site");
  return checkPage(getSiteContent(ws), m, businessFacts(ws));
}

// ---------------------------------------------------------------------------------------------- code paths
/** The page writer's slice (site + copy stages), from the business's real records. "" when off. */
export async function siteKitNote(ws: string): Promise<string> {
  const m = kitMarket(ws);
  if (!m) return "";
  const b = await businessSignals(ws);
  const site = selectKit({ market: m, stage: "site", signals: signalsFor("site", b, m) });
  const copy = selectKit({ market: m, stage: "copy", signals: signalsFor("copy", b, m), cap: 1 });
  const cards = [...site.cards, ...copy.cards];
  const text = renderCards(m, cards);
  trace({ ws, role: "site", via: "site", task: "site", cards: cards.map((c) => c.id), findings: [], chars: text.length });
  return text;
}

/** For the art critic's judge: what AI-looking and template work looks like, judged against intent. "" when off. */
export function kitCriticNote(ws: string): string {
  const m = kitMarket(ws);
  if (!m) return "";
  const r = selectKit({ market: m, stage: "critique", signals: ["critique"] });
  const text = renderCards(m, r.cards, { freedom: false });
  trace({ ws, role: "critic", via: "critic", task: "critique", cards: r.cards.map((c) => c.id), findings: [], chars: text.length });
  return text;
}

/** For the app builder: admin-screen principles (Astryx's, in our words; no component is shipped). "" when off. */
export function appKitNote(ws: string): string {
  const m = kitMarket(ws);
  if (!m) return "";
  const r = selectKit({ market: m, stage: "admin", signals: ["admin", `${m}_market`] });
  const text = renderCards(m, r.cards, { freedom: false });
  trace({ ws, role: "app", via: "app", task: "admin", cards: r.cards.map((c) => c.id), findings: [], chars: text.length });
  return text;
}

/** The page check for the page writer, recorded (ids only) after the page is written. */
export async function recordPageCheck(ws: string): Promise<void> {
  const m = kitMarket(ws);
  if (!m) return;
  const f = await pageFindings(ws, m);
  trace({ ws, role: "site", via: "check", task: "page", cards: [], findings: f.map((x) => x.rule), chars: 0 });
}
