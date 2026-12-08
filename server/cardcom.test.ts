import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { cancel, chargeAmount, checkout, confirm, dueBilling, setCardcomFetch, subscription } from "./modules/cardcom";
import { workspacePlan } from "./plans";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, legal_name) VALUES ('w','סטודיו רון','he',0,'רון בע\"מ')").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','ron@example.com','רון','x',0)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('w','u','owner')").run();
Object.assign(ENV, { publicUrl: "https://beesness.ai" });
process.env.CARDCOM_TERMINAL = "1000";
process.env.CARDCOM_API_NAME = "test";

type Call = { path: string; body: Record<string, any> };
let calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({});
setCardcomFetch((async (url: string, init: RequestInit) => {
  const c = { path: url.replace("https://secure.cardcom.solutions/api/v11", ""), body: JSON.parse(String(init.body)) };
  calls.push(c);
  return new Response(JSON.stringify(reply(c)));
}) as typeof fetch);

describe("Cardcom subscriptions", () => {
  it("charges the plan's final price (VAT included) on a Cardcom page that keeps a token and issues an invoice", async () => {
    expect(chargeAmount("pro")).toBe(399);
    reply = () => ({ ResponseCode: 0, LowProfileId: "lp-1", Url: "https://secure.cardcom.solutions/pay/lp-1" });
    expect(await checkout("w", "pro")).toBe("https://secure.cardcom.solutions/pay/lp-1");
    const b = calls[0].body;
    expect(calls[0].path).toBe("/LowProfile/Create");
    expect(b).toMatchObject({ TerminalNumber: 1000, ApiName: "test", Operation: "ChargeAndCreateToken", Amount: 399, ISOCoinId: 1, WebHookUrl: "https://beesness.ai/hooks/cardcom" });
    expect(b.ReturnValue).toMatch(/^w:pro:/);
    expect(b.Document).toMatchObject({ Name: 'רון בע"מ', Email: "ron@example.com", IsSendByEmail: true });
    expect(b.Document.Products[0]).toMatchObject({ UnitCost: 399, Quantity: 1 });
  });

  it("switches the plan on only after Cardcom confirms the deal, once", async () => {
    calls = [];
    const ret = (db().prepare("SELECT 1 FROM billing_checkouts WHERE lp_id='lp-1'").get() as object) && `w:pro:${"x"}`;
    void ret;
    // A deal for another amount is not accepted.
    reply = () => ({ ResponseCode: 0, ReturnValue: "w:pro:abc", TranzactionInfo: { ResponseCode: 0, Amount: 1, TranzactionId: 9 } });
    expect(await confirm("lp-1")).toBe(false);
    expect(workspacePlan("w").plan).not.toBe("pro");
    reply = () => ({ ResponseCode: 0, ReturnValue: "w:pro:abc", TokenInfo: { Token: "tok-1", CardYear: 2029, CardMonth: 7 }, TranzactionInfo: { ResponseCode: 0, Amount: 399, TranzactionId: 10, Last4CardDigitsString: "4242" } });
    expect(await confirm("lp-1")).toBe(true);
    expect(calls.at(-1)).toMatchObject({ path: "/LowProfile/GetLpResult", body: { LowProfileId: "lp-1" } });
    expect(workspacePlan("w").plan).toBe("pro");
    expect(subscription("w")).toMatchObject({ token: "tok-1", last4: "4242", status: "active" });
    const n = calls.length;
    expect(await confirm("lp-1")).toBe(true);
    expect(calls.length).toBe(n); // already paid: Cardcom is not asked again
  });

  it("renews every month by token, and after three declines moves the business to Free", async () => {
    const end = subscription("w")!.period_end;
    reply = (c) => (c.path === "/Transactions/Transaction" ? { ResponseCode: 0, TranzactionId: 11 } : {});
    expect(await dueBilling(end + 1000)).toBe(1);
    const tx = calls.at(-1)!;
    expect(tx.body).toMatchObject({ Token: "tok-1", CardExpirationMMYY: "0729", Amount: 399 });
    expect(tx.body.ExternalUniqTranId).toBe(`w-${end}-0`);
    expect(subscription("w")!.period_end).toBeGreaterThan(end + 27 * 864e5);
    // Declined three days in a row.
    const end2 = subscription("w")!.period_end;
    reply = () => ({ ResponseCode: 5001, Description: "declined" });
    await dueBilling(end2 + 1000);
    expect(subscription("w")).toMatchObject({ status: "past_due", failures: 1 });
    await dueBilling(end2 + 1000); // too soon: no retry
    expect(subscription("w")!.failures).toBe(1);
    await dueBilling(end2 + 1000 + 864e5 + 1);
    await dueBilling(end2 + 1000 + 2 * 864e5 + 2);
    expect(subscription("w")).toBeNull();
    expect(workspacePlan("w").plan).toBe("free");
  });

  it("a cancelled plan stays until the end of the paid month", async () => {
    db().prepare("INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, created_at) VALUES ('w','starter','t',1,2030,'1111',175.82,'active',?,0)").run(Date.now() + 864e5);
    db().prepare("UPDATE workspaces SET plan='starter' WHERE id='w'").run();
    cancel("w");
    await dueBilling();
    expect(workspacePlan("w").plan).toBe("starter");
    await dueBilling(Date.now() + 2 * 864e5);
    expect(workspacePlan("w").plan).toBe("free");
  });
});
