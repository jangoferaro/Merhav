/** The site as a folder its owner takes along: who may have it, what is in it, and that nothing in it leads back to us. */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";

setDb(openDb(":memory:"));
process.env.SITE_WORKSHOP = "paying";
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { ENV } = await import("./env");
const { sentMail } = await import("./mailer");
const { exampleOf, exampleFile } = await import("./modules/atelier/examples");
const { asleep, filesOwned, keepPicture, livePage, newPage, savePage } = await import("./modules/atelier/store");
const { filesOf, giveFiles, siteFilesView } = await import("./modules/siteFiles");
const { fits } = await import("./modules/planFit");
const { zip } = await import("./zip");
const fs = await import("node:fs");

let server: Server, base = "";
const admins = [...ENV.adminEmails];
beforeAll(async () => {
  ENV.adminEmails.splice(0, ENV.adminEmails.length, "us@visit.test");
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  delete process.env.SITE_WORKSHOP;
  ENV.adminEmails.splice(0, ENV.adminEmails.length, ...admins);
  server.close();
});
let n = 0;
function business(market: "he" | "it") {
  const o = createUserWithWorkspace(`f${++n}@visit.test`, "Noa", "blue-kettle-river-7", "Studio 1", market, { verified: true });
  const e = exampleOf("he", "classic")!;
  db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ phone: market === "he" ? "050-1234567" : "+39 333 1234567", services: e.facts.services, address: e.facts.address, hours: e.facts.hours }), o.workspaceId);
  const p = newPage(o.workspaceId);
  for (const x of e.pictures) keepPicture(p, { ...x, mime: "image/webp" }, fs.readFileSync(exampleFile("he", "classic", `${x.name}.webp`)!));
  savePage(p.id, { files: { ...e.files, body: `${e.files.body}<a href="{{book}}">.</a><a href="{{chat}}">.</a>` }, facts: { services: e.facts.services }, status: "live" });
  db().prepare("UPDATE site_pages SET trial = 1 WHERE id = ?").run(p.id);
  let cookie = "";
  startSession({ cookie: (name: string, token: string) => void (cookie = `${name}=${token}`) } as never, o.userId, o.workspaceId);
  const go = (path: string, body?: unknown) => fetch(base + path, { method: body ? "POST" : "GET", headers: { cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { ...o, go };
}
const plan = (ws: string, p: string) => db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = 1 WHERE id = ?").run(p, ws);

describe("the site as files", () => {
  for (const market of ["he", "it"] as const)
    it(`is asked for once, opened by us, and then theirs without a plan (${market})`, async () => {
      const b = business(market), w = b.workspaceId;
      plan(w, "free");
      expect(asleep(livePage(w)!)).toBe(true);
      expect((await b.go("/api/plan/site-files")).status).toBe(403);
      const before = sentMail.length;
      for (let i = 0; i < 2; i++) expect(((await (await b.go("/api/plan/site-files/ask", {})).json()) as { files: { state: string } }).files.state).toBe("asked");
      expect(sentMail.slice(before).map((m) => m.to)).toEqual(["us@visit.test"]);
      expect((await b.go("/api/plan/site-files")).status).toBe(403);
      await giveFiles(w, true);
      await giveFiles(w, true);
      expect(sentMail.slice(before)).toHaveLength(2);
      expect(siteFilesView(w)?.state).toBe("yours");
      // It is online here too, plan or not.
      expect(asleep(livePage(w)!)).toBe(false);
      const r = await b.go("/api/plan/site-files");
      expect([r.status, r.headers.get("content-type")]).toEqual([200, "application/zip"]);
      expect(Buffer.from(await r.arrayBuffer()).subarray(0, 4).toString("latin1")).toBe("PK\x03\x04");
      await giveFiles(w, false);
      expect((await b.go("/api/plan/site-files")).status).toBe(403);
    });
  it("is the owner's to ask for and to download, and only the platform's people open it", async () => {
    const b = business("he"), w = b.workspaceId, enter = (userId: string, ws: string) => {
      let cookie = "";
      startSession({ cookie: (name: string, token: string) => void (cookie = `${name}=${token}`) } as never, userId, ws);
      return (path: string, method = "GET", body?: unknown) => fetch(base + path, { method, headers: { cookie, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    };
    const staff = createUserWithWorkspace("staff@visit.test", "Dan", "blue-kettle-river-7", "Other", "he", { verified: true });
    db().prepare("INSERT INTO members (user_id, workspace_id, role) VALUES (?,?,'member')").run(staff.userId, w);
    const us = createUserWithWorkspace("us@visit.test", "Us", "blue-kettle-river-7", "Platform", "he", { verified: true });
    const open = (who: { userId: string; workspaceId: string }) => enter(who.userId, who.workspaceId)(`/api/admin/workspaces/${w}`, "PATCH", { site_owned: true });
    expect((await enter(staff.userId, w)("/api/plan/site-files/ask", "POST", {})).status).toBe(403);
    expect((await open(b)).status).toBe(403);
    expect(filesOwned(w)).toBe(false);
    expect((await open(us)).status).toBe(200);
    expect(filesOwned(w)).toBe(true);
    expect((await enter(staff.userId, w)("/api/plan/site-files")).status).toBe(403);
    expect((await b.go("/api/plan/site-files")).status).toBe(200);
    expect(sentMail.at(-1)!.to).toMatch(/^f\d+@visit\.test$/);
    // Somebody whose site is not bought gets nothing of it.
    expect((await enter(staff.userId, staff.workspaceId)("/api/plan/site-files")).status).toBe(403);
  });
  it("holds everything it names, and nothing that leads to us", () => {
    const w = business("he").workspaceId, files = filesOf(livePage(w)!), names = files.map((f) => f.name), html = files[0].data.toString("utf8");
    expect(names[0]).toBe("index.html");
    expect(new Set(names).size).toBe(names.length);
    for (const [, x] of html.matchAll(/(?:src="|url\(["']?)((?:images|fonts)\/[^"')?]+)/g)) expect(names).toContain(x);
    expect(html).not.toMatch(/(?:href|src)="\/|url\(["']?\/|\/page-pictures\/|\/brand-fonts\/|\{\{|href=""/);
    expect(html).not.toContain(ENV.publicUrl || "beesness.ai");
    expect(html).toContain("https://wa.me/972501234567");
    expect(names.some((x) => x.startsWith("fonts/licences/"))).toBe(true);
    expect(files.at(-1)!.data.toString("utf8")).toContain("Studio 1");
  });
  it("is theirs after a year on Business in one stretch, and stays theirs when they leave", () => {
    const w = business("he").workspaceId, since = (days: number) => db().prepare("UPDATE workspaces SET plan_since = ? WHERE id = ?").run(Date.now() - days * 864e5, w);
    plan(w, "business");
    expect(siteFilesView(w)!.gift).toBeGreaterThan(Date.now() + 364 * 864e5);
    since(364);
    expect(filesOwned(w)).toBe(false);
    plan(w, "pro");
    plan(w, "business");
    expect(filesOwned(w)).toBe(false);
    since(366);
    expect(filesOwned(w)).toBe(true);
    plan(w, "free");
    expect(filesOwned(w)).toBe(true);
  });
});
it("a stored folder opens", async () => {
  const dir = fs.mkdtempSync("/tmp/zip-"), { execFileSync } = await import("node:child_process");
  fs.writeFileSync(`${dir}/a.zip`, zip([{ name: "index.html", data: Buffer.from("שלום") }, { name: "images/a.webp", data: Buffer.alloc(70_000, 7) }]));
  const out = execFileSync("python3", ["-I", "-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),z.namelist(),z.read('index.html').decode())", `${dir}/a.zip`]).toString();
  expect(out.trim()).toBe("None ['index.html', 'images/a.webp'] שלום");
  fs.rmSync(dir, { recursive: true });
});
describe("the plan that fits", () => {
  const used = (days: number, replies: number) => {
    const o = createUserWithWorkspace(`u${++n}@visit.test`, "Noa", "blue-kettle-river-7", "Studio 2", "he", { verified: true });
    db().prepare("UPDATE workspaces SET created_at = ?, trial_ends_at = ? WHERE id = ?").run(Date.now() - days * 864e5, Date.now() + 9 * 864e5, o.workspaceId);
    const put = db().prepare("INSERT INTO ai_replies (workspace_id, kind, created_at) VALUES (?, 'agent:chat', ?)");
    for (let i = 0; i < replies; i++) put.run(o.workspaceId, Date.now() - 1000);
    return o.workspaceId;
  };
  it("is the smallest that holds a month at this pace, and nothing is said too early", () => {
    expect(fits(used(3, 50))).toBeNull();
    expect(fits(used(10, 0))).toBeNull();
    expect(fits(used(10, 150))).toBe("starter");
    expect(fits(used(10, 300))).toBe("pro");
    expect(fits(used(10, 800))).toBe("business");
    const w = used(10, 150);
    plan(w, "pro");
    expect(fits(w)).toBeNull();
  });
});

describe("the workshops of the design team, opened to Business", () => {
  const keys = ["STUDIO_REEL", "STUDIO_POSTER", "BRAND_LOGO", "STUDIO_IDEAS"], was = keys.map((k) => process.env[k]);
  afterAll(() => keys.forEach((k, i) => (was[i] === undefined ? delete process.env[k] : (process.env[k] = was[i]))));
  it("work for whoever is on Business and for nobody on a smaller plan or in a trial", async () => {
    const on = [(await import("./modules/reel/job")).filmsOn, (await import("./modules/poster/job")).postersOn, (await import("./modules/logo/job")).logosOn, (await import("./modules/studio/ideas")).ideasOn];
    const w = business("he").workspaceId, trial = createUserWithWorkspace("trial@visit.test", "Noa", "blue-kettle-river-7", "Trial", "he", { verified: true }).workspaceId;
    for (const k of keys) process.env[k] = "business";
    for (const [p, yes] of [["free", false], ["starter", false], ["pro", false], ["business", true]] as const) {
      plan(w, p);
      expect(on.map((f) => f(w)), p).toEqual([yes, yes, yes, yes]);
    }
    expect(on.map((f) => f(trial))).toEqual([false, false, false, false]);
  });
});
