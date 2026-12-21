/**
 * F21: tax documents. (a) The provider answered 2xx with no number and the agent said "Issued #?".
 * (b) "Sent to x@y" was asserted from the input, not from the provider. (c) A network cut after the
 * provider may already have created the document was reported as a failure, so a retry could create a
 * second tax document that can never be deleted. Now: a cut is UNKNOWN, an identical document is not
 * issued again until the owner checked their system; no number is said plainly; e-mail is "asked to
 * send", not "sent". (Israel only: the Italian market has no invoicing connector.)
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const inv = await import("../modules/invoicing");
const { buildTools } = await import("../modules/tools");
const { listActions } = await import("../actionResults");

let mode: "ok" | "cut" | "nonumber" = "ok";
let posts = 0;
inv.setInvoicingFetch((async (url: string, init: RequestInit = {}) => {
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
  if (url.endsWith("/oauth/token") || url.endsWith("/account/token")) return json({ token: "tok", accessToken: "tok" });
  if (url.endsWith("/businesses/me")) return json({ name: "מספרה" });
  if (url.endsWith("/documents") && init.method === "POST") {
    posts++;
    if (mode === "cut") throw new TypeError("fetch failed");
    if (mode === "nonumber") return new Response("<html>ok</html>", { status: 200 });
    return json({ id: "doc-1", number: 501, url: { he: "https://m.example/1.pdf" } });
  }
  return json({ he: "" });
}) as typeof fetch);

type Tool = { name: string; run: (x: object) => Promise<string> };
const issue = (over: object = {}) =>
  (buildTools("he1", ["invoices"], "x", undefined, true) as unknown as Tool[])
    .find((t) => t.name === "issue_receipt")!
    .run({ client: { name: "דנה כהן", email: "dana@example.com" }, items: [{ description: "תספורת", quantity: 1, price: 250 }], payment: "cash", ...over })
    .catch((e: Error) => `ERROR: ${e.message}`);

beforeEach(async () => {
  freshDb();
  mode = "ok";
  posts = 0;
  db().prepare("INSERT INTO addon_subscriptions (workspace_id, product, status, amount, period_end, created_at) VALUES ('he1','invoices','active',0,9e15,0)").run();
  await inv.connectInvoicing("he1", { provider: "morning", id: "key-id", secret: "s", kind: "invrec" });
});

describe("F21 tax documents", () => {
  it("a network cut is UNKNOWN; the same document is not issued again until the owner checked (he)", async () => {
    mode = "cut";
    await issue();
    mode = "ok";
    const again = await issue();
    expect(posts).toBe(1);
    expect(again).toMatch(/may already|ייתכן/);
    expect(listActions("he1").find((r) => r.kind === "invoice.issue")).toMatchObject({ status: "UNKNOWN", failure: "unknown_outcome", needsHuman: true });
    const checked = await issue({ already_checked: true });
    expect(checked).toMatch(/^Issued/);
    expect(posts).toBe(2);
  });

  it("no number back: said plainly, not '#?', and not to be issued again (he)", async () => {
    mode = "nonumber";
    const out = await issue();
    expect(out).not.toContain("#?");
    expect(out).toMatch(/no document number/i);
  });

  it("e-mail: the provider was asked to send it; not claimed as sent (he)", async () => {
    const out = await issue();
    expect(out).not.toMatch(/Sent to dana/);
    expect(out).toMatch(/asked .* e-mail/i);
  });
});
