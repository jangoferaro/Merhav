/**
 * 7D.13-C: the owner's screen for the business's money, and the (mock) payment provider's webhook.
 * Separate from routes/billing.ts, which is OUR subscription: different paths, tables and secrets.
 *  - /api/payments...: the signed-in OWNER only (staff and API keys get 403): the money is the owner's.
 *  - /api/pay-hooks/mock: a provider event, accepted only with a valid signature (BIZ_PAY_MOCK_SECRET);
 *    without the secret configured the hook does not exist (404).
 *  - 7D.17-N10: the business connects ITS OWN provider account (/api/payments/connection, owner only); updates
 *    come to /api/pay-hooks/c/:connection signed with that connection's own secret. We never collect money.
 */
import { bizPaymentsOn } from "../modules/bizPaymentsSwitch";
import express, { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { h, ownerOnly, ws } from "./util";
import * as P from "../modules/payments";
import * as C from "../modules/payConnections";
import { wsText } from "../locale";
import { appPaymentsOutside, importAppPayments } from "../modules/paymentImport";

export const payments = Router();
// Hidden until the owner turns it on (bizPaymentsSwitch.ts): every route here answers as if it did not exist.
payments.use((req, res, next) => (bizPaymentsOn() || !/^\/api\/(payments|pay-hooks)(\/|$)/.test(req.path) ? next() : res.status(404).json({ error: "not found" })));
const json = express.json({ limit: "64kb" });

// The owner reads the refusal in the business's language (7D.13-H); the English text stays for agents and logs.
const fail = (res: express.Response, e: unknown, w?: string) => {
  if (e instanceof P.PaymentError) return res.status(e.code === "not_found" ? 404 : 409).json({ error: w ? wsText(w, `payErr.${e.code}`) : e.message, code: e.code });
  throw e;
};
const actor = (req: express.Request) => `owner:${req.auth?.user?.id ?? ""}`;

payments.get(
  "/api/payments",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    const w = ws(req);
    // 7D.13-R: this month in the business's own calendar (a payment at 01:00 on the 1st is the new month's).
    const { from, to } = P.monthRange(w, Date.now());
    P.bizPayProvider();
    const collection = C.capabilitiesOf(w);
    res.json({
      requests: P.listRequests(w),
      summary: P.periodSummary(w, from, to),
      // 7D.17-N10: true only when the business's OWN provider can make links now (was: any provider in the process).
      provider: collection.caps.includes("links"),
      collection: { ...collection, connectable: C.connectableAdapters() },
      currency: P.defaultCurrency(w),
      app_payments: appPaymentsOutside(w),
    });
  })
);

/** 7D.17-N10: the owner connects the business's own provider account (never card data, never our account). */
const Connect = z.object({ provider: z.string().min(1).max(40), account_ref: z.string().min(1).max(120), granted: z.array(z.enum(C.PAY_CAPS)).max(C.PAY_CAPS.length).optional() });
const connFail = (res: express.Response, e: unknown) => {
  if (e instanceof C.PayConnectionError) return res.status(e.code === "unknown_provider" ? 404 : 409).json({ error: e.message, code: e.code });
  throw e;
};
payments.post(
  "/api/payments/connection",
  requireAuth,
  ownerOnly,
  json,
  h((req, res) => {
    P.bizPayProvider();
    try {
      const r = C.connectPayProvider(ws(req), Connect.parse(req.body), actor(req));
      res.status(201).json({ ...r, collection: C.capabilitiesOf(ws(req)) });
    } catch (e) {
      connFail(res, e);
    }
  })
);
payments.put(
  "/api/payments/connection",
  requireAuth,
  ownerOnly,
  json,
  h((req, res) => {
    try {
      C.setGrantedCaps(ws(req), z.object({ granted: z.array(z.enum(C.PAY_CAPS)).max(C.PAY_CAPS.length) }).parse(req.body).granted);
      res.json({ collection: C.capabilitiesOf(ws(req)) });
    } catch (e) {
      connFail(res, e);
    }
  })
);
payments.delete(
  "/api/payments/connection",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    try {
      C.disconnectPayProvider(ws(req), actor(req));
      P.refreshAllReminders(ws(req));
      res.json({ collection: C.capabilitiesOf(ws(req)) });
    } catch (e) {
      connFail(res, e);
    }
  })
);

/** 7D.13-C2: the app's own "payments" rows into the ledger: one way, once per row, the rows untouched. */
payments.post(
  "/api/payments/import-apps",
  requireAuth,
  ownerOnly,
  h((req, res) => res.json(importAppPayments(ws(req), actor(req))))
);

payments.get(
  "/api/payments/:id",
  requireAuth,
  ownerOnly,
  h((req, res) => {
    try {
      res.json({ request: P.view(ws(req), req.params.id as string), history: P.history(ws(req), req.params.id as string) });
    } catch (e) {
      fail(res, e, ws(req));
    }
  })
);

const NewReq = z.object({
  customer_name: z.string().min(1).max(120),
  customer_contact: z.string().max(200).optional(),
  amount: z.union([z.number(), z.string()]),
  currency: z.string().max(5).optional(),
  description: z.string().max(300).optional(),
  link_kind: z.enum(["", "booking", "quote", "invoice", "record"]).optional(),
  link_id: z.string().max(120).optional(),
  idem_key: z.string().max(120).optional(),
});

