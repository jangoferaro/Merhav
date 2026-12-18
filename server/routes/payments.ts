/**
 * 7D.13-C: the owner's screen for the business's money, and the (mock) payment provider's webhook.
 * Separate from routes/billing.ts, which is OUR subscription: different paths, tables and secrets.
 *  - /api/payments...: the signed-in OWNER only (staff and API keys get 403): the money is the owner's.
 *  - /api/pay-hooks/mock: a provider event, accepted only with a valid signature (BIZ_PAY_MOCK_SECRET);
 *    without the secret configured the hook does not exist (404).
 */
import express, { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth";
import { h, ownerOnly, ws } from "./util";
import * as P from "../modules/payments";
import { wsText } from "../locale";
import { appPaymentsOutside, importAppPayments } from "../modules/paymentImport";

export const payments = Router();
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
    res.json({ requests: P.listRequests(w), summary: P.periodSummary(w, from, to), provider: Boolean(P.bizPayProvider()), currency: P.defaultCurrency(w), app_payments: appPaymentsOutside(w) });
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
  if (!process.env.BIZ_PAY_MOCK_SECRET) return res.status(404).json({ error: "not found" });
  const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  if (!P.verifyMock(raw, req.get("x-mock-signature") ?? undefined)) return res.status(401).json({ error: "bad signature" });
  let ev: P.ProviderEvent;
  try {
    ev = JSON.parse(raw) as P.ProviderEvent;
  } catch {
    return res.status(400).json({ error: "bad json" });
  }
  const r = P.ingestEvent("mock", ev);
  // Answered 200 for anything handled (applied, duplicate, parked, ignored) so the provider stops
  // retrying; a refused event is 422 and stays in biz_pay_events with why.
  res.status(r.state === "rejected" ? 422 : 200).json(r);
});
