/**
 * 7B cross-checks the per-finding tests don't already cover: a provider timeout (AbortError) on a tax
 * document is UNKNOWN, never FAILED (a retry could double it); a Google 403 is recorded as no
 * permission and needs the owner; tools that act for the owner are never offered in a customer's chat.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const inv = await import("../modules/invoicing");
const google = await import("../modules/google");
const { buildTools } = await import("../modules/tools");
const { listActions } = await import("../actionResults");

beforeEach(() => freshDb());

describe("7B matrix", () => {
  it("timeout on a tax document: UNKNOWN, not issued again by itself (he)", async () => {
    let posts = 0;
    inv.setInvoicingFetch((async (url: string, init: RequestInit = {}) => {
      if (url.endsWith("/documents") && init.method === "POST") {
        posts++;
        const e = new Error("The operation was aborted due to timeout");
        e.name = "AbortError";
        throw e;
      }
      return new Response(JSON.stringify({ token: "tok", name: "x" }), { status: 200 });
    }) as typeof fetch);
    await inv.connectInvoicing("he1", { provider: "morning", id: "k", secret: "s", kind: "invrec" });
    const input = { client: { name: "דנה" }, items: [{ description: "תספורת", quantity: 1, price: 100 }], payment: "cash" as const };
    await expect(inv.issueDocument("he1", input)).rejects.toThrow();
    await expect(inv.issueDocument("he1", input)).rejects.toThrow();
    expect(posts).toBe(1);
    expect(listActions("he1").find((r) => r.kind === "invoice.issue")).toMatchObject({ status: "UNKNOWN" });
  });

  it("Google refuses (403): recorded as no permission, the owner is needed (it)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).includes("oauth2") ? new Response(JSON.stringify({ access_token: "a", expires_in: 3600 })) : new Response("forbidden", { status: 403 }))));
    db().prepare("INSERT INTO google_accounts (workspace_id, email, refresh_token, scopes, created_at) VALUES ('it1','o@x.co',?, 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy', 0)").run(google.seal("r"));
    const s = Date.now() + 864e5;
    db().prepare("INSERT INTO bookings (id, workspace_id, customer_name, starts_at, ends_at, status, created_at) VALUES ('bk1','it1','Anna',?,?,'confirmed',0)").run(s, s + 3600e3);
    await google.syncBookingToGoogle("it1", "bk1").catch(() => {});
    expect(listActions("it1").find((r) => r.kind === "calendar.event")).toMatchObject({ status: "FAILED", failure: "no_permission", needsHuman: true });
    vi.unstubAllGlobals();
  });

  it("owner-only tools are never offered in a customer's chat (he)", () => {
    const names = (buildTools("he1", ["invoices", "approvals", "messaging", "studio"], "x", { verifiedContact: "+972521111111" } as never, false) as unknown as { name: string }[]).map((t) => t.name);
    expect(names).not.toContain("issue_receipt");
    expect(names).not.toContain("decide_pending_message");
  });
});