payments.post(
  "/api/payments",
  requireAuth,
  ownerOnly,
  json,
  h((req, res) => {
    try {
      const r = P.createRequest(ws(req), { ...NewReq.parse(req.body), actor: actor(req) });
      res.status(r.created ? 201 : 200).json({ request: P.view(ws(req), r.request.id), created: r.created });
    } catch (e) {
      fail(res, e, ws(req));
    }
  })
);

const Entry = z.object({ amount: z.union([z.number(), z.string()]), currency: z.string().max(5).optional(), method: z.string().max(40).optional(), note: z.string().max(300).optional(), idem_key: z.string().max(120).optional() });
const Note = z.object({ note: z.string().max(300).optional(), open: z.boolean().optional(), channel: z.enum(["whatsapp", "email"]).optional() });

payments.post(
  "/api/payments/:id/:action",
  requireAuth,
  ownerOnly,
  json,
  h(async (req, res) => {
    const w = ws(req);
    const id = req.params.id as string;
    const a = actor(req);
    try {
      switch (req.params.action) {
        case "payment":
          P.recordOwnerPayment(w, id, { ...Entry.parse(req.body), actor: a });
          break;
        case "refund":
          P.refund(w, id, { ...Entry.parse(req.body), actor: a });
          break;
        case "credit":
          P.credit(w, id, { ...Entry.parse(req.body), actor: a });
          break;
        case "write-off":
          P.writeOff(w, id, { ...Entry.parse(req.body), actor: a });
          break;
        case "cancel":
          P.cancelRequest(w, id, a, Note.parse(req.body ?? {}).note ?? "");
          break;
        case "dispute":
          P.setDispute(w, id, Note.parse(req.body ?? {}).open !== false, a, Note.parse(req.body ?? {}).note ?? "");
          break;
        case "dismiss-claim":
          P.dismissClaim(w, id, a, Note.parse(req.body ?? {}).note ?? "");
          break;
        case "link":
          await P.ensurePaymentLink(w, id, a);
          break;
        case "remind": {
          const r = await P.prepareReminder(w, id, { channel: Note.parse(req.body ?? {}).channel, actor: a });
          if (r.state === "blocked") return res.status(409).json({ error: wsText(w, "payErr.blocked"), reason: r.reason, code: "blocked" });
          break;
        }
        default:
          return res.status(404).json({ error: "not found" });
      }
      res.json({ request: P.view(w, id), history: P.history(w, id) });
    } catch (e) {
      if (e instanceof P.PaymentError) return fail(res, e, w);
      if (req.params.action === "link") return res.status(502).json({ error: (e as Error).message, request: P.view(w, id) });
      throw e;
    }
  })
);

/** The mock provider's webhook. Signature over the raw body; the same event twice changes nothing. */
payments.post("/api/pay-hooks/mock", express.raw({ type: "*/*", limit: "64kb" }), (req, res) => {
  // Test provider only: never answers in production, even if the secret is set by mistake.
  if (!process.env.BIZ_PAY_MOCK_SECRET || process.env.NODE_ENV === "production") return res.status(404).json({ error: "not found" });
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  if (!P.verifyMock(raw, req.get("x-mock-signature") ?? undefined)) return res.status(401).json({ error: "bad signature" });
  let ev: P.ProviderEvent;
  try {
    ev = JSON.parse(raw) as P.ProviderEvent;
  } catch {
    return res.status(400).json({ error: "bad json" });
  }
  // 7D.17-N10: applied only for a business whose own mock connection is active and allows updates.
  P.bizPayProvider();
  const conn = typeof ev?.account === "string" ? C.activeConnection(ev.account) : undefined;
  if (!conn || conn.provider !== "mock" || !(JSON.parse(conn.granted) as string[]).includes("updates")) return res.status(422).json({ state: "rejected", reason: "this business has no active mock provider connection that allows updates" });
  const r = P.ingestEvent("mock", ev);
  // Answered 200 for anything handled (applied, duplicate, parked, ignored) so the provider stops
  // retrying; a refused event is 422 and stays in biz_pay_events with why.
  res.status(r.state === "rejected" ? 422 : 200).json(r);
});

/**
 * 7D.17-N10: a provider update for ONE business connection: signed with that connection's own secret, for the
 * account the business connected, while the connection is active. Event ids are kept per connection, so two
 * businesses at the same provider can never collide (or be taken for a duplicate of each other).
 */
payments.post("/api/pay-hooks/c/:conn", express.raw({ type: "*/*", limit: "64kb" }), (req, res) => {
  P.bizPayProvider();
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  let ev: P.ProviderEvent;
  try {
    ev = JSON.parse(raw) as P.ProviderEvent;
  } catch {
    return res.status(400).json({ error: "bad json" });
  }
  const v = C.verifyConnectionHook(req.params.conn as string, raw, req.get("x-pay-signature") ?? undefined, String(ev?.account ?? ""));
  if (!v.ok) return res.status(v.status).json({ state: "rejected", reason: v.reason });
  const r = P.ingestEvent(v.conn.provider, { ...ev, id: `${v.conn.id}/${String(ev.id ?? "")}`, account: v.conn.workspace_id });
  res.status(r.state === "rejected" ? 422 : 200).json(r);
});
