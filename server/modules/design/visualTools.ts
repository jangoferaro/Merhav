/**
 * 7D.4: the visual engine as tools for the designer (Tamar) and the creative lead (Alon).
 *
 * Each tool says, in its description: when to use it, what goes in and out, what it costs, its limits,
 * how it fails and what to do then. Nothing here spends money without an approved request; nothing pretends:
 * a missing model answers "awaiting install", a missing picture "waiting for raw material".
 *
 *   visual_catalog     what the engine can do now (and what it cannot), with costs
 *   use_photo          bring one of the business's own photos into the engine (free)
 *   process_image      a reproducible recipe of photo operations (free, local)
 *   inspect_photo      is the owner's photo good enough: size, sharpness, light, colour, noise (free)
 *   cut_out            separate the object from its background (free; colour key, local SAM with box/points, or shape;
 *                      a simple shape the designer names: ellipse, rect, rounded)
 *   compose_layers     build the design as layers (type, photos, shapes, masks, blend modes, effects),
 *                      check it (technical + product preservation) and save it as a DRAFT piece
 *   plan_ai_image      a shot brief for an AI picture, with its cost: asks the owner for the money
 *   make_ai_image      make it, once the request is approved (paid)
 *   edit_ai_image      AI edit of a picture (new set for a product, remove, extend, relight) (paid)
 *   animation_handoff  layers, depth, anchors, masks and plates for the film engines (free)
 */
import { z } from "zod";
import type { ToolImpl } from "../../llm";
import type { DesignFormat } from "./techCheck";
import { seeAsset, seeMedia } from "../visual/see";
import { workspaceLocale } from "../../locale";
import { tamarApply } from "../../profession/design/mode";

export const VISUAL_TOOL_CATALOG = [
  { tool: "use_photo", when: "the owner sent or has a photo that fits", input: "media id", output: "asset id", cost: "free", limits: "this business's photos only", failure: "not found", recovery: "ask the owner for the photo", permission: "design" },
  { tool: "process_image", when: "a photo needs crop/format, light, colour, grain, vignette, shadow or reflection", input: "asset id + up to 24 steps", output: "one asset per step (nothing overwritten)", cost: "free (~0.1-1.5 s)", limits: "24 steps; shadow/reflection need a cut-out", failure: "a step's reason", recovery: "change that step", permission: "design" },
  { tool: "inspect_photo", when: "before building on an owner's photo", input: "asset id", output: "usable yes / with fixes / no, and per check: what is wrong and whether to fix locally, ask for another photo or plan an AI edit", cost: "free (~0.1 s)", limits: "measures technique only (size, sharpness, light, colour cast, noise); styling, clutter and angle are judged by looking", failure: "asset not found", recovery: "use_photo first", permission: "design" },
  { tool: "cut_out", when: "an object must be separated (product on a new set, object over type)", input: "asset id; box in % around the object (any outline, busy backgrounds: local segmentation model); keep/remove points to correct; grow/shrink; or shape (ellipse|rect|rounded) + box when the outline is exactly that shape", output: "cut-out asset + edge grade + model confidence and reasons", cost: "free (local CPU, ~2-3 s the first time per photo, ~0.1 s per correction)", limits: "hair, glass, smoke and objects the colour of the background stay rough; the model may be switched off on a server (falls back to colour key)", failure: "failed / rough with reasons / awaiting install", recovery: "add keep/remove points or a tighter box; use the object as photographed; plan an AI edit; ask for a plain-background photo", permission: "design" },
  { tool: "compose_layers", when: "every design: free compositions, type as image, objects over type, collage, full-bleed", input: "layer document", output: "rendered draft piece + technical and product checks", cost: "free (~1-3 s)", limits: "6 renders a task, 2 per piece; fonts from the installed list", failure: "schema error / missing picture / unknown font / blocking finding", recovery: "fix the field named and render again", permission: "design" },
  { tool: "revise_layers", when: "a fix after the checks or the critique", input: "subject + only the changed layers (set/add/remove/move)", output: "the next round, same checks", cost: "free to render; costs far fewer words than sending the document again", limits: "pieces composed in this task; counts toward the render limits", failure: "unknown layer id", recovery: "use the ids listed in the answer", permission: "design" },
  { tool: "plan_ai_image", when: "the right idea needs a picture we do not have", input: "shot spec (18 kinds)", output: "brief + cost estimate + spend request", cost: "free to plan", limits: "owner approval (or the owner's monthly allowance)", failure: "estimate out of range", recovery: "lower quality or size", permission: "design" },
  { tool: "make_ai_image", when: "after the owner approved", input: "request id + same spec", output: "original + sized asset, with prompt, model and cost", cost: "paid (estimate shown at plan time)", limits: "one picture per approved request", failure: "no key / no access to the model / refused / failed", recovery: "tell the owner; never replace it silently with something worse", permission: "design + approved money" },
  { tool: "derive_formats", when: "the same picture is needed in several formats (post, story, carousel, reel)", input: "asset id + formats", output: "one asset per format + how much each keeps", cost: "free", limits: "crops only; a much taller format may cut too much", failure: "asset not found", recovery: "use_photo first", permission: "design" },
  { tool: "plan_ai_edit", when: "before an AI edit", input: "edit spec", output: "estimate (input pictures included) + spend request", cost: "free to plan", limits: "owner approval (or the owner's monthly allowance)", failure: "source not found / bad spec", recovery: "use_photo or cut_out first", permission: "design" },
  { tool: "edit_ai_image", when: "a new set for a real product, remove something, extend a frame, relight", input: "request id + edit spec", output: "AI version + the product laid back on top + preservation report", cost: "paid", limits: "the product is never redrawn", failure: "as make_ai_image; preservation 'changed'", recovery: "keep the draft, show the owner, try another edit", permission: "design + approved money" },
  { tool: "animation_handoff", when: "the design will move (reel, story, film)", input: "the layer document of a rendered piece", output: "plates per layer + depth, anchors, masks, motion options, provenance", cost: "free", limits: "per-layer plates are drawn in place on transparency", failure: "schema error", recovery: "fix the document", permission: "design" },
] as const;

