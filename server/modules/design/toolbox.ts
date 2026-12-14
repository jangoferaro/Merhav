/**
 * 7D.2: the designer's toolbox, honestly. One row per capability the brief names, with five flags:
 *   exists       code that does it is in the repository
 *   connected    the designer can reach it through a tool in its run
 *   tested       a test or a recorded run exercises it (named in `proof`)
 *   needsBudget  a run costs money outside the AI allowance (an image API)
 *   needsDev     what is missing before the designer can rely on it
 * A capability that does not exist is listed as not existing. Nothing here pretends: render_design refuses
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
};

export const TOOLBOX: Capability[] = [
  { key: "html_css_render", label: "Layout and rendering (HTML/CSS in Chromium)", how: "studio/render.ts renderPng, real fonts and RTL", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "studio render tests; 7D.1 production pieces" },
  { key: "typography_he_it", label: "Typography (Hebrew + Latin, embedded fonts)", how: "design/fonts.ts embeds 30+ open-licence families the page names (Hebrew: Heebo, Rubik, Fredoka, Karantina, Frank Ruhl Libre and more)", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "licensed commercial Hebrew display faces (only open-licence fonts today)", proof: "7D.2 demos: Karantina, Fredoka, Cormorant rendered and measured" },
  { key: "grid_layout", label: "Grids and layout systems", how: "CSS grid/flex in the page; safe zones per format in techCheck", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "techCheck tests" },
  { key: "color_system", label: "Colour (palette, contrast, on-colour)", how: "shared/brandkit paletteOf, contrast, onColor", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "brandkit tests" },
  { key: "svg_vector", label: "SVG and vector parts", how: "vectorBrand.ts, vectorFilm.ts, director/parts.ts", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "6A vector film tests" },
  { key: "canvas_webgl", label: "Canvas / WebGL 2.5D", how: "cinema/browser scenes (6C proofs)", exists: true, connected: false, tested: true, needsBudget: false, needsDev: "a still-frame entry for the designer (today only the film path uses it)", proof: "6C-3 engine proofs" },
  { key: "layers_masks", label: "Layers, masks, blend modes", how: "CSS mask-image, clip-path, mix-blend-mode in the page", exists: true, connected: true, tested: false, needsBudget: false, needsDev: "a test that measures a masked layer", proof: "used in motionKit/wordFilm" },
  { key: "shadows_light", label: "Shadows and light (drawn)", how: "CSS box/drop shadows, gradients as light", exists: true, connected: true, tested: false, needsBudget: false, needsDev: "", proof: "" },
  { key: "textures_grain", label: "Textures and grain", how: "SVG feTurbulence noise; paid texture swatches (imagegen style 'texture')", exists: true, connected: true, tested: false, needsBudget: false, needsDev: "", proof: "" },
  { key: "compositing", label: "Compositing photo + type + shapes", how: "layers in one page; 6C-6 composites of paid stills", exists: true, connected: true, tested: true, needsBudget: false, needsDev: "", proof: "6C-6 directions 1+2 stills" },
  { key: "ai_image_generation", label: "AI image generation (static raw material)", how: "studio/imagegen.ts generateImage (OpenAI gpt-image)", exists: true, connected: true, tested: true, needsBudget: true, needsDev: "a per-business plan-and-cost approval before each paid image", proof: "6C-6 paid run ($1.93 cap)" },
  { key: "ai_image_editing", label: "AI image editing (inpaint, change parts)", how: "", exists: false, connected: false, tested: false, needsBudget: true, needsDev: "an edits endpoint wrapper with a mask; not built", proof: "" },
  { key: "background_removal", label: "Background removal", how: "only by asking the image model for a transparent background on a new image", exists: false, connected: false, tested: false, needsBudget: true, needsDev: "removing the background of an existing photo is not built (no local model, no sharp)", proof: "" },
  { key: "sharp_raster", label: "Raster processing (sharp)", how: "", exists: false, connected: false, tested: false, needsBudget: false, needsDev: "sharp is not installed; resizing and cropping go through Chromium today. Installing it needs approval (native dependency)", proof: "" },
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

export function toolboxText() {
  return TOOLBOX.map((c) => `- ${c.label}: ${c.exists ? (c.connected ? "ready" : "exists, not connected") : "not available"}${c.needsBudget ? ", costs money per use (plan and cost first)" : ""}${c.needsDev ? `. Missing: ${c.needsDev}` : ""}`).join("\n");
}
