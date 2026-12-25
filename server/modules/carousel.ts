import { z } from "zod";
import { at, fell } from "../atWork";
import { db, logActivity, newId } from "../db";
import { assertAi, assertMedia, countAiReply } from "../plans";
import { workspaceLocale, wsText } from "../locale";
import { languageName } from "../../shared/locale";
import { writeContent } from "../writing";
import { kitSet, onColor, paletteOf, family, socialSet } from "../../shared/brandkit";
import { brandFontCss, getBrandKit, logoPicture } from "./brandkit";
import { getMedia, saveUpload } from "./studio";
import { renderPng } from "./studio/render";
import { rich } from "./studio/templates";
import { givenLine } from "./given";

/**
 * An Instagram carousel, designed in the business's brand: a cover, the points one per slide, and an
 * ending that says what to do next. Made from an article or from a topic. 1080x1350 (4:5, the size
 * Instagram shows biggest in the feed), each slide a picture in the content studio.
 */

const W = 1080;
const H = 1350;

const Slides = z.object({
  cover: z.object({
    title: z.string().describe("the hook: at most 8 words"),
    sub: z.string().describe("one short line under it, at most 12 words"),
  }),
  points: z
    .array(z.object({ title: z.string().describe("at most 7 words"), text: z.string().describe("one or two short sentences, at most 30 words; *asterisks* around the 2-4 words that matter most") }))
    .min(3)
    .max(6),
  end: z.object({ title: z.string().describe("at most 7 words"), text: z.string().describe("what to do next, one sentence: save, share, write to us") }),
  caption: z.string().describe("the Instagram caption: 2-4 short lines and 3-6 relevant hashtags at the end"),
  coverImage: z.string().describe("in English: one realistic, striking photo for the cover that shows the topic in this business's world; no text in it"),
});
export type CarouselText = z.infer<typeof Slides>;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The slides as HTML, in the brand: one function, so every slide shares the same frame. */
export function slideHtml(ws: string, t: CarouselText, i: number, photo: string | null = null) {
  const k = getBrandKit(ws);
  const m = workspaceLocale(ws) === "it" ? "it" : "he";
  const p = paletteOf(k);
  const set = socialSet(kitSet(k, m));
  const total = t.points.length + 2;
  const logo = logoPicture(ws, k);
  const disp = `font-family:'${family(set.display)}',serif;font-weight:${set.weight};${set.upper ? "text-transform:uppercase;" : ""}`;
  const body = `font-family:'${family(set.body)}',sans-serif`;
  const onPrimary = onColor(p.primary, p.ink, p.paper);
  const brand = (color: string, light: boolean) =>
    logo
      ? `<img src="${logo}" style="height:64px;max-width:360px;object-fit:contain;${light ? "background:" + p.paper + ";padding:10px 16px;border-radius:12px" : ""}">`
      : `<div style="${disp}font-size:40px;color:${color}">${esc(k.name)}</div>`;
  const count = (color: string) => `<div style="${body};font-size:30px;color:${color};opacity:.75">${i + 1}/${total}</div>`;
  let inner: string;
  if (i === 0 && photo) {
    // A drawn photo on top, the hook on the brand colour below it.
    inner = `<div style="position:absolute;inset:0 0 auto 0;height:760px;background:url('${photo}') center/cover"></div>
      <div style="position:absolute;inset:760px 0 0 0;background:${p.primary}"></div>
      <div style="position:absolute;top:752px;inset-inline-start:96px;width:140px;height:16px;background:${p.accent}"></div>
      <div style="position:absolute;inset:72px 96px auto 96px">${brand(onPrimary, true)}</div>
      <div class="fit" style="position:absolute;inset:810px 96px 170px 96px;display:flex;flex-direction:column;justify-content:center;gap:24px">
        <div style="${disp}font-size:112px;line-height:.98;color:${onPrimary}">${rich(t.cover.title, {})}</div>
        <div style="${body};font-weight:300;font-size:40px;line-height:1.35;color:${onPrimary};opacity:.9">${rich(t.cover.sub, { weight: 600 })}</div>
      </div>
      <div style="position:absolute;inset:auto 96px 70px 96px;display:flex;justify-content:space-between;align-items:center">
        <div style="${body};font-size:32px;color:${onPrimary}">${esc(wsText(ws, "carousel.swipe"))}</div>${count(onPrimary)}
      </div>`;
  } else if (i === 0) {
    inner = `<div style="position:absolute;inset:0;background:${p.primary}"></div>
      <div style="position:absolute;inset:auto 0 0 0;height:18px;background:${p.accent}"></div>
      <div style="position:absolute;inset:110px 96px auto 96px">${brand(onPrimary, true)}</div>
      <div class="fit" style="position:absolute;inset:320px 96px 300px 96px;display:flex;flex-direction:column;justify-content:center;gap:40px">
        <div style="${disp}font-size:140px;line-height:.98;color:${onPrimary}">${rich(t.cover.title, {})}</div>
        <div style="${body};font-weight:300;font-size:44px;line-height:1.35;color:${onPrimary};opacity:.9">${rich(t.cover.sub, { weight: 600 })}</div>
      </div>
      <div style="position:absolute;inset:auto 96px 90px 96px;display:flex;justify-content:space-between;align-items:center">
        <div style="${body};font-size:34px;color:${onPrimary}">${esc(wsText(ws, "carousel.swipe"))}</div>${count(onPrimary)}
      </div>`;
  } else if (i === total - 1) {
    inner = `<div style="position:absolute;inset:0;background:${p.primary}"></div>
      <div class="fit" style="position:absolute;inset:220px 96px 330px 96px;display:flex;flex-direction:column;justify-content:center;gap:40px">
        <div style="${disp}font-size:100px;line-height:1.08;color:${onPrimary}">${rich(t.end.title, {})}</div>
        <div style="${body};font-weight:300;font-size:48px;line-height:1.4;color:${onPrimary};opacity:.9">${rich(t.end.text, { weight: 600 })}</div>
      </div>
      <div style="position:absolute;inset:auto 96px 100px 96px;display:flex;justify-content:space-between;align-items:center">${brand(onPrimary, true)}${count(onPrimary)}</div>`;
  } else {
    const pt = t.points[i - 1];
    inner = `<div style="position:absolute;inset:0;background:${p.paper}"></div>
      <div style="position:absolute;top:0;bottom:0;inset-inline-start:0;width:22px;background:${p.primary}"></div>
      <div style="position:absolute;inset:120px 110px auto 110px;${body};font-weight:600;font-size:44px;line-height:1;color:${p.accent}">${String(i).padStart(2, "0")}</div>
      <div class="fit" style="position:absolute;inset:300px 110px 240px 110px;display:flex;flex-direction:column;justify-content:center;gap:48px">
        <div style="${disp}font-size:104px;line-height:1.02;color:${p.primary}">${rich(pt.title, {})}</div>
        <div style="${body};font-weight:300;font-size:54px;line-height:1.45;color:${p.ink}">${rich(pt.text, { weight: 600, color: p.primary })}</div>
      </div>
      <div style="position:absolute;inset:auto 110px 90px 110px;display:flex;justify-content:space-between;align-items:center">${brand(p.primary, false)}${count(p.ink)}</div>`;
  }
  return `<!doctype html><html dir="${m === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>
${brandFontCss(set, true)}
*{box-sizing:border-box;margin:0;padding:0}html,body{width:${W}px;height:${H}px;overflow:hidden}
</style></head><body>${inner}
<script>
// Long words shrink to fit their box instead of running off the slide.
for (const b of document.querySelectorAll(".fit")) {
  let n = 0;
  while (b.scrollHeight > b.clientHeight + 2 && n++ < 30) for (const c of b.children) c.style.fontSize = parseFloat(getComputedStyle(c).fontSize) * 0.94 + "px";
}
</script></body></html>`;
}

