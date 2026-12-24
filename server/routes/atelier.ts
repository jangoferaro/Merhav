import { Router } from "express";
import { z } from "zod";
import { FARS, isFar, isLook, LOOKS } from "../../shared/siteLook";
import { rateLimit, requireAuth } from "../auth";
import { tr, wsText } from "../locale";
import { canDraw } from "../modules/atelier/draw";
import { examplesFor } from "../modules/atelier/examples";
import { buildPage, gaveUp, ideaOf, leftOf, LIMITS, publishPage, putRight, takeDown, toApprove, waits } from "../modules/atelier/job";
import { waHref } from "../modules/atelier/page";
import { send } from "../modules/atelier/serve";
import { addPhoto, aiChoice, chooseAi, chooseLook, factsFor, factsOf, freeUntil, getPage, judgePicture, keepWords, KINDS, livePage, localeOf, locked, nextPage, pagesOf, photosOf, picturesOf, removePhoto, wishOf, WORDS, wordsOf, workshopOn, type Kept, type Page } from "../modules/atelier/store";
import { ownerChannel } from "../modules/ownerline";
import { getSiteSettings } from "../modules/site";
import { h, ownerOnly, ws } from "./util";

/**
 * The page our designer builds for one business, from the owner's side: their photos, their answer about pictures made
 * with AI, the work as it goes on, every such picture before it is used, and the page going online. What is said here in
 * the owner's name (a consent, a yes to a picture, going online) only the signed-in owner can say.
 */
export const atelier = Router();

/** The owner's own photos a picture was made out of, to hold it against: for a picture with the owner in it, their face. */
const besides = (p: Page, x: Kept) => {
  if (x.origin !== "from-owner") return [];
  const all = picturesOf(p.id), own = all.filter((q) => q.origin === "owner");
  const from = new Set(x.from ?? []);
  for (let n = -1; n !== from.size; ) {
    n = from.size;
    for (const q of all) if (from.has(q.name)) q.from?.forEach((f) => from.add(f));
  }
  const used = x.face ? own.filter((q) => q.face) : own.filter((q) => from.has(q.name));
  return (used.length ? used : own).slice(0, 3).map((q) => `/page-pictures/${q.file}`);
};
const view = (p: Page) => ({
  id: p.id, version: p.version, status: p.status, stage: p.stage, idea: ideaOf(p.plan), ask: p.ask, wrong: !!p.wrong, created: p.created, updated: p.updated,
  // While it is being made pictures come and go: they are shown for a yes only when the page is ready.
  pictures: p.status === "making" ? [] : toApprove(p).map((x) => ({ name: x.name, url: `/page-pictures/${x.file}`, w: x.w, h: x.h, mine: x.origin === "from-owner", face: !!x.face, beside: besides(p, x), approved: x.approved, note: x.note })),
  stale: p.status !== "making" && factsFor(p).stale,
});
const answer = (w: string) => {
  if (!workshopOn(w)) return { on: false as const };
  const all = pagesOf(w), live = livePage(w), next = nextPage(w), last = all[0];
  return {
    on: true as const, url: `/p/${getSiteSettings(w).slug}`,
    // The kind of site they want, how far its idea may go, and what else they ask for.
    wish: wishOf(w), words: wordsOf(w), examples: examplesFor(localeOf(w)),
    canDraw: canDraw(), choice: aiChoice(w), consent: wsText(w, "sitePage.consent"),
    photos: photosOf(w).map((p) => ({ ...p, url: `/api/studio/media/${p.id}/file` })),
    // To name a product by: its price is then the one that stands on the page.
    services: factsOf(w).services.map((s) => s.name),
    contact: !!waHref(factsOf(w), ""),
    left: leftOf(w), limits: LIMITS(), gaveUp: gaveUp(w), locked: locked(w),
    // There would be something left to ask for, but not the money for it: why, and from when there is.
    waits: waits(w),
    // In a free month: until when it is online without a plan, and whether that day has passed.
    month: freeUntil(w),
    live: live && view(live),
    page: next ? view(next) : null,
    // How they hear that it is ready, once they left the screen.
    tell: ownerChannel(w),
    // The last try did not come out well enough to be shown. What stood before it still stands.
    failed: last?.status !== "failed" || last.updated < Date.now() - 14 * 86_400_000 ? "" : last.ask ? ("change" as const) : ("page" as const),
    earlier: all.filter((p) => p.status === "old").map((p) => ({ id: p.id, version: p.version, updated: p.updated })),
  };
};