const FORMATS: Record<DesignFormat, { w: number; h: number }> = { post: { w: 1080, h: 1080 }, portrait: { w: 1080, h: 1350 }, story: { w: 1080, h: 1920 }, reel_frame: { w: 1080, h: 1920 } };

export const LAYER_HELP = `A layer document: {width,height,background,layers:[...],intent,caption,defaults}. Write short: box:[x,y,w,h] instead of x,y,w,h; defaults:{text:{lang,family,fill,...},shape:{...}} applies to every layer of that kind that does not set the field. Layers draw in order (later on top). Every layer: id, x,y,w,h (px, may go outside the canvas), rotate, anchor{x,y 0..1}, scale, flip, opacity, blend (normal multiply screen overlay soft-light hard-light color-burn color-dodge difference exclusion luminosity color saturation hue darken lighten), mask{shape rect|ellipse|path, inset[4%], radius, d, assetId (alpha/luminance), fade{angle,from,to}, invert}, effects[], protected, motion{role, depth 0..1, options[]}.
Coordinates: x,y,w,h are pixels on the canvas, [0,0] top-left. Inside a group, a child's x,y are measured from the group's own top-left corner (a group at [560,28] with a child at [0,0] draws the child at 560,28); the group's rotate/scale turn all its children around the group's anchor. A mask's inset and fade are % of its own layer; a mask assetId is stretched over the layer's box. Prices, times and Latin words inside Hebrew are kept whole and in order by the engine (write them as you want them read: \"420 ₪\", \"MP4\", \"10:00-13:00\").\nKinds: image{assetId, fit cover|contain|fill|none, focal{x,y %}} · text{text ("\\n" = your line break) or runs[{text,family,weight,size,italic,color,tracking,axes,case,baseline}], lang he|it|en, role headline|message|price|terms|brand|cta|contact|decorative, family, size, weight, italic, axes{wght,wdth,opsz,SOFT,WONK}, tracking (em), leading, align start|center|end|justify, valign, case, wrap balance|pretty|manual|normal, fit none|width|box (fills the box with the real font), hanging, fill (colour | gradient | {assetId} = photo inside the letters), stroke{color,width}, path{d,startOffset} (text on a path), glyphs[{i,dx,dy,rotate,scale,color}] (lettering)} · shape{shape rect|ellipse|path|line, d, fill (colour|gradient), stroke, radius} · vector{viewBox [minX,minY,w,h], paths[{d,fill,stroke,strokeWidth}]} (a colour may be "none") · gradient{gradient{type linear|radial|conic, angle, at, stops[{color,at}]}} · texture{texture noise|paper|halftone|grid|lines|risograph|canvas, color, amount, scale, seed} · group{children[], clip}.
Effects: contact_shadow, cast_shadow (needs a cut-out), drop_shadow, reflection, directional_light, light_bounce, dof, glow, grain, paper, print{halftone|misregister}, glass, metallic{gold|silver|copper|chrome|bronze}, adjust.
Intent (declare what is on purpose, so the check reads it as a choice, not a fault): noHeadline, noCta (the action goes in the caption), oneWord, typeOnly, fullBleed, breaksFrame[layer ids], textBehind[text layer ids hidden by an object], lowContrast[decorative text ids], lockups[[text ids set tight on purpose as one unit]], dense. Separate text blocks (brand, price, call to action, headline) are measured for the room between them. Prices, dates and numbers are always checked in full.
Readability (blocks "ready"): meaningful text must read at 28px or more on a 1080px-wide canvas after scale, group and fit (32px+ for running text), with enough contrast and no hairline weight at small sizes. Only text marked decorative (role decorative, lowContrast, artwork) is exempt, never price, terms, brand or call to action.
Variable fonts: Fraunces Var (wght, opsz 9-144, SOFT, WONK), Inter Var (wght, opsz), Heebo Var, Rubik Var (Hebrew, wght), Noto Serif Hebrew Var (wght, wdth 62.5-100), plus the static families of render_still.
A protected layer (the real product) may be placed, scaled and shadowed; never recoloured, filtered, blended or cut.`;

/**
 * T9: the layer help as one market reads it. Hebrew: LAYER_HELP, unchanged. A Latin-script market (Italian): the
 * sentence on Hebrew bidi (with its shekel example) and the "(Hebrew, wght)" note are replaced by their Latin
 * equivalents (T7 I-4: Giada's compose_layers carried "420 ₪").
 */
const LATIN_HELP: [string, string][] = [
  ['Prices, times and Latin words inside Hebrew are kept whole and in order by the engine (write them as you want them read: \"420 ₪\", \"MP4\", \"10:00-13:00\").', 'Write prices and times exactly as they are to be read, in the business\'s own convention (\"420 €\", \"10:00-13:00\"); the check reads a reversed range as a fault.'],
  ["Rubik Var (Hebrew, wght)", "Rubik Var (wght)"],
];
export function layerHelp(locale: string): string {
  if (locale === "he") return LAYER_HELP;
  return LATIN_HELP.reduce((s, [a, b]) => s.split(a).join(b), LAYER_HELP);
}

