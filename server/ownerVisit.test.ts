/**
 * What an owner meets in the first evening, from the log of a real visit (23 Dec 2026):
 * - registered on the computer, pressed the link in the mail on the phone: the computer was signed out in the middle of
 *   the building, a new password was asked for, the business's phone line was dropped and all its routines stopped;
 * - wrote the page, pressed "view the page", and got "not found".
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb, db, now } from "./db";

setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { sentMail } = await import("./mailer");
const { sha256 } = await import("./auth");

let server: Server, base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

/** One browser: its own cookies, and it does not follow a redirect by itself. */
function browser(lang = "he") {
  let cookie = "";
  return async (path: string, o: { method?: string; body?: unknown } = {}) => {
    const r = await fetch(base + path, {
      method: o.method ?? (o.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", "accept-language": lang, ...(cookie ? { cookie } : {}) },
      body: o.body ? JSON.stringify(o.body) : undefined,
      redirect: "manual",
    });
    const set = r.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await r.text();
    return { status: r.status, to: r.headers.get("location") ?? "", text, json: (() => { try { return JSON.parse(text); } catch { return null; } })(), cache: r.headers.get("cache-control") ?? "" };
  };
}
const PASS = "blue-kettle-river-7";
let n = 0;
/** A new business on "the computer", with a line and a routine, and the link that came by mail. */
async function open(o: { name?: string; business?: string } = {}) {
  const email = `owner${++n}@visit.test`, mac = browser();
  expect((await mac("/api/auth/register", { body: { name: o.name ?? "נועה", email, password: PASS, workspaceName: o.business ?? "קרמיקה עם נועה" } })).status).toBe(200);
  const { user, workspace } = (await mac("/api/me")).json as { user: { id: string }; workspace: { id: string } };
  db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,?)").run(`+97250000000${n}`, workspace.id, now());
  db().prepare("UPDATE workspaces SET owner_whatsapp = ? WHERE id = ?").run(`+97250000000${n}`, workspace.id);
  await new Promise((r) => setTimeout(r, 20));
  const mail = sentMail.find((m) => m.to === email && m.text.includes("/api/auth/verify/"))!;
  const link = mail.text.match(/\/api\/auth\/verify\/[\w-]+/)![0];
  // The team that is built for every business, and one of its routines at work.
  db().prepare("INSERT INTO agents (id, workspace_id, name, public_token, created_at) VALUES (?,?,?,?,?)").run(`a${n}`, workspace.id, "מאיה", `tok-${n}`, now());
  db().prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, next_run_at, created_at) VALUES (?,?,?,?,?,?,?,?)").run(`r${n}`, workspace.id, `a${n}`, "סיכום יומי", "x", 1440, now() + 9e6, now());
  const routine = ((id) => () => Boolean((db().prepare("SELECT enabled AS e FROM routines WHERE id = ?").get(id) as { e: number }).e))(`r${n}`);
  const line = () => (db().prepare("SELECT owner_whatsapp AS w FROM workspaces WHERE id = ?").get(workspace.id) as { w: string }).w;
  const verified = () => Boolean((db().prepare("SELECT email_verified AS v FROM users WHERE id = ?").get(user.id) as { v: number }).v);
  return { email, mac, link, mail, user: user.id, ws: workspace.id, line, verified, routine };
}

