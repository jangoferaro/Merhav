import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { connectInvoicing, invoicingStatus, issueDocument, recentDocuments, setInvoicingFetch } from "./modules/invoicing";
import { buildTools } from "./modules/tools";
import { addonCatalog } from "./modules/addons";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('m','מספרה','he','business',0), ('i','סטודיו','he','business',0), ('x','בלי','he','free',0), ('t','Trattoria','it','business',0)").run();

type Call = { url: string; method: string; body: Record<string, unknown> | null; auth: string };
let calls: Call[] = [];
setInvoicingFetch((async (url: string, init: RequestInit = {}) => {
  const body = init.body ? JSON.parse(String(init.body)) : null;
  const c = { url, method: init.method ?? "GET", body, auth: String((init.headers as Record<string, string>)?.Authorization ?? "") };
  calls.push(c);
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
  if (url.endsWith("/oauth/token")) return body?.client_secret === "good-secret" ? json({ accessToken: "tok-1" }) : json({}, 401);
  if (url.endsWith("/account/token")) return json({}, 404);
  if (url.endsWith("/businesses/me")) return json({ name: "מספרת דנה" });
  if (url.endsWith("/documents")) return json({ id: "doc-9", number: 10042, url: { he: "https://morning.example/doc-9.pdf" } });
  if (url.endsWith("/app/info")) return c.auth === "Bearer API3-good-token" ? json({ status: true, company_name: "סטודיו גב" }) : json({ status: false, reason: "bad_token" }, 401);
  if (url.endsWith("/doc/create")) return json({ status: true, docnum: 7, doc_url: "https://icount.example/7" });
  return json({}, 404);
}) as typeof fetch);

describe("receipts in the business's own system", () => {
  it("refuses a key that doesn't work, and saves one that does, sealed", async () => {
    await expect(connectInvoicing("m", { provider: "morning", id: "key-id", secret: "wrong", kind: "invrec" })).rejects.toThrow();
    expect(invoicingStatus("m").connected).toBe(false);
    const s = await connectInvoicing("m", { provider: "morning", id: "key-id", secret: "good-secret", kind: "invrec" });
    expect(s).toMatchObject({ connected: true, provider: "morning", label: "מספרת דנה" });
    const stored = (db().prepare("SELECT creds FROM invoice_accounts WHERE workspace_id = 'm'").get() as { creds: string }).creds;
    expect(stored).not.toContain("good-secret");
  });

  it("issues a Morning invoice-receipt, VAT included, e-mailed to the customer", async () => {
    calls = [];
    const d = await issueDocument("m", { client: { name: "דנה כהן", email: "dana@example.com" }, items: [{ description: "תספורת", quantity: 1, price: 250 }], payment: "bit" });
    expect(d).toMatchObject({ number: "10042", url: "https://morning.example/doc-9.pdf", total: 250, kind: "invrec" });
    const sent = calls.find((c) => c.url.endsWith("/documents"))!;
    expect(sent.auth).toBe("Bearer tok-1");
    expect(sent.body).toMatchObject({ type: 320, currency: "ILS", client: { name: "דנה כהן", emails: ["dana@example.com"] } });
    expect((sent.body!.income as { vatType: number }[])[0].vatType).toBe(1);
    expect((sent.body!.payment as { type: number; price: number }[])[0]).toMatchObject({ type: 10, price: 250 });
    expect(recentDocuments("m")[0].client).toBe("דנה כהן");
  });

  it("issues an iCount receipt with the payment block iCount expects", async () => {
    await connectInvoicing("i", { provider: "icount", token: "API3-good-token", kind: "receipt" });
    calls = [];
    const d = await issueDocument("i", { client: { name: "יוסי" }, items: [{ description: "שיעור", quantity: 2, price: 80 }], payment: "cash" });
    expect(d).toMatchObject({ number: "7", total: 160, kind: "receipt" });
    const sent = calls.find((c) => c.url.endsWith("/doc/create"))!;
    expect(sent.body).toMatchObject({ doctype: "receipt", client_name: "יוסי", cash: { sum: "160.00" } });
    expect(sent.body!.send_email).toBeUndefined();
  });

  it("gives the owner's team the tool, never a customer conversation", () => {
    const names = (ts: { name: string }[]) => ts.map((t) => t.name);
    expect(names(buildTools("m", ["approvals"], "agent", undefined, true))).toContain("issue_receipt");
    // Staff and API keys asking the team: no tax documents.
    expect(names(buildTools("m", ["approvals"], "agent"))).not.toContain("issue_receipt");
    expect(names(buildTools("m", ["approvals", "invoices"], "agent", { conversationId: "c1" }))).not.toContain("issue_receipt");
    expect(names(buildTools("x", ["invoices"], "agent"))).not.toContain("issue_receipt");
  });

  it("isn't sold in Italy, where invoices go through SdI", () => {
    expect(addonCatalog("t").addons.map((a) => a.key)).not.toContain("invoices");
    expect(addonCatalog("m").addons.map((a) => a.key)).toContain("invoices");
  });
});