/** The words for the slides, from an article or a topic, in the house style. */
export async function carouselText(ws: string, source: { title?: string; body: string }) {
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string };
  return writeContent({
    workspaceId: ws,
    feature: "carousel",
    schema: Slides,
    maxEmoji: 2,
    textOf: (x) => [x.cover.title, x.cover.sub, ...x.points.flatMap((p) => [p.title, p.text]), x.end.title, x.end.text, x.caption].join("\n"),
    system:
      `You turn a small business's content into an Instagram carousel in ${languageName(locale)}: a cover that makes people stop and swipe, ` +
      "one clear, useful point per slide, and an ending with one next step. Short, concrete, warm, no hype. " +
      "Never invent facts about the business, prices, results or testimonials.",
    prompt: `Business: ${w.name}\n${w.business_description}${givenLine(ws)}\n\n${source.title ? `Title: ${source.title}\n` : ""}${source.body.slice(0, 8000)}`,
  });
}

/** Makes the carousel: the slides rendered and kept in the content studio, in order. */
export async function makeCarousel(ws: string, source: { title?: string; body: string }) {
  assertAi(ws);
  assertMedia(ws);
  const { imageGenReady } = await import("./studio/imagegen");
  at("carousel", ...(imageGenReady() ? ["picture"] : []), "slides");
  const t = await carouselText(ws, source);
  countAiReply(ws, "carousel");
  const group = newId();
  const total = t.points.length + 2;
  const slides: { id: string }[] = [];
  // The cover gets a photo drawn for it when an image model is connected; without one it is set in type.
  let cover: string | null = null;
  let coverError: string | null = null;
  if (imageGenReady() && t.coverImage) {
    try {
      const { createImageFromScratch, mediaPath } = await import("./studio");
      const m = await createImageFromScratch(ws, t.coverImage, "portrait");
      cover = `data:${m.mime};base64,${(await import("node:fs")).readFileSync(mediaPath(m)).toString("base64")}`;
    } catch (e) {
      console.warn("carousel cover:", (e as Error).message);
      coverError = (e as Error).message.slice(0, 160);
      fell();
    }
  }
  at("slides");
  for (let i = 0; i < total; i++) {
    const png = await renderPng(slideHtml(ws, t, i, i === 0 ? cover : null), W, H);
    const m = saveUpload(ws, `${t.cover.title.slice(0, 60)} (${i + 1}/${total})`, png.toString("base64"), { carousel: group, index: i, of: total });
    if (i === 0) db().prepare("UPDATE media SET caption = ? WHERE id = ?").run(t.caption.slice(0, 2200), m.id);
    slides.push({ id: m.id });
  }
  logActivity(ws, "studio", wsText(ws, "carousel.activity", { title: t.cover.title.slice(0, 60), n: total }), { group });
  // F09: the missing cover photo is recorded and returned, never only logged.
  if (coverError) {
    const { recordAction } = await import("../actionResults");
    recordAction({ workspaceId: ws, kind: "studio.image", status: "PARTIAL_SUCCESS", failure: "partial", reason: `carousel cover photo could not be made: ${coverError}`, recovery: "the cover is set in type instead (a marked alternative)", proof: { media: slides[0]?.id }, needsHuman: false });
  }
  return { slides, caption: t.caption, title: t.cover.title, coverError };
}