describe("the link in the mail, pressed on the phone while the computer is still building", () => {
  it("asks whose registration it is, by the names that were given", async () => {
    const o = await open({ name: "נועה <b>לוי</b> www.evil.example", business: "קרמיקה & עוד" });
    const page = await browser()(o.link);
    expect(page.status).toBe(200);
    expect(page.text).toContain("קרמיקה &amp; עוד");
    expect(page.text).toContain(o.email);
    expect(page.text).toContain("נועה");
    expect(page.text).not.toMatch(/<b>לוי|evil\.example/); // what a stranger typed is neither markup nor an address
    expect(page.text).toMatch(/who=mine/);
    expect(page.text).toMatch(/who=not/);
    expect(o.verified()).toBe(false); // looking changes nothing (mail scanners open every link)
  });

  it("'it was me': the address is verified, and nothing stops: not the computer, the password, the line or the routines", async () => {
    const o = await open(), phone = browser();
    const r = await phone(`${o.link}?who=mine`, { method: "POST" });
    expect(r.status).toBe(303);
    expect(r.to).not.toMatch(/reset|login|settings/);
    expect(o.verified()).toBe(true);
    expect((await o.mac("/api/me")).json.user.emailVerified).toBe(true); // still signed in
    expect([/^\+972/.test(o.line()), o.routine()]).toEqual([true, true]);
    expect((await browser()("/api/auth/login", { body: { email: o.email, password: PASS } })).status).toBe(200);
    // The phone is told so, is not signed in by it, and pressing the link once more says the same.
    const told = await phone(r.to);
    expect(told.text).toContain("המייל אומת");
    expect((await phone("/api/me")).json.user).toBeNull();
    expect((await browser()(o.link)).text).toContain("המייל אומת");
  });

  it("'it wasn't me': whoever registered is out, nothing of theirs acts, and the address is not called proven", async () => {
    const o = await open(), phone = browser();
    const r = await phone(`${o.link}?who=not`, { method: "POST" });
    expect(r.status).toBe(303);
    expect((await o.mac("/api/me")).json.user).toBeNull();
    expect((await browser()("/api/auth/login", { body: { email: o.email, password: PASS } })).status).toBe(401);
    expect([o.line(), o.routine()]).toEqual(["", false]);
    expect(o.verified()).toBe(false);
    const told = await phone(r.to);
    expect(told.text).toContain("נותק");
    expect(told.text).toContain("/forgot"); // the way to use the account themselves
  });

  it("in the account's own browser one press is enough, as before", async () => {
    const o = await open();
    const page = await o.mac(o.link);
    expect(page.text).not.toMatch(/who=/);
    const r = await o.mac(o.link, { method: "POST" });
    expect(r.to).toBe("/dashboard?verified=1");
    expect(o.verified()).toBe(true);
    expect(o.line()).toMatch(/^\+972/);
  });

  it("says plainly when the link is old or broken, and shows no button that can't work", async () => {
    const o = await open(), token = o.link.split("/").pop()!;
    db().prepare("UPDATE email_verify SET expires_at = ? WHERE token_hash = ?").run(now() - 1, sha256(token));
    const old = await browser()(o.link);
    expect(old.text).toContain("הקישור כבר לא בתוקף");
    expect(old.text).not.toContain("<form");
    const bad = await browser()(`${o.link}x`);
    expect(bad.text).toContain("הקישור לא שלם");
    expect(bad.text).not.toContain("<form");
    // A press on it anyway (the page was open since before) comes back to the same words.
    const r = await browser()(`${o.link}?who=mine`, { method: "POST" });
    expect([r.status, o.verified()]).toEqual([303, false]);
    expect((await browser()(r.to)).text).toContain("הקישור כבר לא בתוקף");
  });

  it("the mail itself says it can be opened anywhere, and what to do if it wasn't them", async () => {
    const o = await open();
    expect(o.mail.text).toMatch(/מכל מכשיר/);
    expect(o.mail.text).toMatch(/לא נרשמת/);
  });
});

describe("a new password", () => {
  const ask = async (email: string) => {
    await browser()("/api/auth/forgot", { body: { email } });
    await new Promise((r) => setTimeout(r, 20));
    return sentMail.filter((m) => m.to === email && m.text.includes("/reset/")).at(-1)!.text.match(/\/reset\/([\w-]+)/)![1];
  };
  it("the page knows whose it is before anything is typed, so the browser saves it under the right name", async () => {
    const o = await open(), token = await ask(o.email), any = browser();
    const r = await any(`/api/auth/reset/${token}`);
    expect([r.status, r.json.email]).toEqual([200, o.email]);
    expect(r.cache).toMatch(/no-store/);
    expect((await any("/api/auth/reset", { body: { token, password: "sea-glass-orchard-3" } })).status).toBe(200);
    expect((await any(`/api/auth/reset/${token}`)).status).toBe(400); // used: said at once
    expect((await any("/api/auth/reset/nothing-like-this")).status).toBe(400);
  });
});

describe("the page's address", () => {
  const put = (b: ReturnType<typeof browser>, enabled: boolean, slug: string) => b("/api/site", { method: "PUT", body: { enabled, slug } });
  const seen = async (b: ReturnType<typeof browser>, slug: string) => (await b(`/api/public/site/${slug}`)).json?.business ?? null;

  it("a link that was already given out still leads to the page after the address was changed", async () => {
    const o = await open(), visitor = browser();
    const first = (await o.mac("/api/site")).json.slug as string;
    expect((await put(o.mac, true, first)).status).toBe(200);
    expect((await put(o.mac, true, "noa-one")).json.slug).toBe("noa-one");
    expect((await put(o.mac, true, "noa-two")).json.slug).toBe("noa-two");
    for (const s of [first, "noa-one", "noa-two", "NOA-TWO"]) expect(await seen(visitor, s)).toBe("קרמיקה עם נועה");
    // The page says itself which address is the right one.
    const { pageFor, siteBase } = await import("./modules/seo");
    expect(siteBase(pageFor("beesness.ai", "/p/noa-one")!.ws)).toMatch(/\/p\/noa-two$/);
    // Back to an earlier one: it is the address again, and the later ones still lead there.
    expect((await put(o.mac, true, first)).json.slug).toBe(first);
    for (const s of [first, "noa-one", "noa-two"]) expect(await seen(visitor, s)).toBe("קרמיקה עם נועה");
  });

  it("no other business gets an address that leads to this one, and switching the page off closes them all", async () => {
    const o = await open(), other = await open({ business: "עסק אחר" }), visitor = browser();
    await put(o.mac, true, "tslil-a");
    await put(o.mac, true, "tslil-b");
    for (const s of ["tslil-a", "tslil-b"]) expect((await put(other.mac, true, s)).status).toBe(409);
    await put(o.mac, false, "tslil-b");
    for (const s of ["tslil-a", "tslil-b"]) {
      expect(await seen(visitor, s)).toBeNull();
      // Its own people still see the draft, by any of its links.
      expect(await seen(o.mac, s)).toBe("קרמיקה עם נועה");
      expect(await seen(other.mac, s)).toBeNull();
    }
  });
});
