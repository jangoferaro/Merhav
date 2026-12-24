import { actorFromRequest, assertCanApprove } from "../authority";
import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { h, long, ws } from "./util";
import { generateLaunch, getLaunch, launchPosts, setLaunchDone } from "../modules/launch";
import type { Request, Response, NextFunction } from "express";
import { ENV } from "../env";
import { isOwnerUser } from "./util";
import { cancelPost, listPosts, metaAuthUrl, metaChoosePage, metaDisconnect, metaFinish, metaReady, metaStatus, publish, sharedFile } from "../modules/social";
import { draftReviewReply, gbpChoose, gbpChosen, gbpConnected, gbpLocations, gbpReply, gbpReviews } from "../modules/gbp";

/** Getting customers: the first-customers plan (and, below, publishing to social networks and Google). */
export const growth = Router();

growth.get("/launch", requireAuth, h((req, res) => res.json(getLaunch(ws(req)))));

growth.post(
  "/launch/generate",
  requireAuth,
  long("launch", async (req, res) => {
    const { goal } = z.object({ goal: z.string().max(1000).default("") }).parse(req.body ?? {});
    res.json(await generateLaunch(ws(req), goal));
  }, (sent) => ({ title: sent.goal }))
);

growth.put(
  "/launch/done",
  requireAuth,
  h((req, res) => {
    const { done } = z.object({ done: z.array(z.string().max(40)).max(50) }).parse(req.body);
    res.json(setLaunchDone(ws(req), done));
  })
);

growth.post(
  "/launch/posts",
  requireAuth,
  long("posts", async (req, res) => {
    const made = await launchPosts(ws(req));
    res.json({ made: made.length });
  })
);

// ---- Publishing to Instagram, Facebook and Google Business Profile ---------------------------


const ownerOnly = (req: Request, res: Response, next: NextFunction) => (isOwnerUser(req) ? next() : res.status(403).json({ error: "owner only" }));
const metaRedirect = (req: Request) => `${ENV.publicUrl || `${(req.get("x-forwarded-proto") ?? req.protocol).split(",")[0]}://${req.get("host")}`}/api/meta/callback`;

growth.get("/social", requireAuth, h((req, res) => res.json({ meta: metaStatus(ws(req)), google: { connected: gbpConnected(ws(req)), location: gbpChosen(ws(req)) }, posts: listPosts(ws(req)) })));

growth.post(
  "/meta/connect",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    if (!metaReady() || !req.auth!.user) return res.status(400).json({ error: "meta not configured" });
    res.json({ url: metaAuthUrl(ws(req), req.auth!.user.id, metaRedirect(req)) });
  })
);

growth.get(
  "/meta/callback",
  requireAuth,
  ownerOnly,
  h(async (req, res) => {
    const { code, state, error } = req.query as Record<string, string>;
    if (error || !code || !state) return res.redirect("/settings?meta=cancelled");
    try {
      await metaFinish(state, code, req.auth!.user!.id, metaRedirect(req));
      res.redirect("/settings?meta=connected");
    } catch (e) {
      console.warn("meta callback", (e as Error).message);
      res.redirect(`/settings?meta=${/no pages/.test((e as Error).message) ? "nopages" : "failed"}`);
    }
  })
);

growth.put("/meta/page", requireAuth, ownerOnly, h((req, res) => res.json(metaChoosePage(ws(req), z.object({ pageId: z.string().max(40) }).parse(req.body).pageId))));
growth.delete("/meta", requireAuth, ownerOnly, h((req, res) => { metaDisconnect(ws(req)); res.json(metaStatus(ws(req))); }));

growth.post(
  "/social/publish",
  requireAuth,
  h(async (req, res) => {
    const input = z
      .object({ mediaId: z.string().max(60), caption: z.string().max(2200), targets: z.array(z.enum(["instagram", "facebook", "google"])).min(1), at: z.number().int().optional() })
      .parse(req.body);
    // 7D.13: publishing in the business's name is the owner's approval (or a staff member's with the owner's grant).
    assertCanApprove(ws(req), actorFromRequest(req), "studio", `publish ${input.mediaId}`);
    res.json(await publish(ws(req), input));
  })
);

growth.delete("/social/posts/:id", requireAuth, h((req, res) => { cancelPost(ws(req), req.params.id); res.json({ ok: true }); }));

