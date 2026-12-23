/**
 * The page's photographer: a brief goes to the picture model, a picture comes back. Every picture is paid for, so it
 * passes the same gates as any other (an approved request, the budget of this page and of the business). The approval is
 * the owner's own press on "build my site" with their answer about pictures made with AI; it covers this page's
 * pictures, up to MOST of them, and nothing else.
 */
import { BudgetDenied } from "../economy/budget";
import { decideSpend, requestSpend } from "../visual/spend";
import { briefEstimate, imageModel, pictureFor, ProviderError, type Brief } from "../visual/provider";
import { SHAPES, type Drawing, type Drawn } from "./tools";
import { isBudgetStop } from "../../llm";

/** Pictures one version of a page may have made, thrown away ones included. */
export const MOST = () => Number(process.env.SITE_PAGE_PICTURES) || 14;
export const canDraw = () => !!process.env.OPENAI_API_KEY;

/**
 * OpenAI's finer model, the one it recommends for detail and for exact edits: it costs the same as the quick one, and
 * nobody waits at the screen for these pictures. An account that does not have it gets the one everything else uses.
 */
const models = () => [...new Set([process.env.SITE_PAGE_IMAGE_MODEL?.trim() || "gpt-image-2.6-sunburst", imageModel()])];

type Maker = (ws: string, page: string, d: Drawing) => Promise<Drawn>;
const paid: Maker = async (ws, page, d) => {
  const sharp = (await import("sharp")).default, [w, h] = SHAPES[d.shape];
  const r: Brief = {
    prompt: d.prompt, size: `${w}x${h}`, quality: "high",
    images: await Promise.all(d.from.map(async (b) => ({ mime: "image/jpeg", data: await sharp(b).flatten({ background: "#8a8f98" }).resize(1536, 1536, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer() }))),
  };
  for (const model of models()) {
    const ask = requestSpend(ws, r.images.length ? "edit" : "generate", briefEstimate(r, model).usd, `web page: ${d.prompt.slice(0, 200)}`);
    // Inside the owner's standing allowance the request comes back approved already.
    if (ask.status === "awaiting_approval") decideSpend(ws, ask.id, true, `owner: asked for this page to be built with pictures (${page})`);
    try {
      return { ok: true, png: (await pictureFor(ws, r, ask.id, model)).png };
    } catch (e) {
      if (e instanceof BudgetDenied || isBudgetStop(e)) return { ok: false, why: "there is no money left for pictures on this page. Go on with the ones you have." };
      if (e instanceof ProviderError && e.kind === "no_access") continue;
      if (e instanceof ProviderError && e.kind === "refused") return { ok: false, why: "the picture model refuses this brief by its own rules. Describe something else." };
      if (e instanceof ProviderError && e.kind === "no_key") break;
      console.error("[atelier] picture:", ws, (e as Error).message);
      return { ok: false, why: "the picture model did not answer. Try once more; if it fails again, go on without it." };
    }
  }
  return { ok: false, why: "there is no picture model at the moment. Go on without new pictures." };
};
let maker: Maker = paid;
/** Tests draw their own. */
export const setMaker = (m: Maker | null) => void (maker = m ?? paid);
export const drawFor: Maker = (ws, page, d) => maker(ws, page, d);
