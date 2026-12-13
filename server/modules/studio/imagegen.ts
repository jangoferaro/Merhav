/**
 * Images made from nothing, from a written description, through OpenAI's image API.
 * Claude writes the description (from the business profile and the topic); the image model draws.
 * Configured with OPENAI_API_KEY; OPENAI_IMAGE_MODEL and OPENAI_IMAGE_QUALITY are optional.
 * Read at call time so a key added on the server works without a code change.
 */
import { UserError } from "../../errors";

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

/** Only some image models draw a real transparent background (gpt-image-2 refuses it). */
const transparencyModel = () => /^gpt-image-1/.test(process.env.OPENAI_IMAGE_MODEL || "gpt-image-2");

export async function generateImage(description: string, aspect: Aspect, style: "photo" | "ad" | "object" | "texture" = "photo", cutOut = style === "object" && transparencyModel(), quality?: "medium" | "high"): Promise<Buffer> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new UserError("err.imageGenNotConfigured");
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/images/generations`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2",
      prompt: `${description.trim()}\n\n${style === "ad" ? AD_STYLE : style === "object" ? OBJECT_STYLE : style === "texture" ? TEXTURE_STYLE : STYLE}`,
      size: SIZE[aspect],
      // Cut-out objects go over the brand's colours; a model that refuses it is asked again without.
      ...(cutOut ? { background: "transparent", output_format: "png" } : {}),
      quality: quality || process.env.OPENAI_IMAGE_QUALITY || "medium",
      n: 1,
    }),
    signal: AbortSignal.timeout(180_000),
  }).catch((e) => {
    throw new UserError("err.imageGenFailed", { reason: (e as Error).message }, 502);
  });
  const data = (await res.json().catch(() => ({}))) as { data?: { b64_json?: string }[]; error?: { message?: string; code?: string } };
  if (!res.ok || !data.data?.[0]?.b64_json) {
    // Callers often fall back to a layout without a photo: the reason must still be seen.
    console.warn(`image gen: HTTP ${res.status} ${data.error?.code ?? ""} ${(data.error?.message ?? "").slice(0, 200)}`);
    // A model that refuses a transparent background still draws the object, on a backdrop.
    if (cutOut && res.status === 400 && /background|transparen|output_format/i.test(data.error?.message ?? "")) return generateImage(description, aspect, style, false, quality);
    if (data.error?.code === "moderation_blocked" || data.error?.code === "content_policy_violation") throw new UserError("err.imageGenBlocked", undefined, 400);
    throw new UserError("err.imageGenFailed", { reason: data.error?.message ?? `HTTP ${res.status}` }, 502);
  }
  return Buffer.from(data.data[0].b64_json, "base64");
}
