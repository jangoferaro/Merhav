/**
 * 7D.13-C2: the template apps' own "payments" tables (he-freelancer "גבייה", it-professional "Pagamenti")
 * brought into the payments ledger: one way (app -> ledger), idempotent (one request per app record, ever),
 * additive (the app's rows are never changed or deleted). Rows marked paid in the app are history, not
 * debts: not imported. Rows changed in the app after the import are reported, never applied silently; a row
 * marked paid in the app while its request is open is reported for the owner to record (nothing is marked
 * paid by the import). Two dummy businesses with different data. Level: code-proof.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { fresh } = await import("../upgrades/tests/setup");
const { installTemplate } = await import("../modules/templates");
const P = await import("../modules/payments");
const { importAppPayments, appPaymentsOutside } = await import("../modules/paymentImport");

const appOf = (ws: string) => (db().prepare("SELECT id FROM apps WHERE workspace_id = ? AND spec LIKE '%\"payments\"%'").get(ws) as { id: string }).id;
let n = 0;
const rec = (ws: string, entity: string, data: Record<string, unknown>) => {
  const id = `r${++n}`;
  db().prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES (?,?,?,?,?,0,0)").run(id, appOf(ws), ws, entity, JSON.stringify(data));
  return id;
};
const setData = (id: string, data: Record<string, unknown>) => db().prepare("UPDATE records SET data = ? WHERE id = ?").run(JSON.stringify(data), id);
const appRows = (ws: string) => JSON.stringify(db().prepare("SELECT * FROM records WHERE workspace_id = ? ORDER BY id").all(ws));
const linked = (ws: string, recordId: string) => P.listRequests(ws).find((r) => r.link_kind === "record" && r.link_id === recordId);

const CASES = [
  {
    ws: "he1", tpl: "he-freelancer", currency: "ILS",
    lead: { full_name: "דנה כהן", phone: "0521234567" }, contact: "0521234567",
    open1: { client: "דנה כהן", project: "לוגו", amount: 1500, due_date: "2026-11-30", status: "חשבונית נשלחה" },
    open2: { client: "מיכל לוי", project: "אתר", amount: 600, status: "באיחור" },
    paid: { client: "יוסי", project: "באנר", amount: 800, status: "שולם" },
    paidStatus: "שולם",
  },
  {
    ws: "it1", tpl: "it-professional", currency: "EUR",
    lead: { full_name: "Giulia Rossi", phone: "3331234567", company: "Rossi Srl" }, contact: "3331234567",
    open1: { client: "Rossi Srl", project: "Consulenza", amount: 420.5, due_date: "2026-12-01", status: "Emessa" },
    open2: { client: "Marco Bianchi", project: "Perizia", amount: 300, status: "In ritardo" },
    paid: { client: "Luca", project: "Pratica", amount: 150, status: "Pagata" },
    paidStatus: "Pagata",
  },
] as const;

beforeEach(() => {
  fresh();
  n = 0;
});

describe.each(CASES)("7D.13-C2 app payments -> ledger ($ws $tpl)", (c) => {
  it("imports the unpaid rows once, linked to their record; paid and broken rows are skipped; the app rows are untouched", () => {
    installTemplate(c.ws, c.tpl);
    rec(c.ws, "leads", c.lead);
    const r1 = rec(c.ws, "payments", c.open1);
    const r2 = rec(c.ws, "payments", c.open2);
    rec(c.ws, "payments", c.paid);
    rec(c.ws, "payments", { client: "", amount: "abc", status: "" });
    const app = appRows(c.ws);

    const res = importAppPayments(c.ws, "owner:u");
    expect(res).toMatchObject({ imported: 2, existing: 0, skipped_paid: 1, invalid: 1, changed_in_app: [], paid_in_app_open_here: [] });
    const a = linked(c.ws, r1)!;
    expect(a).toMatchObject({ customer_name: c.open1.client, customer_contact: c.contact, currency: c.currency, amount_minor: P.toMinor(c.open1.amount), description: c.open1.project, status: "requested" });
    expect(a.due_at).toBe(Date.parse(`${c.open1.due_date}T00:00:00Z`));
    expect(linked(c.ws, r2)!.customer_contact).toBe(""); // no matching contact: imported without one (reported by the summary)
    expect(P.view(c.ws, a.id).paid).toBe(0);
    expect(appRows(c.ws)).toBe(app);
    // The summary counts only what is still outside the ledger.
    const missing = P.periodSummary(c.ws, 0, Date.now() + 864e5).missing.join("\n");
    expect(missing).toMatch(/2 record\(s\) in the app's "payments" table are not in this ledger/);

    // Again: nothing new, nothing changed.
    const ledger = JSON.stringify(P.listRequests(c.ws));
    expect(importAppPayments(c.ws, "owner:u")).toMatchObject({ imported: 0, existing: 2 });
    expect(JSON.stringify(P.listRequests(c.ws))).toBe(ledger);
    expect(appRows(c.ws)).toBe(app);
  });

  it("other data: changed in the app after the import, paid in the app, cancelled in the ledger: reported, never applied or re-created", () => {
    installTemplate(c.ws, c.tpl);
    const r1 = rec(c.ws, "payments", c.open1);
    const r2 = rec(c.ws, "payments", c.open2);
    importAppPayments(c.ws, "owner:u");
    const a1 = linked(c.ws, r1)!;
    const a2 = linked(c.ws, r2)!;
    P.cancelRequest(c.ws, a2.id, "owner", "duplicate");
    setData(r1, { ...c.open1, status: c.paidStatus });
    setData(r2, { ...c.open2, amount: c.open2.amount + 50 });

    const res = importAppPayments(c.ws, "owner:u");
    expect(res.imported).toBe(0);
    expect(res.paid_in_app_open_here).toEqual([a1.id]);
    expect(res.changed_in_app).toEqual([a2.id]);
    expect(P.view(c.ws, a1.id).paid).toBe(0); // the owner records it; the import never does
    expect(P.getRequest(c.ws, a2.id)).toMatchObject({ amount_minor: P.toMinor(c.open2.amount), cancelled: 1 });
    expect(P.listRequests(c.ws)).toHaveLength(2);
  });

  it("one business only: the other business's app rows and ledger are not read or touched", () => {
    installTemplate(c.ws, c.tpl);
    rec(c.ws, "payments", c.open1);
    const other = c.ws === "he1" ? "it1" : "he1";
    importAppPayments(other, "owner:u");
    expect(P.listRequests(other)).toHaveLength(0);
    expect(P.listRequests(c.ws)).toHaveLength(0);
  });
});

describe("7D.13-C2 the payments screen's import count", () => {
  it.each(CASES)("$ws: counts the unpaid rows not yet imported; 0 after the import", (c) => {
    installTemplate(c.ws, c.tpl);
    rec(c.ws, "payments", c.open1);
    rec(c.ws, "payments", c.paid);
    expect(appPaymentsOutside(c.ws)).toBe(1);
    importAppPayments(c.ws, "owner:u");
    expect(appPaymentsOutside(c.ws)).toBe(0);
  });
});
