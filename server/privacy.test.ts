import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { db, openDb, setDb } from "./db";
import { createApp } from "./index";
import { normalizePhone } from "../shared/phone";
import { validateRecord, type Entity } from "../shared/appSpec";

setDb(openDb(":memory:"));

describe("phone numbers", () => {
  it.each([
    ["333 123 4567", "it", "+393331234567"],
    ["06 1234 5678", "it", "+390612345678"],
    ["055.123456", "it", "+39055123456"],
    ["0039 333 1234567", "it", "+393331234567"],
    ["+39 333 123 4567", "it", "+393331234567"],
    ["050-123-4567", "he", "+972501234567"],
    ["03-1234567", "he", "+97231234567"],
    ["+44 20 7946 0958", "he", "+442079460958"],
    ["chiamami dopo le 18", "it", "chiamami dopo le 18"],
    ["12", "it", "12"],
  ])("%s (%s) → %s", (raw, locale, out) => expect(normalizePhone(raw, locale)).toBe(out));

  it("are normalised when a record is written, never rejected", () => {
    const e: Entity = { key: "c", name: "C", singular: "C", icon: "", boardField: "", publicForm: true, fields: [{ key: "tel", label: "Tel", type: "phone", required: true, options: [], showInList: true }] };
    expect(validateRecord(e, { tel: "333 1234567" }, { locale: "it" })).toEqual({ ok: true, data: { tel: "+393331234567" } });
    expect(validateRecord(e, { tel: "ext. 12" }, { locale: "it" })).toEqual({ ok: true, data: { tel: "ext. 12" } });
  });
});

describe("privacy and consent", () => {
  let server: Server;
  let base: string;
  let cookie = "";
  const call = async (path: string, opts: { method?: string; body?: unknown; ua?: string } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(opts.ua ? { "user-agent": opts.ua } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  let slug = "";
  let token = "";
  const consents = () => db().prepare("SELECT * FROM consents ORDER BY created_at").all() as Record<string, unknown>[];

  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("/api/auth/register", { body: { name: "Giulia", email: "g@glicine.it", password: "tramonto-verde-42", workspaceName: "B&B Il Glicine", locale: "it" } });
    await call("/api/templates/it-bnb/install", { body: {} });
    const app = (await call("/api/apps")).json[0];
    await call(`/api/apps/${app.id}`, { method: "PATCH", body: { published: true } });
    slug = app.slug;
    token = ((await call("/api/agents")).json as { role: string; public_token: string }[]).find((a) => a.role === "manager")!.public_token;
  });
  afterAll(() => server.close());

  const request = { name: "Anna Bianchi", email: "anna@example.it", phone: "347 765 4321", check_in: "2027-05-10", check_out: "2027-05-12", guests: "2" };

  it("public form shows the privacy line, no marketing box by default, and records no consent", async () => {
    const pub = (await call(`/api/public/apps/${slug}`)).json;
    expect(pub.privacy).toEqual({ controller: "B&B Il Glicine", url: `/privacy/a/${slug}`, marketing_consent: null });
    expect((await call(`/api/public/apps/${slug}/booking_requests`, { body: { ...request, _consent: { marketing: true } } })).status).toBe(200);
    expect(consents()).toHaveLength(0);
    const rec = db().prepare("SELECT data FROM records ORDER BY created_at DESC LIMIT 1").get() as { data: string };
    expect(JSON.parse(rec.data)).not.toHaveProperty("_consent");
    expect(JSON.parse(rec.data).phone).toBe("+393477654321");
  });

  it("owner sets privacy details; the generated notice uses them", async () => {
    const r = await call("/api/workspace", {
      method: "PATCH",
      body: { name: "B&B Il Glicine", business_description: "", legal_name: "Il Glicine di Giulia Rossi", vat_id: "01234567890", address: "Via Roma 1, Siena", privacy_email: "privacy@glicine.it", marketing_consent: true },
    });
    expect(r.status).toBe(200);
    const n = (await call(`/api/public/privacy/app/${slug}`)).json;
    const text = JSON.stringify(n);
    for (const s of ["Il Glicine di Giulia Rossi", "P. IVA / C.F. 01234567890", "Via Roma 1, Siena", "privacy@glicine.it", "Anthropic", "Garante", "da verificare"]) expect(text).toContain(s);
    expect(n.sections).toHaveLength(6);
    expect((await call(`/api/public/privacy/agent/${token}`)).json.business).toBe("Il Glicine di Giulia Rossi");
    expect((await call("/api/public/privacy/app/nope")).status).toBe(404);
  });

  it("with the box on, both answers are stored as proof, with a hashed IP", async () => {
    const pub = (await call(`/api/public/apps/${slug}`)).json;
    expect(pub.privacy.marketing_consent).toContain("Acconsento a ricevere offerte e novità da Il Glicine di Giulia Rossi");
    await call(`/api/public/apps/${slug}/booking_requests`, { body: { ...request, _consent: { marketing: true } }, ua: "TestBrowser/1" });
    await call(`/api/public/apps/${slug}/booking_requests`, { body: request });
    const [yes, no] = consents();
    expect(yes).toMatchObject({ purpose: "marketing", granted: 1, locale: "it", user_agent: "TestBrowser/1", withdrawn_at: null, text: pub.privacy.marketing_consent });
    expect(no).toMatchObject({ granted: 0 });
    expect(yes.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(String(yes.ip_hash)).not.toContain("127.0.0.1");
    expect(yes.record_id).toBeTruthy();
  });

  it("widget gets the privacy link; an external policy wins", async () => {
    expect((await call(`/api/public/agents/${token}`)).json.privacy_url).toBe(`/privacy/w/${token}`);
    await call("/api/workspace", { method: "PATCH", body: { name: "B&B Il Glicine", business_description: "", privacy_url: "https://glicine.it/privacy" } });
    expect((await call(`/api/public/agents/${token}`)).json.privacy_url).toBe("https://glicine.it/privacy");
    expect((await call("/api/workspace", { method: "PATCH", body: { name: "x", business_description: "", privacy_url: "javascript:alert(1)" } })).status).toBe(400);
  });

  it("only owners change privacy details", async () => {
    db().prepare("UPDATE members SET role = 'member'").run();
    const r = await call("/api/workspace", { method: "PATCH", body: { name: "B&B Il Glicine", business_description: "", marketing_consent: false } });
    expect(r.status).toBe(403);
    expect(r.json.error).toBe("Solo il titolare dell'account può modificare questi dati.");
    // The name and description go into every agent's instructions: the owner's alone (unchanged, fine).
    expect((await call("/api/workspace", { method: "PATCH", body: { name: "B&B Il Glicine", business_description: "ok" } })).status).toBe(403);
    const cur = db().prepare("SELECT business_description FROM workspaces LIMIT 1").get() as { business_description: string };
    expect((await call("/api/workspace", { method: "PATCH", body: { name: "B&B Il Glicine", business_description: cur.business_description } })).status).toBe(200);
    db().prepare("UPDATE members SET role = 'owner'").run();
  });
});
