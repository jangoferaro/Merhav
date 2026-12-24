/**
 * Images made from nothing, from a written description, through OpenAI's image API.
 * Claude writes the description (from the business profile and the topic); the image model draws.
 * Configured with OPENAI_API_KEY; OPENAI_IMAGE_MODEL, OPENAI_IMAGE_QUALITY and OPENAI_IMAGE_TRANSPARENT are optional.
 * Read at call time so a key added on the server works without a code change.
 */
import { UserError } from "../../errors";
import { resolveModel, tryResolveModel } from "../continuity/retirements";

export type Aspect = "square" | "portrait" | "landscape";
const SIZE: Record<Aspect, string> = { square: "1024x1024", portrait: "1024x1536", landscape: "1536x1024" };

export const imageGenReady = () => Boolean(process.env.OPENAI_API_KEY);

/** House style added to every description: real-looking, no text (text is set by our templates). */
const STYLE =
  "Professional, authentic photograph for a small local business's social media and website. Natural light, warm and inviting, realistic people and places, shallow depth of field, high detail. No text, no letters, no logos, no watermarks, no frames.";

/** For ads: one visual idea, shot like a campaign (the text is set by our templates, on the empty side). */
const AD_STYLE =
  "High-end advertising campaign photograph, the quality of the best brand ads in a magazine: one clear visual idea, bold and simple composition, a clean uncluttered background, controlled editorial light, sharp, premium, real materials. No text, no letters, no logos, no watermarks, no frames.";

/** For the films' objects: one thing, cut out, the way a product is shot for a campaign. */
const OBJECT_STYLE =
  "Studio product photograph of a single object on a plain, seamless, evenly lit backdrop of one flat colour (never a checkerboard or a pattern): crisp edges, soft natural shadow, real materials and texture, rich colour, premium campaign quality, centred with space around it. No text, no letters, no logos, no watermarks, no frames, no people.";

/** For type made of a material: the material alone, edge to edge, so letters cut from it read as that material. */
const TEXTURE_STYLE =
  "Macro photograph of a material filling the entire frame edge to edge, like a sample swatch: rich real texture and detail, vivid saturated colour, even soft light, high contrast in the texture, no single object, no edges, no background, no horizon. No text, no letters, no logos, no watermarks, no frames, no people.";

export const DEFAULT_IMAGE_MODEL = "gpt-image-2.6-flare"; // release 2026-12-21: gpt-image-2 shuts down 10.02.2027

/** The model the server is set to: OPENAI_IMAGE_MODEL when set, else our default. Read at call time. */
export const imageModel = () => process.env.OPENAI_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL;

/**
 * Models that refused a transparent background on this server. Learned from the API's own answer, so
 * a model that refuses is asked once per process, not once per picture. Cleared on restart, when a
 * model may have gained the option.
 */
const refusedTransparency = new Set<string>();

/** Models whose transparent background is generally available (OpenAI SDK, 2026-12): the 2.5 family. Preview on gpt-image-2 does not count. */
const TRANSPARENT_MODELS = /^gpt-image-2\.5-(flare|sunburst)/;

/**
 * Whether to ask this model for a transparent background. OPENAI_IMAGE_TRANSPARENT=1|0 decides when
 * set; otherwise only models documented to support it are asked, and never one that already refused.
 * Not asking is safe: the picture is drawn on a flat backdrop of the scene's colour, which our films
 * are built for.
 */
export function asksTransparency(model = imageModel()) {
  if (refusedTransparency.has(model)) return false;
  const forced = process.env.OPENAI_IMAGE_TRANSPARENT;
  if (forced === "1" || forced === "0") return forced === "1";
  return TRANSPARENT_MODELS.test(model);
}

/** The API says the model is gone (shut down, renamed or never existed), as opposed to any other failure. */
export const modelGone = (status: number, err?: { code?: string; message?: string }) =>
  status === 404 || err?.code === "model_not_found" || /model.*(does not exist|not found|deprecated|shut ?down|no longer)/i.test(err?.message ?? "");

/** For tests only. */
export const _resetImageModelMemory = () => refusedTransparency.clear();

export async function generateImage(description: string, aspect: Aspect, style: "photo" | "ad" | "object" | "texture" = "photo", cutOut?: boolean, quality?: "medium" | "high", asked = imageModel()): Promise<Buffer> {
  // 7D.13 F: a shut-down model is never called: its configured successor (OPENAI_IMAGE_SUCCESSOR_MODEL), else a clear error.
  const model = resolveModel(asked).model;
  cutOut ??= style === "object" && asksTransparency(model);
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new UserError("err.imageGenNotConfigured");
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/images/generations`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      prompt: `${description.trim()}\n\n${style === "ad" ? AD_STYLE : style === "object" ? OBJECT_STYLE : style === "texture" ? TEXTURE_STYLE : STYLE}`,
      size: SIZE[aspect],
      // Cut-out objects go over the brand's colours; a model that refuses it is asked again without.
      ...(cutOut ? { background: "transparent", output_format: "png" } : {}),
      quality: quality || process.env.OPENAI_IMAGE_QUALITY || "medium",
      n: 1,
    }),
    signal: AbortSignal.timeout(180_000),
  }).catch(async (e) => {
    // 7D.16 M1: sent with an unknown outcome (not a connection that never opened): it may have been billed.
    if ((await import("../economy/sendState")).classifyFetchError(e) === "unknown") (await import("../economy/serviceMeter")).recordService({ route: "image-generate", model, units: 1, outcome: "unknown" });
    throw new UserError("err.imageGenFailed", { reason: (e as Error).message }, 502);
  });
  const data = (await res.json().catch(() => ({}))) as { data?: { b64_json?: string }[]; error?: { message?: string; code?: string } };
  if (!res.ok || !data.data?.[0]?.b64_json) {
    // 7D.16 M1: a 200 without a picture may have been billed; an HTTP error was not.
    if (res.ok) (await import("../economy/serviceMeter")).recordService({ route: "image-generate", model, units: 1, outcome: "unknown" });
    // Callers often fall back to a layout without a photo: the reason must still be seen.
    console.warn(`image gen: HTTP ${res.status} ${data.error?.code ?? ""} ${(data.error?.message ?? "").slice(0, 200)}`);
    // A model that refuses a transparent background still draws the object, on a backdrop.
    if (cutOut && res.status === 400 && /background|transparen|output_format/i.test(data.error?.message ?? "")) {
      refusedTransparency.add(model);
      return generateImage(description, aspect, style, false, quality, model);
    }
    // A model OpenAI has shut down: the server's setting is out of date. Our default draws it instead.
    // From the default's own shutdown date the default is its configured successor (or a clear error).
    const fallback = modelGone(res.status, data.error) ? tryResolveModel(DEFAULT_IMAGE_MODEL)?.model : undefined;
    if (fallback && model !== fallback) {
      console.error(`image gen: model "${model}" is no longer served; using ${fallback}. Update OPENAI_IMAGE_MODEL.`);
      return generateImage(description, aspect, style, cutOut, quality, fallback);
    }
    if (data.error?.code === "moderation_blocked" || data.error?.code === "content_policy_violation") throw new UserError("err.imageGenBlocked", undefined, 400);
    throw new UserError("err.imageGenFailed", { reason: data.error?.message ?? `HTTP ${res.status}` }, 502);
  }
  // 7D.13 E: metered as an estimate per picture, for the business in the metering scope (economy/serviceMeter.ts).
  (await import("../economy/serviceMeter")).recordService({ route: "image-generate", model, units: 1 });
  return Buffer.from(data.data[0].b64_json, "base64");
}