export function visualTools(ws: string, maker: string, quota: { take(subject: string): string | null; done?(subject: string, tech: import("./techCheck").TechFinding[]): void; refund?(subject: string): void }): ToolImpl[] {
  const he = workspaceLocale(ws) !== "it"; // T9: the market of the texts below
  type ComposeIn = { format: DesignFormat; subject: string; request: string; rationale: string; doc: Record<string, unknown>; directions_id?: string; probe?: import("../visual/layers").Probe; mediaId?: string };
  /** The last document of each piece in this task, so a fix can be a patch (7D.4 token saving). */
  const lastDoc = new Map<string, ComposeIn>();
  const renderDoc = async (i: ComposeIn, fix?: { before: ComposeIn; changes: import("../visual/layers").LayerChangeT[]; fixType?: string }): Promise<string> => {
    const L = await import("../visual/layers");
    const { repairAndParse, explainIssues } = await import("../visual/docRepair");
    const size = FORMATS[i.format];
    // 7D.5: slips with one right answer are repaired in code; anything else comes back field by field.
    // 7D.6: at every depth and for every layer kind, led by the checker's own findings (repairAndParse).
    const rep = repairAndParse({ ...i.doc, width: size.w, height: size.h }, L.LayerDoc);
    const repaired = rep.notes.length ? `\nFixed in code before checking (one right reading each): ${rep.notes.slice(0, 12).join("; ")}${rep.notes.length > 12 ? `; and ${rep.notes.length - 12} more` : ""}.` : "";
    const { saveLayerDraft } = await import("./adJob");
    if (!rep.ok) {
      saveLayerDraft(ws, i as unknown as Record<string, unknown>);
      return `Not rendered (no round used): the document is not valid.\n${explainIssues(rep.issues, rep.doc)}${repaired}\nFix those fields and send it again.`;
    }
    const parsed = { data: rep.data };
    const { deliveryRefusal, productionRefusal, followUpJob } = await import("./adJob");
    followUpJob(ws, i.format, String((i as { request?: string }).request ?? (i as { rationale?: string }).rationale ?? "a follow-up of a delivered piece"));
    const early = productionRefusal(ws);
    if (early) return early;
    const wrong = deliveryRefusal(ws, i.format);
    if (wrong) return wrong;
    const deny = quota.take(i.subject);
    if (deny) return deny;
    try {
      // 7D.5: technical faults with one right answer are fixed in code before measuring (up to 3 local
      // passes, no model call, not a design round). DESIGN_AUTOFIX=0 turns it off.
      let doc = parsed.data;
      let fixedIns: import("../studio/render").Inspection | null = null;
      const fixed: string[] = [...rep.notes.map((n) => `schema: ${n}`)];
      let stopped = "";
      if (process.env.DESIGN_AUTOFIX !== "0") {
        const { fixDoc } = await import("./autofix");
        const fx = await fixDoc(ws, doc, i.format);
        doc = fx.doc;
        fixedIns = fx.ins;
        fixed.push(...fx.applied);
        stopped = fx.rounds.length ? ` (${fx.rounds.length} local pass${fx.rounds.length > 1 ? "es" : ""}; ${fx.stopped})` : "";
      }
      const composed = await L.compose(ws, doc, i.subject);
      saveLayerDraft(ws, null);
      // The fixed document is the one a later revise_layers patches.
      const kept: ComposeIn = { ...i, doc: doc as unknown as Record<string, unknown>, probe: composed.probe };
      lastDoc.set(i.subject.trim().toLocaleLowerCase(), kept);
      const { inspectPage } = await import("../studio/render");
      const ins = fixedIns ?? (await inspectPage(L.compile(ws, doc).html, size.w, size.h, { prepare: L.FIT_AND_PROBE }));
      const extra = composed.problems.map((p) => ({ check: p.includes("protected") ? ("resolution" as const) : ("rtl" as const), detail: p, severity: "block" as const }));
      const { renderStill } = await import("./tools");
      const r = await renderStill(ws, maker, { format: i.format, html: "", subject: i.subject, request: i.request, rationale: i.rationale, directionsId: i.directions_id }, { ins, tech: extra, intent: L.checkIntent(doc), autofixed: fixed });
      if (r.reused) return `Already made (not made again): piece ${r.row.id}.`;
      kept.mediaId = r.mediaId;
      // T15: the piece's layer document is kept with the piece, so a later task can open it (open_piece).
      (await import("./pieceDoc")).rememberPieceDoc(ws, r.row.id, { subject: kept.subject, format: kept.format, request: kept.request, doc: kept.doc, mediaId: r.mediaId });
      // 7D.10 part 3: a fix is measured against what it asked, on the render, before anyone judges it.
      let measured = "";
      if (fix) {
        const { verifyChanges, recordFix } = await import("../visual/verifyFix");
        const report = verifyChanges({ before: L.LayerDoc.parse(fix.before.doc), beforeProbe: fix.before.probe, changes: fix.changes, after: doc, afterProbe: composed.probe, notes: composed.notes, autofixed: fixed, brandName: (await import("./autofix")).brandNameOf(ws) });
        if (fix.before.mediaId) recordFix(ws, { subject: i.subject, beforeMediaId: fix.before.mediaId, afterMediaId: r.mediaId, rationale: i.rationale, fixType: fix.fixType, report });
        measured = `\n${report.text}`;
      }
      const drawNotes = composed.notes.length ? `\nNot drawn (the engine cannot, said plainly): ${composed.notes.join("; ")}.` : "";
      quota.done?.(i.subject, r.tech);
      const findings = r.tech.length ? r.tech.map((f) => `- [${f.severity}] ${f.check}: ${f.detail}`).join("\n") : "none";
      const { preservationText, rememberPreservation } = await import("../visual/preserve");
      rememberPreservation(ws, r.mediaId, composed.preserved);
      const pres = composed.preserved.length ? `\nProduct check:\n${preservationText(composed.preserved)}` : "";
      const fit = composed.probe.layers.filter((l) => l.text).map((l) => `${l.id} ${Math.round(l.text!.size)}px ${l.text!.lines} line(s)${l.text!.overflow ? " OVERFLOWS its box" : ""}${l.text!.loaded ? "" : " FONT NOT LOADED"}`).join("; ");
      const fixedNote = fixed.length ? `\nFixed in code before measuring${stopped} (not a design round; your next patch applies to this fixed document): ${fixed.join("; ")}.` : "";
      const state = r.row.status === "in_review" ? "Draft waiting for the owner's approval; nothing was sent." : "Blocking problems the code could not fix: fix them and render again with the same subject (a technical fix round, not a design round).";
      return `Rendered ${i.format} in ${composed.ms} ms (piece ${r.row.id}, picture ${r.mediaId}, layered asset ${composed.asset.id}). Type as set: ${fit || "none"}.${fixedNote}${pres}${measured}${drawNotes}\nTechnical findings:\n${findings}\n${state} Then run critique_design on picture ${r.mediaId}; for a fix send only the changes with revise_layers.\nThis is your render: look at it yourself before asking the critic.${seeAsset(composed.asset.id)}`;
    } catch (e) {
      quota.refund?.(i.subject);
      return `Not rendered (no round used): the engine failed: ${(e as Error).message}. Nothing was made; fix what it names (or try again) with the same subject.`;
    }
  };
  /**
   * Studio close-out: the open adaptation's source piece (adapt.ts), by its subject: loaded as this task's document so
   * read_layers and revise_layers work on it. Its picture is not named as the "before" of a fix: the new round is
   * critiqued as a picture of its own, not compared with the delivered piece. Null when the subject is not that piece.
   */
  const sourceDoc = async (subject: string): Promise<ComposeIn | null> => {
    const d = (await import("./adapt")).adaptSourceDoc(ws, subject);
    if (!d || !(FORMATS as Record<string, unknown>)[d.format]) return null;
    const kept: ComposeIn = { format: d.format as DesignFormat, subject: d.subject, request: d.request, rationale: "the delivered piece this adaptation starts from", doc: d.doc };
    lastDoc.set(d.subject.trim().toLocaleLowerCase(), kept);
    return kept;
  };
  /**
   * T15, behind TAMAR_GUIDANCE=apply (off: the tool does not exist, the tool list is as it was). A fix of a piece
   * from an earlier task (the owner's decision handed on by the CEO or marketing) opens that piece: its picture
   * (a see mark, resolved and counted by the agent loop's image reservation like every picture), its kept layer
   * document (loaded so read_layers and revise_layers work on it), its last critique and the owner's reason.
   */
  const openPieceTool = {
    name: "open_piece",
    description:
      "Open a piece made in an earlier task (e.g. when the owner's fix of a piece is handed to you): shows its picture, loads its layer document so read_layers and revise_layers work on it with its subject, and gives its last critique and the owner's latest decision with their reason. Without piece_id it opens the version the owner chose in their latest fix decision. This business's pieces only. Free.",
    schema: z.object({ piece_id: z.string().min(3).max(80).optional() }),
    inputSchema: { type: "object", properties: { piece_id: { type: "string", description: "The piece id; leave out to open the version the owner's latest fix decision names" } } },
    run: async (i: { piece_id?: string }) => {
      const { openPiece, pendingFixPiece } = await import("./pieceDoc");
      const fix = pendingFixPiece(ws);
      const id = i.piece_id?.trim() || fix?.productionId || "";
      if (!id) return "No piece named, and no fix decision of the owner is waiting: give the piece id (list_pieces shows them).";
      const p = await openPiece(ws, id);
      if (!p) return `Not found: no piece ${id} in this business. Check the id with list_pieces.`;
      (await import("./adJob")).markOpenedPiece(ws, p.id);
      const out: string[] = [`Piece ${p.id} (${p.format}, status ${p.status}${p.mediaId ? `, picture ${p.mediaId}` : ""})${!i.piece_id && fix ? ": the version the owner chose for the fix" : ""}.`];
      if (fix && fix.productionId !== p.id) out.push(`Note: the owner's latest fix decision is on piece ${fix.productionId}, not this one ("${fix.reason}"): open_piece without an id opens that version.`);
      if (p.decision) out.push(`The owner's latest decision on it: ${p.decision.decision} (${p.decision.kind}), in their words: "${p.decision.reason}".`);
      if (p.doc && (FORMATS as Record<string, unknown>)[p.doc.format]) {
        const layers = ((p.doc.doc.layers as Record<string, unknown>[]) ?? []);
        lastDoc.set(p.doc.subject.trim().toLocaleLowerCase(), { format: p.doc.format as DesignFormat, subject: p.doc.subject, request: p.doc.request, rationale: "opened from an earlier task", doc: p.doc.doc, mediaId: p.doc.mediaId });
        out.push(
          `Its layer document is loaded as subject "${p.doc.subject}" (${layers.length} layers): fix it with revise_layers and that subject, sending only what changes (a new round; the piece before stays as it is). Layers (bottom first):`,
          ...layers.map((l) => `- ${l.id} ${l.kind} [${[l.x, l.y, l.w, l.h].map((n) => Math.round(Number(n ?? 0))).join(",")}]${l.protected ? " protected" : ""}${typeof l.text === "string" ? ` "${String(l.text).slice(0, 60)}"` : ""}`),
        );
      } else out.push("No layer document was kept for this piece (made before documents were kept, or not with compose_layers): compose it again with compose_layers from what you see in its picture.");
      // T11's order (P10): the picture and her own look before the critique.
      out.push(`Its picture is shown with this answer: look at it yourself before you read its critique below.${p.mediaId ? seeMedia(p.mediaId) : ""}`);
      if (p.critique) {
        const { fullCritique } = await import("../../profession/design/advise");
        const parse = <T>(x: string | null): T | null => (x ? (JSON.parse(x) as T) : null);
        out.push(`Its last critique ("${p.critique.subject}" round ${p.critique.round}):\n${fullCritique({ tech: parse<import("./techCheck").TechFinding[]>(p.critique.tech) ?? [], blind: parse(p.critique.blind), judgement: parse(p.critique.judgement) })}`);
      } else out.push("No critique is kept for this piece.");
      return out.join("\n");
    },
  };
  return [
    {
      name: "visual_catalog",
      description: "What the visual engine can do right now, with cost, limits and how each tool fails. Read it before planning a piece that needs photos, cut-outs, AI pictures or layered composition.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const { imageModel } = await import("../visual/provider");
        const { allowance, spentThisMonth } = await import("../visual/spend");
        const { studioStatus } = await import("./studioStatus");
        const key = process.env.OPENAI_API_KEY ? `connected (model ${imageModel()})` : "not connected (no key on this server)";
        return [
          ...VISUAL_TOOL_CATALOG.map((t) => `- ${t.tool}: when ${t.when}. In: ${t.input}. Out: ${t.output}. Cost: ${t.cost}. Limits: ${t.limits}. Fails: ${t.failure} → ${t.recovery}.`),
          `State: AI pictures ${key}; money this month $${spentThisMonth(ws).toFixed(2)} of an owner allowance of $${allowance(ws).toFixed(2)} (0 = ask every time).`,
          // 7D.5: each tool checked on its own (the catalog used to report a model cut_out does not use).
          await studioStatus(ws),
          "Choose what serves the idea: an existing photo, a new AI picture, illustration, type alone, collage, or a mix. Do not choose type-only or SVG because it is free: if the right option costs money, plan it and ask; until it is approved, say what is waiting.",
        ].join("\n");
      },
    },
    {
      name: "use_photo",
      description: "Bring one of this business's photos (media id from the library or the owner's message) into the visual engine. Free. Returns an asset id for process_image, cut_out and compose_layers.",
      schema: z.object({ media_id: z.string().min(4).max(64) }),
      inputSchema: { type: "object", properties: { media_id: { type: "string" } }, required: ["media_id"] },
      run: async (i: { media_id: string }) => {
        const fs = await import("node:fs");
        const { getMedia, mediaPath } = await import("../studio");
        const m = getMedia(ws, i.media_id);
        if (!m || !/^image\//.test(m.mime)) return "Not found among this business's photos. Waiting for raw material: ask the owner for the photo.";
        const { putAsset } = await import("../visual/assets");
        const a = await putAsset(ws, fs.readFileSync(mediaPath(m)), { origin: "upload", parents: [], note: `from the business's library: ${m.title}`.slice(0, 200) });
        return `Asset ${a.id}: ${a.width}x${a.height}${a.mime === "image/png" ? " png" : ""} (${m.title}). Here it is: look at what is in it (subject, clutter, light, angle) before you plan.${seeAsset(a.id)}`;
      },
    },
    {
      name: "process_image",
      description:
        "Photo operations, in order, each saved as a new asset (the source is never changed; the same recipe gives the same result): crop{x,y,w,h}, smart_crop{w,h,strategy attention|entropy|center}, aspect{ratio '4:5'}, resize{w,h,fit}, extend{top,bottom,left,right,color}, exposure{ev}, brightness{amount}, contrast{amount}, saturation{amount}, hue{degrees}, color_balance{r,g,b}, temperature{amount -1..1}, sharpen{sigma}, blur{sigma}, grain{amount,size,seed}, vignette{strength,radius}, opacity{value}, mask{maskId,invert,feather}, selective_color{hueFrom,hueTo,saturation,lightness,hueShift}, drop_shadow{dx,dy,blur,opacity,color} and reflection{height,opacity,gap,blur} (both need a cut-out), format{type png|jpeg|webp|avif,quality}. Free, local, about a second.",
      schema: z.object({ asset_id: z.string(), steps: z.array(z.object({ op: z.string(), params: z.record(z.string(), z.unknown()).default({}) })).min(1).max(24) }),
      inputSchema: { type: "object", properties: { asset_id: { type: "string" }, steps: { type: "array", items: { type: "object", properties: { op: { type: "string" }, params: { type: "object" } }, required: ["op"] } } }, required: ["asset_id", "steps"] },
      run: async (i: { asset_id: string; steps: { op: string; params: Record<string, unknown> }[] }) => {
        const { runRecipe, OPS } = await import("../visual/ops");
        const bad = i.steps.find((s) => !(s.op in OPS));
        if (bad) return `Unknown operation "${bad.op}". Known: ${Object.keys(OPS).join(", ")}.`;
        try {
          const t0 = performance.now();
          const out = await runRecipe(ws, i.asset_id, i.steps as never);
          const last = out.at(-1)!;
          return `Done in ${Math.round(performance.now() - t0)} ms: ${out.map((s) => `${s.op?.name} → ${s.id}`).join(", ")}. Final asset ${last.id} (${last.width}x${last.height}). Compare it with the photo you started from.${seeAsset(last.id)}`;
        } catch (e) {
          return `Not done: ${(e as Error).message}. Nothing was changed.`;
        }
      },
    },
    {
      name: "cut_out",
      description: "Separate the object from its background, locally and free. Plain backgrounds work by colour. For any other photo give box (x,y,w,h in % of the picture, as you see it, a little loose around the object): a local segmentation model (SAM 2.1 tiny, on the CPU, about 2-3 s the first time for a photo, then about 0.1 s per correction) finds the object's outline, irregular shapes and busy backgrounds included. Correct it with points: keep (part of the object it missed) or remove (background it took), in % of the picture; grow (+px) or shrink (-px) the edge. For an object whose outline IS a simple shape (a plate or pizza from above: ellipse; a box or poster: rect; a phone or card: rounded) shape + box draws the outline exactly. The answer reports the model's confidence and why a cut is weak: 'rough' means do not present it as a clean cut-out; fix it with points, or use the photo whole.",
      schema: z.object({ asset_id: z.string(), shape: z.enum(["ellipse", "rect", "rounded"]).optional(), box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(), points: z.array(z.object({ x: z.number().min(0).max(100), y: z.number().min(0).max(100), keep: z.boolean() })).max(12).optional(), grow: z.number().min(-30).max(30).optional(), feather: z.number().min(0).max(40).optional(), radius: z.number().min(0).max(50).optional() }),
      inputSchema: { type: "object", properties: { asset_id: { type: "string" }, shape: { type: "string", enum: ["ellipse", "rect", "rounded"] }, box: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } }, required: ["x", "y", "w", "h"] }, points: { type: "array", description: "corrections in % of the picture; keep:true = belongs to the object, keep:false = background", items: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, keep: { type: "boolean" } }, required: ["x", "y", "keep"] } }, grow: { type: "number", description: "grow (+) or shrink (-) the edge, px" }, feather: { type: "number" }, radius: { type: "number", description: "corner radius for rounded, % of the shorter side" } }, required: ["asset_id"] },
      run: async (i: { asset_id: string; shape?: "ellipse" | "rect" | "rounded"; box?: { x: number; y: number; w: number; h: number }; points?: { x: number; y: number; keep: boolean }[]; grow?: number; feather?: number; radius?: number }) => {
        const { cutout, shapeCutout } = await import("../visual/cutout");
        if (i.shape && !i.box) return "Not cut out: a shape needs its box (x, y, w, h in % of the picture).";
        if (i.points?.length && !i.box) return "Not cut out: points correct a box cut; give the object's box too.";
        const r = i.shape ? await shapeCutout(ws, i.asset_id, { shape: i.shape, box: i.box!, feather: i.feather, radius: i.radius }) : await cutout(ws, i.asset_id, { box: i.box, points: i.points, grow: i.grow, feather: i.feather });
        if (r.status === "awaiting_install") return `Not cut out: awaiting install (${r.need}; about ${r.sizeMb} MB; licence: ${r.licence}). If the object's outline is a simple shape (round plate, box, phone), cut it with shape + box. Otherwise use the photo whole, plan an AI edit, or ask the owner for a photo on a plain background.`;
        if (r.status === "failed") return `Not cut out: ${r.reason}.${i.shape ? "" : i.box ? " Try a tighter box, keep/remove points, or shape + box if the outline is a simple shape." : " Give the object's box (x, y, w, h in %) so the segmentation model can find it."}`;
        const q = r.quality ? ` Model confidence ${Math.round(r.quality.score * 100)}%, outline stability ${Math.round(r.quality.stability * 100)}%.` : "";
        return `Cut-out ${r.asset.id} (${r.asset.width}x${r.asset.height}, ${r.method}, ${r.ms} ms).${q} Edges: ${r.edges.grade}${r.edges.reasons.length ? ` (${r.edges.reasons.join("; ")})` : ""}.${r.status === "rough" ? " Rough: correct it (points, tighter box, grow/shrink), or use the photo whole; do not present it as clean." : ""}${r.method === "shape" || r.method === "sam" ? " Look at the result before building on it." : ""} It is protected: place it with protected:true.${seeAsset(r.asset.id)}`;
      },
    },
    {
      name: "inspect_photo",
      description: "Check an owner's photo before building on it: size for the format, sharpness, exposure, colour cast, noise. Free, about 0.1 s. Answers usable yes / with fixes / no, and for each fault whether to fix it locally (process_image), ask the owner for another photo, or plan an AI edit. It measures technique only: clutter, styling and angle you judge by looking at the picture.",
      schema: z.object({ asset_id: z.string(), format: z.enum(["post", "portrait", "story", "reel_frame"]).default("portrait") }),
      inputSchema: { type: "object", properties: { asset_id: { type: "string" }, format: { type: "string", enum: ["post", "portrait", "story", "reel_frame"] } }, required: ["asset_id"] },
      run: async (i: { asset_id: string; format?: DesignFormat }) => {
        const { inspectPhoto } = await import("../visual/inspect");
        const r = await inspectPhoto(ws, i.asset_id, FORMATS[i.format ?? "portrait"]);
        if (!r) return "Not found: bring the photo in with use_photo first.";
        const word = { yes: "usable as it is", with_fixes: "usable with fixes", no: "not good enough" }[r.usable];
        return `Photo ${r.width}x${r.height}: ${word}.\n${r.findings.map((f) => `- ${f.check}: ${f.verdict}, ${f.detail}${f.fix !== "none" ? ` (fix: ${{ local: "locally with process_image", reshoot: "ask the owner for another photo", ai_edit: "an AI edit, with approval" }[f.fix]})` : ""}`).join("\n")}`;
      },
    },
    {
      name: "compose_layers",
      description: `Build and render the design from layers, then check it: technical (overflow, contrast over the real pixels, ${he ? "Hebrew direction and bidi of prices and times" : "price and time ranges read in order"}, fonts loaded, offers), and the real product unchanged. Saved as a DRAFT piece for the owner (nothing is sent). Free, 1-3 s. Counts toward the render limits like render_still. Then run critique_design on the picture.\n${layerHelp(he ? "he" : "it")}`,
      schema: z.object({ format: z.enum(["post", "portrait", "story", "reel_frame"]), subject: z.string().min(3).max(120), request: z.string().min(3).max(1000), rationale: z.string().min(10).max(2000), doc: z.record(z.string(), z.unknown()), directions_id: z.string().optional() }),
      inputSchema: {
        type: "object",
        properties: {
          format: { type: "string", enum: ["post", "portrait", "story", "reel_frame"] },
          subject: { type: "string", description: "A short name for this piece; the same one for its fix" },
          request: { type: "string", description: "What was asked, in the asker's words" },
          rationale: { type: "string" },
          doc: { type: "object", description: "The layer document (see the tool description)" },
          directions_id: { type: "string" },
        },
        required: ["format", "subject", "request", "rationale", "doc"],
      },
      run: (i: ComposeIn) => renderDoc(i),
    },
    {
      // 7D.5-D: the layer documents stay outside the conversation; this fetches only the part that is needed.
      name: "read_layers",
      description:
        "Read a layer document you composed in this task (it is kept outside the conversation): without ids, one line per layer (id, kind, box, text); with ids, those layers in full. Use it before revise_layers to see the ids and fields you change.",
      schema: z.object({ subject: z.string().min(1).max(120), ids: z.array(z.string().max(80)).max(20).optional() }),
      inputSchema: { type: "object", properties: { subject: { type: "string" }, ids: { type: "array", items: { type: "string" }, description: "Layer ids to read in full (leave out for the list)" } }, required: ["subject"] },
      run: async (i: { subject: string; ids?: string[] }) => {
        const last = lastDoc.get(i.subject.trim().toLocaleLowerCase()) ?? (await sourceDoc(i.subject));
        if (!last) return `No layer document "${i.subject}" in this task. Subjects: ${[...lastDoc.keys()].join(", ") || "none yet"}.`;
        const layers = ((last.doc.layers as Record<string, unknown>[]) ?? []);
        if (i.ids?.length) {
          const found = layers.filter((l) => i.ids!.includes(String(l.id)));
          const missing = i.ids.filter((id) => !found.some((l) => l.id === id));
          return `${JSON.stringify(found)}${missing.length ? `\nNot in the document: ${missing.join(", ")}` : ""}`;
        }
        const d = last.doc as { width?: number; height?: number; background?: unknown };
        return [
          `"${last.subject}" ${last.format} ${d.width}x${d.height}, background ${JSON.stringify(d.background ?? "")}, ${layers.length} layers (bottom first):`,
          ...layers.map((l) => `- ${l.id} ${l.kind} [${[l.x, l.y, l.w, l.h].map((n) => Math.round(Number(n ?? 0))).join(",")}]${l.protected ? " protected" : ""}${typeof l.text === "string" ? ` "${String(l.text).slice(0, 60)}"` : ""}${l.hidden ? " hidden" : ""}`),
        ].join("\n");
      },
    },
    {
      name: "revise_layers",
      description:
        "Fix a piece you composed in this task by sending only what changes, not the whole document again (much cheaper): set{id,...fields} changes fields of a layer, remove 'id', add{layer} with after 'id' (null = at the bottom), move 'id' after 'id' (null = bottom), doc{background,intent,caption}. Renders the new round with the same subject (before and after are both kept) and the same checks. Counts toward the render limits.",
      schema: z.object({ subject: z.string().min(3).max(120), rationale: z.string().min(5).max(2000), changes: z.array(z.record(z.string(), z.unknown())).min(1).max(40), fix_type: z.string().max(40).optional() }),
      inputSchema: { type: "object", properties: { subject: { type: "string" }, rationale: { type: "string", description: "What the fix changes and why" }, changes: { type: "array", items: { type: "object" } } }, required: ["subject", "rationale", "changes"] },
      run: async (i: { subject: string; rationale: string; changes: Record<string, unknown>[]; fix_type?: string }) => {
        const last = lastDoc.get(i.subject.trim().toLocaleLowerCase()) ?? (await sourceDoc(i.subject));
        if (!last) return `Nothing to revise: "${i.subject}" was not composed with compose_layers in this task. Compose it first.`;
        const L = await import("../visual/layers");
        const { repairChanges, explainIssues } = await import("../visual/docRepair");
        const rc = repairChanges(i.changes);
        const list = rc.changes as unknown[];
        const checked = list.map((c) => L.LayerChange.safeParse(c));
        const bad = checked.map((c, k) => (c.success ? null : `change ${k} ${JSON.stringify(list[k]).slice(0, 80)}: one of {set:{id,...fields}}, {remove:"id"}, {add:{id,kind,...}, after:"id"|null}, {move:"id", after:"id"|null}, {doc:{background,intent,caption}}`)).filter(Boolean);
        if (bad.length) return `Not revised (no round used):\n${bad.join("\n")}`;
        const { doc, problems } = L.applyChanges(last.doc, checked.map((c) => c.data!));
        if (!problems.length) {
          const { repairAndParse } = await import("../visual/docRepair");
          const again = repairAndParse(doc, L.LayerDoc);
          if (!again.ok) return `Not revised (no round used): after the changes the document is not valid.\n${explainIssues(again.issues, again.doc)}`;
        }
        if (problems.length) return `Not revised: ${problems.join("; ")}. Layer ids: ${JSON.stringify(((last.doc.layers as { id: string }[]) ?? []).map((l) => l.id))}.`;
        return renderDoc({ ...last, doc, rationale: i.rationale, probe: undefined, mediaId: undefined }, { before: last, changes: checked.map((c) => c.data!), fixType: i.fix_type });
      },
    },
    {
      name: "plan_ai_image",
      description:
        "Brief an AI picture as a photographer or illustrator would, and ask the owner for its cost. Kinds: product, food, lifestyle, architecture, fashion, conceptual, still_life, macro, cinematic, art_illustration, editorial_illustration, hand_illustration, texture, background, collage, isolated_object, concept_art, surreal. Spec: subject, environment, angle, distance, lens, lighting, palette, materiality, depthOfField, mood, composition, textFree[{zone,share}] (where your type will go), format, brand{colors,avoid,notes}, transparent, quality. The model never writes text or logos: you set them in compose_layers. Returns the brief, the estimate and the request (usually awaiting the owner's approval). Free to plan.",
      schema: z.object({ spec: z.record(z.string(), z.unknown()), purpose: z.string().min(5).max(300), owner_asks_first: z.boolean().optional() }),
      inputSchema: { type: "object", properties: { spec: { type: "object" }, purpose: { type: "string", description: "What the picture is for, in the owner's terms" }, owner_asks_first: { type: "boolean", description: "true when the owner said to be asked before any spend: the request then waits for them even inside their allowance" } }, required: ["spec", "purpose"] },
      run: async (i: { spec: Record<string, unknown>; purpose: string; owner_asks_first?: boolean }) => {
        const P = await import("../visual/provider");
        const $ = await import("../visual/spend");
        const s = P.ShotSpec.safeParse(i.spec);
        if (!s.success) return `Not planned: ${s.error.issues.slice(0, 5).map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}.`;
        const size = P.sizeFor(s.data.format, P.imageModel());
        const prompt = P.buildPrompt(s.data);
        const had = P.findGenerated(ws, s.data);
        if (had) return `Already made for this business with the same brief: asset ${had.final.id} (original ${had.raw.id}). Use it: no new picture, no cost. For other formats run derive_formats on it.`;
        const est = P.estimate({ quality: s.data.quality, size: size.request, promptChars: prompt.length });
        const req = $.requestSpend(ws, "generate", est.usd, `${s.data.kind}: ${i.purpose}`, { askFirst: i.owner_asks_first, spec: s.data });
        return `Brief:\n${prompt}\nSize asked: ${size.request} → ${size.final.w}x${size.final.h}. Up to $${est.usd} (${est.basis}).\nSpend request ${req.id}: ${req.status === "approved" ? "approved inside the owner's monthly allowance: you may run make_ai_image with it" : "awaiting the owner's approval. Tell the owner what it is for and what it costs, with this request id: the owner approves it in the main chat (picture_spend), and the approval comes back to you as a task; meanwhile do not substitute a weaker picture without saying so"}.`;
      },
    },
    {
      name: "make_ai_image",
      description: "Make the AI picture planned with plan_ai_image, with its approved request id and the same spec. Paid (the approved amount at most). The original is kept apart from the sized copy, with prompt, model and cost.",
      schema: z.object({ request_id: z.string().regex(/^[a-f0-9]{16}$/), spec: z.record(z.string(), z.unknown()) }),
      inputSchema: { type: "object", properties: { request_id: { type: "string" }, spec: { type: "object" } }, required: ["request_id", "spec"] },
      run: async (i: { request_id: string; spec: Record<string, unknown> }) => {
        const P = await import("../visual/provider");
        try {
          const r = await P.generate(ws, i.spec, i.request_id);
          return `Made: original ${r.raw.id} (${r.raw.width}x${r.raw.height}), sized ${r.final.id} (${r.final.width}x${r.final.height}). Cost $${r.costUsd.toFixed(4)}.`;
        } catch (e) {
          const k = e instanceof P.ProviderError ? e.kind : "";
          return `Not made: ${(e as Error).message}.${k === "no_key" || k === "no_access" ? " Tell the owner the picture service is not available; do not hide it behind a weaker design." : ""}`;
        }
      },
    },
    {
      name: "derive_formats",
      description: "One good picture for every format: post 1:1, portrait/carousel 4:5, story 9:16, landscape 16:9, cut from the same original by where the eye goes (no new picture, free). Says how much of the picture each format keeps and whether it was enlarged.",
      schema: z.object({ asset_id: z.string().regex(/^[a-f0-9]{24}$/), formats: z.array(z.enum(["post", "portrait", "story", "landscape", "carousel"])).min(1).max(5) }),
      inputSchema: { type: "object", properties: { asset_id: { type: "string" }, formats: { type: "array", items: { type: "string", enum: ["post", "portrait", "story", "landscape", "carousel"] } } }, required: ["asset_id", "formats"] },
      run: async (i: { asset_id: string; formats: ("post" | "portrait" | "story" | "landscape" | "carousel")[] }) => {
        const P = await import("../visual/provider");
        try {
          const out = await P.deriveFormats(ws, i.asset_id, i.formats);
          return out.map((o) => `${o.format}: asset ${o.id}, keeps ${o.keptPct}% of the picture${o.upscaled ? ", enlarged" : ""} (${o.note})`).join("\n");
        } catch (e) {
          return `Not derived: ${(e as Error).message}.`;
        }
      },
    },
    {
      name: "plan_ai_edit",
      description:
        "Plan an AI edit (the same spec as edit_ai_image) and ask the owner for its real cost: the estimate counts the input pictures, so it is higher than a new picture of the same size. Free to plan. Returns the estimate and the spend request (usually awaiting the owner's approval); then edit_ai_image with that request id and the same spec.",
      schema: z.object({ spec: z.record(z.string(), z.unknown()), purpose: z.string().min(5).max(300), owner_asks_first: z.boolean().optional() }),
      inputSchema: { type: "object", properties: { spec: { type: "object" }, purpose: { type: "string", description: "What the edit is for, in the owner's terms" }, owner_asks_first: { type: "boolean", description: "true when the owner said to be asked before any spend: the request then waits for them even inside their allowance" } }, required: ["spec", "purpose"] },
      run: async (i: { spec: Record<string, unknown>; purpose: string; owner_asks_first?: boolean }) => {
        const P = await import("../visual/provider");
        const $ = await import("../visual/spend");
        try {
          const p = await P.planEdit(ws, i.spec);
          const req = $.requestSpend(ws, "edit", p.est.usd, `${p.e.kind}: ${i.purpose}`, { askFirst: i.owner_asks_first, spec: p.e });
          return `Edit plan: ${p.e.kind} at ${p.size}, ${p.e.quality} quality. Up to $${p.est.usd} (${p.est.basis}).\nSpend request ${req.id}: ${req.status === "approved" ? "approved inside the owner's monthly allowance: you may run edit_ai_image with it and the same spec" : "awaiting the owner's approval. Tell the owner what it is for and what it costs, with this request id: the owner approves it in the main chat (picture_spend), and the approval comes back to you as a task"}.`;
        } catch (e) {
          return `Not planned: ${(e as Error).message}.`;
        }
      },
    },
    {
      name: "edit_ai_image",
      description:
        "AI edit, paid, with an approved request: replace_environment / set_for_product (the real product from cut_out stays as photographed; the model paints only around it, then the original is laid back on top and checked), remove_element (box), fill_background, outpaint (grow), relight. Spec: kind, sourceId, productId, box, grow, instruction, references[], quality.",
      schema: z.object({ request_id: z.string().regex(/^[a-f0-9]{16}$/), spec: z.record(z.string(), z.unknown()) }),
      inputSchema: { type: "object", properties: { request_id: { type: "string" }, spec: { type: "object" } }, required: ["request_id", "spec"] },
      run: async (i: { request_id: string; spec: Record<string, unknown> }) => {
        const P = await import("../visual/provider");
        try {
          const r = await P.edit(ws, i.spec, i.request_id);
          return `Edited: AI version ${r.raw.id}, final ${r.final.id}. Cost $${r.costUsd.toFixed(4)}.${r.preserved ? ` Product: ${r.preserved.verdict} (${r.preserved.note}).` : ""}`;
        } catch (e) {
          return `Not edited: ${(e as Error).message}.`;
        }
      },
    },
    {
      name: "animation_handoff",
      description: "Prepare a layered design for motion: each layer drawn alone on transparency in place (plates), with depth, anchors, masks, light, protected areas, provenance and the motion options you set. Free. Use when the piece will become a reel, story or film.",
      schema: z.object({ format: z.enum(["post", "portrait", "story", "reel_frame"]), doc: z.record(z.string(), z.unknown()) }),
      inputSchema: { type: "object", properties: { format: { type: "string", enum: ["post", "portrait", "story", "reel_frame"] }, doc: { type: "object" } }, required: ["format", "doc"] },
      run: async (i: { format: DesignFormat; doc: Record<string, unknown> }) => {
        const L = await import("../visual/layers");
        const size = FORMATS[i.format];
        const parsed = L.LayerDoc.safeParse({ ...i.doc, width: size.w, height: size.h });
        if (!parsed.success) return `Not prepared: ${parsed.error.issues.slice(0, 5).map((x) => `${x.path.join(".")}: ${x.message}`).join("; ")}.`;
        const composed = await L.compose(ws, parsed.data);
        const plates = await L.plates(ws, parsed.data);
        const h = L.handoff(ws, parsed.data, composed.probe, plates);
        const { putAsset } = await import("../visual/assets");
        void putAsset;
        return `Hand-off ready (${h.layers.length} layers): ${h.layers.map((l) => `${l.id} [${l.kind}, depth ${l.depth}${l.protected ? ", protected" : ""}${l.motion.length ? ", " + l.motion.join("/") : ""}] plate ${l.plate}`).join("; ")}.`;
      },
    },
    ...(tamarApply(ws) ? [openPieceTool] : []),
  ] as unknown as ToolImpl[];
}