atelier.get("/site/page", requireAuth, h((req, res) => res.json(answer(ws(req)))));
atelier.get(
  "/site/page/:id/preview",
  requireAuth,
  h((req, res) => {
    const p = workshopOn(ws(req)) ? getPage(ws(req), req.params.id) : null;
    if (!p || !p.files.body.trim()) return res.status(404).type("text").send(tr(req, "err.notFound"));
    send(req, res, p, false);
  })
);

/** Everything below is the owner's to say; the answer is always the whole picture. */
const own = (path: string, method: "post" | "put" | "delete", run: (w: string, req: import("express").Request) => unknown, [bucket, most]: [string, number] = ["site-page", 120]) =>
  atelier[method](
    path,
    requireAuth,
    ownerOnly,
    h(async (req, res) => {
      const w = ws(req);
      if (!workshopOn(w)) return res.status(404).json({ error: tr(req, "err.notFound") });
      if (!rateLimit(`${bucket}:${w}`, most, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
      const more = await run(w, req);
      res.json({ ...answer(w), ...(more && typeof more === "object" ? more : {}) });
    })
  );
own("/site/page/photos", "post", (w, req) => addPhoto(w, z.object({ id: z.string().max(80), kind: z.enum(KINDS), about: z.string().max(200).default("") }).parse(req.body)));
own("/site/page/photos/:id", "delete", (w, req) => void removePhoto(w, req.params.id));
/** Counted on its own: whoever plays with the slider for a while can still build. */
own("/site/page/look", "put", (w, req) => chooseLook(w, z.object({ look: z.custom<"" | (typeof LOOKS)[number]>((x) => x === "" || isLook(x)), far: z.custom<(typeof FARS)[number]>(isFar) }).parse(req.body)), ["site-look", 600]);
own("/site/page/words", "put", (w, req) => keepWords(w, z.object({ words: z.string().max(WORDS) }).parse(req.body).words));
own("/site/page/choice", "put", (w, req) => {
  const { choice } = z.object({ choice: z.enum(["me", "things", "none"]) }).parse(req.body);
  return chooseAi(w, choice, { text: wsText(w, "sitePage.consent"), by: req.auth!.user!.id });
});
own("/site/page/build", "post", (w) => void buildPage(w));
own("/site/page/change", "post", (w, req) => {
  const b = z.object({ id: z.string().max(80), ask: z.string().max(2000).default("") }).parse(req.body);
  buildPage(w, { from: b.id, ask: b.ask });
});
const share = z.number().min(0).max(1);
/** Something on the page does not work: what, in their words, and the place they pointed at. */
own("/site/page/wrong", "post", (w, req) => {
  const b = z.object({ id: z.string().max(80), what: z.string().trim().min(3).max(1500), spot: z.object({ screen: z.enum(["phone", "computer"]), way: share, x: share, y: share, things: z.array(z.string().max(200)).max(6) }).optional() }).parse(req.body);
  return putRight(w, { from: b.id, ask: b.what, spot: b.spot }).then((told) => ({ told }));
});
own("/site/page/pictures", "post", (w, req) => {
  const b = z.object({ id: z.string().max(80), name: z.string().max(40).or(z.array(z.string().max(40)).max(60)), approved: z.boolean().nullable(), note: z.string().max(400).default("") }).parse(req.body);
  const p = getPage(w, b.id);
  if (p && p.status !== "making") for (const name of [b.name].flat()) judgePicture(p.id, name, b.approved, b.note);
});
own("/site/page/publish", "post", (w, req) => void publishPage(w, z.object({ id: z.string().max(80) }).parse(req.body).id));
own("/site/page/live", "delete", (w) => takeDown(w));
