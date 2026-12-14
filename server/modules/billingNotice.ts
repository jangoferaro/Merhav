import { wsText } from "../locale";
import { sendMail } from "../mailer";

/**
 * 7B F26: "your payment failed" / "your plan ended". The e-mail is tried first; when it does not go,
 * the same words go to the owner's WhatsApp, and the outcome is recorded: never silently dropped.
 */
export async function billingNotice(ws: string, email: string | undefined, kind: "failed" | "ended", url: string) {
  const subject = wsText(ws, kind === "failed" ? "billing.failedSubject" : "billing.endedSubject");
  const text = wsText(ws, kind === "failed" ? "billing.failedText" : "billing.endedText", { url });
  const mailed = email ? await sendMail({ to: email, subject, text }).catch((e) => (console.error("billing mail:", (e as Error).message), false)) : false;
  if (mailed) return true;
  const { notifyOwner } = await import("./ownerline");
  const whatsapp = await notifyOwner(ws, `${subject}\n\n${text}`, { recorded: true }).catch(() => false);
  const { recordAction } = await import("../actionResults");
  recordAction({
    workspaceId: ws,
    kind: "billing.notice",
    status: whatsapp ? "PARTIAL_SUCCESS" : "FAILED",
    failure: whatsapp ? "partial" : "not_connected",
    reason: `the "${kind === "failed" ? "payment failed" : "plan ended"}" e-mail did not go${whatsapp ? "; sent on WhatsApp instead" : ", and WhatsApp did not reach the owner either"}`,
    recovery: whatsapp ? "" : "the team contacts the owner; the plan page shows the state",
    delivery: whatsapp ? "accepted" : "none",
    needsHuman: !whatsapp,
    ...(whatsapp ? { proof: { channel: "whatsapp" } } : {}),
    idemKey: `billing:${kind}:${new Date().toISOString().slice(0, 10)}`,
  });
  return whatsapp;
}
