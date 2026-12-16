import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { dueGrow, growCancel, growCheckout, growConfirm, growWebhook, israeliMobile, setGrowFetch } from "./modules/grow";
import { subscription } from "./modules/cardcom";
import { workspacePlan } from "./plans";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, legal_name, vat_id) VALUES ('w','סטודיו רון','he',0,'רון בע\"מ','515151515')").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','ron@example.com','רון כהן','x',0)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('w','u','owner')").run();
Object.assign(ENV, { publicUrl: "https://beesness.ai" });
Object.assign(process.env, { GROW_USER_ID: "user1", GROW_PAGE_CODE: "page1", GROW_WEBHOOK_KEY: "hook-key-1" });

type Call = { method: string; form: Record<string, string> };
let calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({ status: 1, err: "", data: "" });
setGrowFetch((async (url: string, init: RequestInit) => {
  const form: Record<string, string> = {};
  (init.body as FormData).forEach((v, k) => (form[k] = String(v)));
  const c = { method: url.split("/").pop()!, form };
  calls.push(c);
  return new Response(JSON.stringify(reply(c)));
}) as typeof fetch);

const paid = { statusCode: "2", sum: "399", transactionId: "777", transactionToken: "tt", asmachta: "123", cardSuffix: "4580", transactionTypeId: "1", paymentType: "1", paymentDate: "8/12/26", fullName: "רון כהן", payerPhone: "0501234567", payerEmail: "ron@example.com" };

describe("Grow billing (direct debit run by Grow)", () => {
  it("normalises Israeli mobiles and refuses a payer without a full name and mobile", async () => {
    expect(israeliMobile("+972 50-123-4567")).toBe("0501234567");
    expect(israeliMobile("03-1234567")).toBe("");
    await expect(growCheckout("w", "pro", { fullName: "רון", phone: "0501234567", email: "" })).rejects.toMatchObject({ key: "billing.payerDetails" });
  });

  it("opens Grow's recurring-payment page for the final price, with the invoice details", async () => {
    reply = () => ({ status: 1, err: "", data: { processId: "5001", processToken: "ptok", url: "https://sandbox.meshulam.co.il/pay/x" } });
    expect(await growCheckout("w", "pro", { fullName: "רון כהן", phone: "050-1234567", email: "ron@example.com" })).toBe("https://sandbox.meshulam.co.il/pay/x");
    const f = calls[0].form;
    expect(calls[0].method).toBe("createPaymentProcess");
    expect(f).toMatchObject({ pageCode: "page1", userId: "user1", sum: "399", "pageField[fullName]": "רון כהן", "pageField[phone]": "0501234567", "pageField[invoiceName]": "רון בע מ", "pageField[invoiceLicenseNumber]": "515151515", notifyUrl: "https://beesness.ai/hooks/grow/notify" });
    expect(f.description).not.toMatch(/[."']/);
  });

  it("turns the plan on only after Grow confirms the payment, then acknowledges it, once", async () => {
    calls = [];
    reply = (c) => (c.method === "getPaymentProcessInfo" ? { status: 1, err: "", data: { transactions: [{ ...paid, sum: "1" }] } } : { status: 1, err: "", data: "" });
    expect(await growConfirm("5001")).toBe(false); // wrong amount
    expect(workspacePlan("w").plan).not.toBe("pro");
    reply = (c) => (c.method === "getPaymentProcessInfo" ? { status: 1, err: "", data: { transactions: [paid] } } : { status: 1, err: "", data: "" });
    expect(await growConfirm("5001", { directDebitId: "9001", processToken: "ptok" })).toBe(true);
    expect(calls.map((c) => c.method)).toContain("approveTransaction");
    expect(calls.find((c) => c.method === "getPaymentProcessInfo")!.form).toMatchObject({ processId: "5001", processToken: "ptok" });
    expect(workspacePlan("w").plan).toBe("pro");
    expect(subscription("w")).toMatchObject({ provider: "grow", ext_id: "9001", last4: "4580", status: "active" });
    const n = calls.length;
    expect(await growConfirm("5001")).toBe(true);
    // Someone posting to the public notify URL without the process's token can't re-point renewals.
    db().prepare("UPDATE subscriptions SET ext_id = '' WHERE workspace_id = 'w'").run();
    await growConfirm("5001", { directDebitId: "6666", processToken: "guess" });
    expect((subscription("w") as { ext_id?: string }).ext_id).toBe("");
    await growConfirm("5001", { directDebitId: "9001", processToken: "ptok" });
    expect((subscription("w") as { ext_id?: string }).ext_id).toBe("9001");
    expect(calls.length).toBe(n);
  });

  it("monthly webhooks: only with our key; success moves the period, failure tells the owner", async () => {
    expect(await growWebhook({ webhookKey: "wrong", directDebitId: "9001", paymentSum: 399 })).toBe("ignored");
    // A charge right after sign-up (a month still paid ahead) is a replay: ignored.
    expect(await growWebhook({ webhookKey: "hook-key-1", directDebitId: "9001", paymentSum: 399 })).toBe("ignored");
    db().prepare("UPDATE subscriptions SET period_end = ? WHERE workspace_id = 'w'").run(Date.now() + 864e5);
    expect(await growWebhook({ webhookKey: "hook-key-1", directDebitId: "9001", paymentSum: 399 })).toBe("renewed");
    expect(subscription("w")!.period_end).toBeGreaterThan(Date.now() + 27 * 864e5);
    expect(await growWebhook({ webhook_key: "hook-key-1", regular_payment_id: "9001", error_message: "פג תוקף" })).toBe("failed");
    expect(subscription("w")).toMatchObject({ status: "past_due", failures: 1 });
  });

  it("an unpaid plan ends a week after its period, with the direct debit stopped", async () => {
    calls = [];
    const end = subscription("w")!.period_end;
    await dueGrow(end + 3 * 864e5);
    expect(workspacePlan("w").plan).toBe("pro");
    await dueGrow(end + 8 * 864e5);
    expect(calls.find((c) => c.method === "updateDirectDebit")!.form).toMatchObject({ changeStatus: "2", transactionId: "777", transactionToken: "tt", asmachta: "123" });
    expect(workspacePlan("w").plan).toBe("free");
  });

  it("cancel stops Grow now and keeps the plan to the end of the month", async () => {
    db().prepare("INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, created_at, provider, ext_id, tx_id, tx_token, asmachta) VALUES ('w','starter','',0,0,'1',169,'active',?,0,'grow','9002','778','t2','124')").run(Date.now() + 864e5);
    db().prepare("UPDATE workspaces SET plan='starter' WHERE id='w'").run();
    calls = [];
    await growCancel("w");
    expect(calls[0].form.changeStatus).toBe("2");
    expect(subscription("w")!.status).toBe("canceled");
    await dueGrow();
    expect(workspacePlan("w").plan).toBe("starter");
    await dueGrow(Date.now() + 2 * 864e5);
    expect(workspacePlan("w").plan).toBe("free");
  });
});