/** Sends the slides to the owner's own WhatsApp, the caption with the first. */
/**
 * Sends the slides to the owner's WhatsApp, one by one, and returns what really went: true only when
 * every slide went out whole. The detail (sent, waiting for the owner's reply, failed) is in
 * sendCarouselDetailed and in the action record (owner.whatsapp.carousel).
 */
export async function sendCarouselToOwner(ws: string, ids: string[], caption: string) {
  return (await sendCarouselDetailed(ws, ids, caption)).state === "sent";
}

export async function sendCarouselDetailed(ws: string, ids: string[], caption: string): Promise<{ state: "none" | "sent" | "held" | "partial" | "failed"; sent: number; total: number; reason?: string }> {
  const { ownerOf, ownerPhones } = await import("./ownerline");
  const { sendWhatsAppDetailed, whatsappConfigured, whatsappSender } = await import("../channels");
  const { publicMediaUrl } = await import("./social");
  const { recordAction } = await import("../actionResults");
  const phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
  if (!phone || !whatsappConfigured()) return { state: "none", sent: 0, total: 0 };
  const good = ids.filter((id) => getMedia(ws, id)?.mime.startsWith("image/")).slice(0, 10);
  let sent = 0;
  let held = 0;
  let reason = "";
  const sids: string[] = [];
  for (const [n, id] of good.entries()) {
    const url = await publicMediaUrl(ws, id);
    const text = n === 0 ? [wsText(ws, "carousel.waIntro", { n: good.length }), caption].filter(Boolean).join("\n\n") : "";
    try {
      const r = await sendWhatsAppDetailed(phone, text.slice(0, 1500), whatsappSender(ws), url, wsText(ws, "wa.fromTeam"), true);
      sids.push(r.sid);
      if (r.mediaHeld) held++;
      else sent++;
    } catch (e) {
      reason = (e as Error).message;
    }
  }
  const total = good.length;
  const state = !total ? "none" : sent === total ? "sent" : sent + held === total ? "held" : sent + held > 0 ? "partial" : "failed";
  if (total)
    recordAction({
      workspaceId: ws, kind: "owner.whatsapp.carousel", done: sent, total, delivery: sids.length ? "accepted" : "none", proof: sids.length ? { sid: sids[0] } : {},
      status: state === "sent" ? "SUCCESS" : state === "failed" ? "FAILED" : "PARTIAL_SUCCESS",
      failure: state === "sent" ? null : state === "failed" ? "temporary" : "partial",
      reason: state === "held" ? "the owner's 24-hour WhatsApp window is closed: the slides wait for their reply" : reason,
      recovery: state === "sent" ? "" : "the slides are saved in the content studio: send again, do not make them again",
      needsHuman: state === "failed" || state === "partial",
    });
  return { state, sent, total, ...(reason ? { reason } : {}) };
}
