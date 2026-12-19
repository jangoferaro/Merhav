/**
 * 7D.2: the designer's toolbox, honestly. One row per capability the brief names, with five flags:
 *   exists       code that does it is in the repository
 *   connected    the designer can reach it through a tool in its run
 *   tested       a test or a recorded run exercises it (named in `proof`)
 *   needsBudget  a run costs money outside the AI allowance (an image API)
 *   needsDev     what is missing before the designer can rely on it
 * A capability that does not exist is listed as not existing. Nothing here pretends: render_still refuses
 * a technique whose row says it does not exist or is not connected (see usable()).
 */

export type Capability = {
  key: string;
  label: string;
  how: string;
  exists: boolean;
  connected: boolean;
  tested: boolean;
  needsBudget: boolean;
  needsDev: string;
  proof: string;
  /** T9: what differs in another market (a market not named reads the entry as it is, which is the Hebrew one). */
  market?: Partial<Record<string, Partial<Pick<Capability, "label" | "how" | "needsDev">>>>;
};

export const TOOLBOX: Capability[] = [
  { key: "html_css_render", label: "Layout and rendering (HTML/CSS in Chromium)", how: "studio/render.ts renderPng, real fonts and RTL", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "studio render tests; 7D.1 production pieces" },
  { key: "typography_he_it", label: "Typography (Hebrew + Latin, embedded fonts)", how: "design/fonts.ts embeds 30+ open-licence families the page names (Hebrew: Heebo, Rubik, Fredoka, Karantina, Frank Ruhl Libre and more)", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "licensed commercial Hebrew display faces (only open-licence fonts today)", proof: "7D.2 demos: Karantina, Fredoka, Cormorant rendered and measured", market: { it: { label: "Typography (Latin with accented capitals, embedded fonts)", how: "design/fonts.ts embeds 30+ open-licence families the page names (Latin-first: Inter, DM Sans, Manrope, Cormorant Garamond, Fraunces, Playfair Display and more)", needsDev: "licensed commercial display faces (only open-licence fonts today)" } } },
  { key: "grid_layout", label: "Grids and layout systems", how: "CSS grid/flex in the page; safe zones per format in techCheck", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "techCheck tests" },
  { key: "color_system", label: "Colour (palette, contrast, on-colour)", how: "shared/brandkit paletteOf, contrast, onColor", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "brandkit tests" },
  { key: "svg_vector", label: "SVG and vector parts", how: "vectorBrand.ts, vectorFilm.ts, director/parts.ts", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "6A vector film tests" },
  { key: "canvas_webgl", label: "Canvas / WebGL 2.5D", how: "cinema/browser scenes (6C proofs)", exists: true, connected: false, tested: true, needsBudget: false, needsDev: "a still-frame entry for the designer (today only the film path uses it)", proof: "6C-3 engine proofs" },
  { key: "layers_masks", label: "Layers, masks, blend modes", how: "7D.4 visual/layers.ts: a checked layer document (image, text, shape, vector, gradient, texture, group) with masks, clip, 16 blend modes, per-layer effects; tool compose_layers", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "server/visual.test.ts (compose, plates, hand-off); 7D.4 sample sheets" },
  { key: "shadows_light", label: "Shadows, reflections and light", how: "7D.4 effects: contact and cast shadow, drop shadow, reflection, directional light, light bounce, glow; ops drop_shadow/reflection on cut-outs", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "server/visual.test.ts; 7D.4 test 8" },
  { key: "textures_grain", label: "Textures, grain, paper and print", how: "7D.4 deterministic SVG noise/paper/canvas, halftone, risograph, misregistration; ops grain (seeded)", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "server/visual.test.ts" },
  { key: "compositing", label: "Compositing photo + type + shapes", how: "layers in one page; 6C-6 composites of paid stills", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "6C-6 directions 1+2 stills" },
  { key: "ai_image_generation", label: "AI image generation (static raw material)", how: "7D.4 visual/provider.ts: 18 kinds and a shot spec, sizes per model, spend request approved by the owner first (studio/imagegen.ts for the older paths)", exists: true, connected: true, tested: true, needsBudget: true, needsDev: "prices unverified (pricing page blocked); the owner approval screen shows requests only through the agent today", proof: "6C-6 paid run ($1.93 cap)" },
  { key: "ai_image_editing", label: "AI image editing (new set for a product, remove, extend, relight)", how: "7D.4 visual/provider.ts edit(): OpenAI /images/edits with image[] and a mask built from the cut-out; the real product laid back on top and checked", exists: true, connected: true, tested: false, needsBudget: true, needsDev: "a first real paid run (tested only with a mocked API)", proof: "server/visual.test.ts (mocked request shape)" },
  { key: "background_removal", label: "Background removal (existing photo)", how: "7D.4 visual/cutout.ts: plain-background key (works now) and an ONNX model path (BiRefNet-lite)", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "the model path needs onnxruntime-node and the model file installed (owner approval: ~272 MB, licence check)", proof: "server/visual.test.ts (key cut-out, edge grading, fake runtime)" },
  { key: "sharp_raster", label: "Raster processing (sharp)", how: "7D.4 visual/ops.ts: 24 operations, every step a new asset, replayable", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "server/visual.test.ts (replay identical)" },
  { key: "client_assets", label: "The business's own photos and logo", how: "media table (uploads), brand kit logoMediaId", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "production buildBrief uses own images" },
  { key: "posts", label: "Feed post 1080x1080", how: "production format post", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "production tests" },
  { key: "carousels", label: "Carousels", how: "production format carousel", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "makeDraft tests" },
  { key: "stories", label: "Stories 1080x1920", how: "production format story", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "production tests" },
  { key: "style_frames", label: "Style frames / reel key frames", how: "design render of a 1080x1920 still from a direction", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "design tests (7D.2)" },
  { key: "animation_ready", label: "Animation-ready assets (layered SVG/HTML)", how: "vector parts and scenes the director animates in code (never AI video)", exists: true, connected: false, tested: true, needsBudget: false, needsDev: "a hand-off from a design still to the film director", proof: "6A director tests" },
  { key: "multi_format_export", label: "Export in several formats", how: "production exportProduction; render at each format size", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "production export tests" },
  { key: "tech_check", label: "Technical check of the render", how: "design/techCheck.ts on inspectPage", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "design techCheck tests" },
  { key: "blind_art_critic", label: "Independent art critic (sees the picture)", how: "design/blindCritic.ts (Claude vision, two steps)", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "a real-model calibration run (needs a key and an approved budget)", proof: "blindCritic tests with a fake model" },
  { key: "ai_video", label: "AI video generation", how: "", exists: false, connected: false, tested: false, needsBudget: true, needsDev: "forbidden by policy: not to be built", proof: "" },
];

export const capability = (key: string) => TOOLBOX.find((c) => c.key === key);
/** A capability the designer may use now: exists, is connected, and is not forbidden. */
export const usable = (key: string) => {
  const c = capability(key);
  return Boolean(c && c.exists && c.connected && key !== "ai_video");
};

export function toolboxText(locale = "he") {
  return TOOLBOX.map((c0) => ({ ...c0, ...(c0.market?.[locale] ?? {}) })).map((c) => `- ${c.label}: ${c.exists ? (c.connected ? "ready" : "exists, not connected") : "not available"}${c.needsBudget ? ", costs money per use (plan and cost first)" : ""}${c.needsDev ? `. Missing: ${c.needsDev}` : ""}`).join("\n");
}