// Google Business Profile
// The Google kit for a business with no Google profile yet: read it, or prepare it (again).
growth.get(
  "/google-kit",
  requireAuth,
  h(async (req, res) => {
    const k = await import("../modules/googleKit");
    res.json({ needed: k.googleKitNeeded(ws(req)), kit: k.getGoogleKit(ws(req)) });
  })
);
growth.post(
  "/google-kit",
  requireAuth,
  ownerOnly,
  long("google", async (req, res) => res.json({ kit: await (await import("../modules/googleKit")).makeGoogleKit(ws(req)) }))
);
growth.get("/gbp/locations", requireAuth, ownerOnly, h(async (req, res) => res.json(await gbpLocations(ws(req)))));
growth.put(
  "/gbp/location",
  requireAuth,
  ownerOnly,
  h((req, res) => res.json(gbpChoose(ws(req), z.object({ account: z.string().max(200), location: z.string().max(200), title: z.string().max(200) }).parse(req.body))))
);
growth.get("/gbp/reviews", requireAuth, h(async (req, res) => res.json(await gbpReviews(ws(req)))));
growth.post(
  "/gbp/reviews/draft",
  requireAuth,
  long("copy", async (req, res) => res.json({ reply: await draftReviewReply(ws(req), z.object({ author: z.string().max(200), stars: z.number().int().min(0).max(5), comment: z.string().max(5000) }).parse(req.body)) }), (sent) => ({ title: sent.comment || sent.author, href: "/social#reviews" }))
);
growth.put(
  "/gbp/reviews/:id/reply",
  requireAuth,
  ownerOnly,
  h(async (req, res) => {
    await gbpReply(ws(req), req.params.id, z.object({ comment: z.string().min(1).max(4000) }).parse(req.body).comment);
    res.json({ ok: true });
  })
);

/** The picture or video Meta and Google fetch while publishing (a day-long, unguessable link). */
export const shareRoute = Router();
shareRoute.get("/api/public/share/:token.:ext", (req, res) => {
  const f = sharedFile(req.params.token);
  if (!f) return res.status(404).end();
  res.type(f.mime).sendFile(f.file);
});

// ---- WhatsApp broadcasts (the "broadcast" add-on) ------------------------------------------------

growth.get(
  "/broadcasts",
  requireAuth,
  h(async (req, res) => {
    const { audience, allowanceLeft, broadcastReady, listBroadcasts } = await import("../modules/broadcast");
    const { hasAddon } = await import("../modules/addons");
    const w = ws(req);
    if (!hasAddon(w, "broadcast")) return res.json({ active: false });
    const people = audience(w);
    res.json({
      active: true,
      ready: broadcastReady(),
      left: allowanceLeft(w),
      contacts: people.filter((c) => !c.opted_out_at),
      optedOut: people.filter((c) => c.opted_out_at).length,
      broadcasts: listBroadcasts(w),
    });
  })
);
growth.post(
  "/broadcasts/contacts",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: "owner only" });
    const { AddContacts, addContacts } = await import("../modules/broadcast");
    res.json(addContacts(ws(req), AddContacts.parse(req.body)));
  })
);
growth.delete(
  "/broadcasts/contacts/:phone",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: "owner only" });
    const { removeContact } = await import("../modules/broadcast");
    removeContact(ws(req), req.params.phone);
    res.json({ ok: true });
  })
);
growth.post(
  "/broadcasts/suggest",
  requireAuth,
  long("copy", async (req, res) => {
    const { occasion } = z.object({ occasion: z.string().max(500).default("") }).parse(req.body ?? {});
    const { suggestBroadcast } = await import("../modules/broadcast");
    res.json({ text: await suggestBroadcast(ws(req), occasion) });
  }, (sent) => ({ title: sent.occasion, href: "/social#message" }))
);
growth.post(
  "/broadcasts/preview",
  requireAuth,
  h(async (req, res) => {
    const { text } = z.object({ text: z.string().max(900) }).parse(req.body);
    const { composeBody } = await import("../modules/broadcast");
    res.json({ body: composeBody(ws(req), text) });
  })
);
growth.post(
  "/broadcasts",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: "owner only" });
    const { text } = z.object({ text: z.string().max(900) }).parse(req.body);
    const { submitBroadcast } = await import("../modules/broadcast");
    res.json(await submitBroadcast(ws(req), text));
  })
);
growth.delete(
  "/broadcasts/:id",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: "owner only" });
    const { cancelBroadcast } = await import("../modules/broadcast");
    cancelBroadcast(ws(req), req.params.id);
    res.json({ ok: true });
  })
);
