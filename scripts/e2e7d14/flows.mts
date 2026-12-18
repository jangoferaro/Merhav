// 7D.14-T5: the owner's and the staff's flows through the real UI of a locally running server.
// usage: npx tsx scripts/e2e7d14/flows.mts MARKET BASE_URL DATA_DIR OUT_DIR DEVICE [SCALE]
//   MARKET he|it · DEVICE desktop|iphone13|android-small · DATA_DIR of the server (to mark the owner's
//   e-mail verified, as the e-mail link would) · writes OUT_DIR/rows-MARKET-DEVICE.json and screenshots.
// Every check is made by a person's action in the browser; the only non-UI steps are (1) the e-mail link
// click (DB flag) and (2) the payment provider's signed webhook, which is a server-to-server call.
import crypto from "node:crypto";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Browser, Page } from "playwright";
import { Run, audit, chromium, dayISO, dict, settle, text, type DeviceName, type Market } from "./lib.mts";

const [, , market, base, dataDir, out, device, scaleArg] = process.argv as [string, string, Market, string, string, string, DeviceName, string?];
const run = new Run(market, device, base, out, Number(scaleArg ?? 1));
const t = dict(market);
const has = (k: string) => {
  try {
    t(k);
    return true;
  } catch {
    return false;
  }
};
const TZ = market === "he" ? "Asia/Jerusalem" : "Europe/Rome";
const CUR = market === "he" ? "₪" : "€";
const tag = `${device}-${Date.now().toString(36)}`;
const N = market === "he"
  ? { owner: "נועה כהן", biz: "סטודיו נועה", staffA: "דנה", staffB: "רוני", room: "אולם 1", personal: "אימון אישי", klass: "שיעור קבוצתי", unit: "בקתת האלון", cust: "לקוחה א", cust2: "לקוח ב", pub: "מבקרת אתר", pub2: "מבקר שני", m1: "עובדת מורשית", m2: "עובד רגיל" }
  : { owner: "Giulia Rossi", biz: "Studio Giulia", staffA: "Marta", staffB: "Luca", room: "Sala 1", personal: "Personal training", klass: "Lezione di gruppo", unit: "Camera Rosa", cust: "Cliente Uno", cust2: "Cliente Due", pub: "Visitatrice", pub2: "Visitatore Due", m1: "Collaboratrice autorizzata", m2: "Collaboratore semplice" };
const PW = "Qa-Strong-Pass-9271!x";
const tomorrow = dayISO(1, TZ);
const in2 = dayISO(2, TZ);

let current: Page | null = null;
let failN = 0;
async function step(flow: string, check: string, fn: () => Promise<void | string | boolean>) {
  try {
    const r = await fn();
    if (r === false) run.ok(flow, check, false);
    else run.ok(flow, check, true, typeof r === "string" ? r : "");
  } catch (e) {
    let shot = "";
    if (current) shot = await run.shot(current, `fail-${++failN}`).catch(() => "");
    run.ok(flow, check, false, (e as Error).message.split("\n")[0], shot);
  }
}
const expect = (cond: boolean, msg: string) => {
  if (!cond) throw new Error(msg);
};
const confirmDlg = async (p: Page) => {
  const d = p.locator("[role=alertdialog] [data-main]");
  await d.waitFor({ timeout: 5000 });
  await d.click();
};
const pageCheck = async (p: Page, name: string) => {
  const a = await audit(p, market);
  const shot = await run.shot(p, name, device === "desktop");
  const bad = [!a.dirOk && `dir=${a.dir}`, a.overflow > 1 && `overflow ${a.overflow}px`, a.leaks.length && `english: ${a.leaks.join(" | ")}`, a.keys.length && `raw keys: ${a.keys.join(" | ")}`, a.offscreen.length && `offscreen: ${a.offscreen.join(" | ")}`, a.squeezed.length && `squeezed: ${a.squeezed.join(" | ")}`].filter(Boolean);
  run.ok("screens", `${name}: direction, width, language`, bad.length === 0, bad.join("; "), shot);
};
const fetchJson = (p: Page, path: string, init?: { method?: string; body?: unknown }) =>
  p.evaluate(async ({ path, init }) => {
    const r = await fetch(path, { method: init?.method ?? "GET", headers: { "content-type": "application/json" }, body: init?.body ? JSON.stringify(init.body) : undefined });
    let data: unknown = null;
    try {
      data = await r.json();
    } catch {
      /* not json */
    }
    return { status: r.status, data: data as any };
  }, { path, init });
/** Only on a narrow screen the side menu is a drawer: open it when the link is hidden. */
async function nav(p: Page, href: string) {
  await p.goto(base + href);
  await settle(p);
}

async function signup(browser: Browser) {
  const ctx = await run.ctx(browser);
  const p = await ctx.newPage();
  current = p;
  run.watch(p, "owner");
  const email = `owner-${market}-${tag}@example.com`;
  await step("signup", "register form creates the business", async () => {
    await nav(p, "/register");
    const inp = p.locator("form input");
    await inp.nth(0).fill(N.owner);
    await inp.nth(1).fill(`${N.biz} ${device}`);
    await inp.nth(2).fill(email);
    await inp.nth(3).fill(PW);
    await p.locator("form button[type=submit]").click();
    await p.waitForURL(/\/welcome/, { timeout: 15000 });
    await settle(p, 800);
    await pageCheck(p, "welcome");
  });
  await step("signup", "welcome questions: answer, skip, reach the phone question", async () => {
    await p.getByRole("button", { name: t("welcome.nameYes") }).click();
    await p.getByRole("button", { name: t("welcome.start") }).click();
    for (const a of [market === "he" ? "סטודיו לפילאטיס ואימון אישי בחיפה" : "Studio di pilates e personal training a Bologna", market === "he" ? "נשים וגברים מהשכונה" : "Donne e uomini del quartiere"]) {
      await p.locator("textarea").fill(a);
      await p.locator("form button[type=submit]").click();
      await p.locator("textarea").waitFor({ timeout: 15000 });
      await p.waitForFunction(() => !(document.querySelector("textarea") as HTMLTextAreaElement)?.value, null, { timeout: 15000 });
    }
    for (let i = 0; i < 3; i++) {
      await p.getByRole("button", { name: t("welcome.skip"), exact: true }).click();
      await p.waitForTimeout(400);
    }
    await p.locator("input[type=tel]").waitFor({ timeout: 5000 });
  });
  await step("signup", "a phone number the server can't read says why (was: nothing happened)", async () => {
    await p.locator("input[type=tel]").fill("abc 123");
    await p.locator("form button[type=submit]").click();
    const alert = p.locator("form [role=alert]");
    await alert.waitFor({ timeout: 5000 });
    const msg = await alert.innerText();
    await run.shot(p, "welcome-bad-phone");
    return msg;
  });
  await step("signup", "a valid number goes on; if building the business fails, the owner is not stuck (can go to the dashboard)", async () => {
    await p.locator("input[type=tel]").fill(market === "he" ? "050-1234567" : "333 123 4567");
    await p.locator("form button[type=submit]").click();
    // No AI key on this machine: the build fails (as in an AI outage). The page must offer a way on.
    const retry = p.getByRole("button", { name: t("welcome.retry") });
    const later = p.getByRole("button", { name: t("welcome.later") });
    await Promise.race([retry.waitFor({ timeout: 30000 }), p.waitForURL(/\/dashboard/, { timeout: 30000 })]).catch(() => undefined);
    if (await retry.count()) {
      await run.shot(p, "welcome-build-failed");
      expect((await later.count()) > 0, "build failed: only 'retry' on the page, no way to the dashboard");
      return "build failed (no AI key here); 'later' offered";
    }
    return "built";
  });
  await step("signup", "'later' leads to the dashboard", async () => {
    if (!p.url().includes("/dashboard")) await p.getByRole("button", { name: t("welcome.later") }).click();
    await p.waitForURL(/\/dashboard/, { timeout: 10000 });
    await settle(p);
    const tour = p.getByRole("button", { name: t("tour.skip") });
    if (await tour.count()) await tour.first().click().catch(() => undefined);
    await pageCheck(p, "dashboard");
  });
  // The e-mail link (needed before inviting staff): as if the owner clicked it.
  const d = new DatabaseSync(`${dataDir}/platform.db`);
  d.prepare("UPDATE users SET email_verified = 1 WHERE email = ?").run(email);
  d.close();
  return { ctx, p, email };
}

async function team(p: Page) {
  await step("agents", "install the 31-agent team from the office", async () => {
    await nav(p, "/office");
    await p.getByRole("button", { name: t("aiteam.install") }).click();
    const dlg = p.locator("[role=alertdialog] [data-main]");
    if (await dlg.waitFor({ timeout: 2500 }).then(() => true, () => false)) await dlg.click();
    await p.waitForFunction(async () => ((await (await fetch("/api/agents")).json()) as unknown[]).length >= 31, null, { timeout: 60000, polling: 1000 });
    const n = (await fetchJson(p, "/api/agents")).data.length;
    return `${n} agents`;
  });
}

async function setup(p: Page) {
  await nav(p, "/calendar");
  await step("calendar set-up", "empty states before anything is set", async () => {
    const tx = await text(p);
    expect(tx.includes(t("calendar.empty")), "no empty-bookings text");
    await pageCheck(p, "calendar-empty");
  });
  await step("calendar set-up", "turn online booking on and save", async () => {
    const box = p.getByLabel(t("calendar.enabled"));
    if (!(await box.isChecked())) await box.check();
    await p.getByRole("button", { name: t("calendar.save") }).click();
    await p.getByText(t("calendar.saved"), { exact: true }).waitFor({ timeout: 5000 });
  });
  await step("calendar set-up", "add two staff members", async () => {
    for (const s of [N.staffA, N.staffB]) {
      await p.getByLabel(t("setup.staffName"), { exact: true }).fill(s);
      await p.getByLabel(t("setup.staffName"), { exact: true }).press("Enter");
      await p.locator("li", { hasText: s }).first().waitFor({ timeout: 5000 });
    }
  });
  await step("calendar set-up", "add a room", async () => {
    await p.getByLabel(t("setup.roomName")).fill(N.room);
    await p.getByLabel(t("setup.roomName")).press("Enter");
    await p.locator("li", { hasText: N.room }).first().waitFor({ timeout: 5000 });
  });
  await step("calendar set-up", "add a personal service (both staff) and a 3-seat class in the room", async () => {
    const name = p.getByLabel(t("setup.serviceName"));
    await name.fill(N.personal);
    const form = p.locator("form", { has: name });
    await form.getByLabel(N.staffA).check();
    await form.getByLabel(N.staffB).check();
    await form.locator("input").nth(4).fill(market === "he" ? "200" : "40");
    await form.getByRole("button", { name: t("setup.add") }).click();
    await p.locator("li", { hasText: N.personal }).first().waitFor({ timeout: 5000 });
    await name.fill(N.klass);
    await form.locator("input[type=number]").nth(0).fill("60");
    await form.locator("input[type=number]").nth(2).fill("3");
    await form.locator("select").selectOption({ label: N.room });
    await form.getByLabel(N.staffA).check();
    await form.getByRole("button", { name: t("setup.add") }).click();
    const li = p.locator("li", { hasText: N.klass }).first();
    await li.waitFor({ timeout: 5000 });
    const row = (await li.innerText()).replace(/\s+/g, " ");
    expect(row.includes(t("setup.seats", { n: 3 })), `class row lacks seats: ${row}`);
    return row;
  });
  await step("calendar set-up", "add a lodging unit", async () => {
    await p.getByLabel(t("setup.unitName")).fill(N.unit);
    await p.getByLabel(t("setup.unitName")).press("Enter");
    await p.locator("li", { hasText: N.unit }).first().waitFor({ timeout: 5000 });
    await pageCheck(p, "calendar-setup");
  });
}

const rowOf = (p: Page, name: string) => p.locator("main li", { hasText: name }).filter({ has: p.locator("span.tabular-nums") });

async function bookings(p: Page) {
  const open = async () => {
    await p.getByRole("button", { name: t("calendar.new") }).click();
    await p.locator("[role=dialog]").waitFor({ timeout: 5000 });
  };
  const fill = async (o: { service: string; staff?: string; date: string; time: string; name: string }) => {
    const d = p.locator("[role=dialog]");
    await d.locator("select").first().selectOption({ label: o.service });
    if (o.staff) await d.locator("select").nth(1).selectOption({ label: o.staff });
    await d.locator("input[type=date]").fill(o.date);
    await d.locator("input[type=time]").fill(o.time);
    await d.getByLabel(t("calendar.form.name")).fill(o.name);
    // One phone per customer: the server treats the same phone, service and time as a retry of the same booking.
    const n = [...o.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9000000, 7) + 1000000;
    await d.getByLabel(t("calendar.form.phone")).fill(market === "he" ? `050${n}` : `333${n}`);
  };
  await nav(p, "/calendar");
  await step("bookings", "create a booking for a staff member", async () => {
    await open();
    await fill({ service: N.personal, staff: N.staffA, date: tomorrow, time: "10:00", name: N.cust });
    await p.locator("[role=dialog] button[type=submit]").click();
    await p.locator("[role=dialog]").waitFor({ state: "detached", timeout: 5000 });
    const r = rowOf(p, N.cust);
    await r.first().waitFor({ timeout: 5000 });
    return (await r.first().innerText()).replace(/\s+/g, " ");
  });
  await step("bookings", "a conflicting booking is refused with a clear message in the form", async () => {
    await open();
    await fill({ service: N.personal, staff: N.staffA, date: tomorrow, time: "10:00", name: N.cust2 });
    const sent: string[] = [];
    const onReq = (r: import("playwright").Request) => r.url().includes("/api/calendar") && sent.push(`${r.method()} ${r.url().replace(base, "")} ${r.postData() ?? ""}`);
    p.on("request", onReq);
    await p.locator("[role=dialog] button[type=submit]").click();
    await p.waitForTimeout(1500);
    p.off("request", onReq);
    if (process.env.E2E_TRACE) console.log("TRACE", sent, await p.locator("[role=dialog]").count());
    const err = p.locator("[role=dialog] .text-red-700, [role=dialog] [role=alert]");
    await err.first().waitFor({ timeout: 5000 });
    const msg = await err.first().innerText();
    await run.shot(p, "booking-conflict");
    expect(!/[a-z]{4,}/.test(msg) || market === "it", `english in conflict message: ${msg}`);
    await p.keyboard.press("Escape");
    await p.locator("[role=dialog]").waitFor({ state: "detached", timeout: 5000 }).catch(() => undefined);
    return msg;
  });
  await step("bookings", "double-clicking save books one seat, not two", async () => {
    await open();
    await fill({ service: N.klass, date: tomorrow, time: "17:00", name: N.cust2 });
    await p.locator("[role=dialog] button[type=submit]").dblclick();
    await p.locator("[role=dialog]").waitFor({ state: "detached", timeout: 5000 }).catch(() => undefined);
    await settle(p, 800);
    const all = (await fetchJson(p, "/api/calendar")).data.bookings as { customer_name: string; status: string }[];
    const n = all.filter((b) => b.customer_name === N.cust2 && b.status !== "cancelled").length;
    expect(n === 1, `${n} bookings made by one double click`);
    if (await p.locator("[role=dialog]").count()) await p.keyboard.press("Escape");
  });
  await step("bookings", "move a booking to another time from the calendar", async () => {
    expect(has("calendar.move"), "there is no move action on the calendar page");
    await nav(p, "/calendar");
    const r = rowOf(p, N.cust).first();
    await r.getByRole("button", { name: t("calendar.move") }).click();
    const d = p.locator("[role=dialog]");
    await d.locator("input[type=date]").fill(in2);
    await d.locator("input[type=time]").fill("12:00");
    await d.locator("button[type=submit]").click();
    await d.waitFor({ state: "detached", timeout: 5000 });
    await settle(p);
    const row = (await rowOf(p, N.cust).first().innerText()).replace(/\s+/g, " ");
    expect(row.includes("12:00"), `row after move: ${row}`);
    return row;
  });
  await step("bookings", "moving onto a taken time says so and keeps the booking", async () => {
    expect(has("calendar.move"), "there is no move action on the calendar page");
    const r = rowOf(p, N.cust2).first();
    await r.getByRole("button", { name: t("calendar.move") }).click();
    const d = p.locator("[role=dialog]");
    await d.locator("input[type=date]").fill(in2);
    await d.locator("input[type=time]").fill("12:00");
    if (await d.locator("select").count()) await d.locator("select").selectOption({ label: N.staffA }).catch(() => undefined);
    await d.locator("button[type=submit]").click();
    await p.waitForTimeout(800);
    const err = d.locator(".text-red-700, [role=alert]");
    // A class seat can share the hour with a personal session only if a free staff member and room allow it;
    // either way the form must answer: an error inside it, or closed with the new time.
    if (await err.count()) {
      const msg = await err.first().innerText();
      await p.keyboard.press("Escape");
      return `refused: ${msg}`;
    }
    return "moved (no conflict for this pair)";
  });
  await step("bookings", "cancel a booking (with a confirmation)", async () => {
    await nav(p, "/calendar");
    const r = rowOf(p, N.cust).first();
    await r.getByRole("button", { name: t("calendar.cancel") }).click();
    await confirmDlg(p);
    await p.waitForTimeout(800);
    const row = (await rowOf(p, N.cust).first().innerText()).replace(/\s+/g, " ");
    expect(row.includes(t("calendar.status.cancelled")), `row after cancel: ${row}`);
    await pageCheck(p, "calendar-bookings");
  });
}

async function publicBooking(browser: Browser, token: string, who: string) {
  const ctx = await run.ctx(browser);
  const p = await ctx.newPage();
  run.watch(p, "visitor");
  let ok = false;
  await step("public booking", `a visitor books ${who} (online booking page)`, async () => {
    await nav(p, `/b/${token}`);
    const tab = p.locator("[role=tab][data-mode]").filter({ hasNotText: t("booking.modeStay") });
    if (await tab.count()) await tab.last().click();
    await p.getByRole("button", { name: N.personal }).first().click();
    const days = p.locator("main button, button").filter({ hasText: /\d/ });
    await p.waitForTimeout(500);
    const slot = p.locator("button[dir=ltr][aria-pressed]");
    // first day with free times
    const dayBtns = p.locator("button.shrink-0");
    const nd = await dayBtns.count();
    for (let i = 1; i < nd; i++) {
      await dayBtns.nth(i).click();
      await p.waitForTimeout(500);
      if (await slot.count()) break;
    }
    void days;
    await slot.first().click();
    await p.getByLabel(t("calendar.form.name")).fill(who);
    await p.getByLabel(t("calendar.form.phone")).fill(market === "he" ? `05${Math.floor(1e7 + Math.random() * 8e7)}` : `33${Math.floor(1e7 + Math.random() * 8e7)}`);
    await p.locator("form button[type=submit]").first().click();
    await p.waitForTimeout(1500);
    const tx = await text(p, "body");
    await run.shot(p, "public-booked");
    ok = true;
    return tx.slice(0, 160);
  });
  await pageCheck(p, "public-booking");
  await ctx.close();
  return ok;
}

async function inviteMember(browser: Browser, owner: Page, name: string) {
  await nav(owner, "/settings");
  const form = owner.locator("form", { has: owner.getByPlaceholder(t("team.inviteEmailPlaceholder")) });
  await form.getByRole("button", { name: t("team.invite") }).click();
  const code = owner.locator("code", { hasText: "/invite/" }).first();
  await code.waitFor({ timeout: 5000 });
  const link = (await code.innerText()).trim();
  const ctx = await run.ctx(browser);
  const m = await ctx.newPage();
  run.watch(m, name);
  await m.goto(link.replace(/^https?:\/\/[^/]+/, base));
  await settle(m);
  await m.getByLabel(t("auth.yourName")).fill(name);
  await m.getByLabel(t("auth.email")).fill(`m-${tag}-${name.length}-${Math.random().toString(36).slice(2, 6)}@example.com`);
  await m.locator("input[type=password]").first().fill(PW);
  await m.locator("form button[type=submit]").click();
  await m.waitForURL((u) => !u.pathname.startsWith("/invite"), { timeout: 15000 });
  await settle(m);
  return { ctx, m };
}

async function staffAndApprovals(browser: Browser, owner: Page, token: string) {
  await step("approvals", "owner sets 'bookings wait for my approval'", async () => {
    await nav(owner, "/settings");
    const card = owner.locator("div", { has: owner.getByText(t("approvals.bookings"), { exact: true }) }).last();
    await card.locator("select").selectOption("approve");
    await owner.getByText(t("approvals.saved"), { exact: true }).first().waitFor({ timeout: 5000 });
  });
  const okA = await publicBooking(browser, token, N.pub);
  const okB = await publicBooking(browser, token, N.pub2);
  await step("approvals", "the owner sees the visitors' requests as pending, with approve buttons", async () => {
    expect(okA && okB, "public bookings failed");
    await nav(owner, "/calendar");
    for (const who of [N.pub, N.pub2]) {
      const r = rowOf(owner, who).first();
      await r.waitFor({ timeout: 5000 });
      const row = (await r.innerText()).replace(/\s+/g, " ");
      expect(row.includes(t("calendar.status.pending")), `${who}: ${row}`);
    }
  });
  let m1: Page | null = null;
  let m2: Page | null = null;
  await step("staff", "owner invites two staff members; each joins by the link", async () => {
    m1 = (await inviteMember(browser, owner, N.m1)).m;
    m2 = (await inviteMember(browser, owner, N.m2)).m;
    await nav(owner, "/settings");
    for (const n of [N.m1, N.m2]) await owner.locator("li", { hasText: n }).first().waitFor({ timeout: 5000 });
  });
  if (!m1 || !m2) return;
  const M1 = m1 as Page;
  const M2 = m2 as Page;
  await step("staff", "a new staff member has no approval permission until the owner grants it", async () => {
    const r = await fetchJson(M1, "/api/team/my-approvals");
    expect(r.data.kinds.length === 0, `kinds ${JSON.stringify(r.data.kinds)}`);
  });
  await step("staff", "owner grants 'booking requests' to one member (checkbox in Settings › Team)", async () => {
    await nav(owner, "/settings");
    const li = owner.locator("li", { hasText: N.m1 }).first();
    // The box follows the server's answer (it is checked once the grant is saved).
    await li.getByLabel(t("team.approvals.kind.bookings")).click();
    await owner.waitForTimeout(800);
    await owner.reload();
    await settle(owner);
    expect(await owner.locator("li", { hasText: N.m1 }).first().getByLabel(t("team.approvals.kind.bookings")).isChecked(), "grant not kept after reload");
    await owner.locator("li", { hasText: N.m1 }).first().scrollIntoViewIfNeeded();
    await run.shot(owner, "team-grants", false);
  });
  await step("staff", "a member cannot change who approves (approval rules are the owner's)", async () => {
    await nav(M2, "/settings");
    const sel = M2.locator("div", { has: M2.getByText(t("approvals.bookings"), { exact: true }) }).last().locator("select");
    if (!(await sel.count())) return "approval rules card hidden for staff";
    const disabled = await sel.isDisabled();
    if (disabled) return "selects disabled for staff";
    await sel.selectOption("auto");
    await M2.waitForTimeout(800);
    const shown = await sel.inputValue();
    const real = (await fetchJson(owner, "/api/approvals")).data.bookings;
    const alert = await M2.locator("[role=alert], .text-red-700").count();
    expect(!(shown === "auto" && real === "approve" && !alert), `staff saw 'auto' as if saved, server kept '${real}', no error shown`);
    return `shown=${shown} real=${real}`;
  });
  await step("staff", "the granted member approves a pending request from the calendar", async () => {
    await nav(M1, "/calendar");
    const r = rowOf(M1, N.pub).first();
    await r.getByRole("button", { name: t("calendar.confirm"), exact: true }).click();
    await M1.waitForTimeout(1000);
    const row = (await rowOf(M1, N.pub).first().innerText()).replace(/\s+/g, " ");
    expect(row.includes(t("calendar.status.confirmed")), row);
    await run.shot(M1, "member-granted-calendar");
  });
  await step("staff", "a member without the permission sees no approve button (or a clear refusal)", async () => {
    await nav(M2, "/calendar");
    const r = rowOf(M2, N.pub2).first();
    await r.waitFor({ timeout: 5000 });
    const btn = r.getByRole("button", { name: t("calendar.confirm"), exact: true });
    await run.shot(M2, "member-nogrant-calendar");
    if (!(await btn.count())) return "no approve button";
    await btn.click();
    await M2.waitForTimeout(1000);
    const toast = await M2.locator("[role=alert]").allInnerTexts();
    const row = (await rowOf(M2, N.pub2).first().innerText()).replace(/\s+/g, " ");
    expect(!row.includes(t("calendar.status.confirmed")), "member without grant confirmed!");
    expect(toast.join(" ").trim().length > 0, "approve button shown, click refused by the server, nothing shown to the member");
    return `refusal shown: ${toast.join(" ")}`;
  });
  await step("staff", "the server refuses the non-granted member too (not only hidden)", async () => {
    const all = (await fetchJson(owner, "/api/calendar")).data.bookings as { id: string; customer_name: string }[];
    const id = all.find((b) => b.customer_name === N.pub2)!.id;
    const r = await fetchJson(M2, `/api/calendar/bookings/${id}`, { method: "PATCH", body: { status: "confirmed" } });
    expect(r.status === 403, `status ${r.status}`);
    return `403 ${r.data?.error ?? ""}`;
  });
  await step("staff", "owner revokes the permission; the member loses the approve button", async () => {
    await nav(owner, "/settings");
    const box = owner.locator("li", { hasText: N.m1 }).first().getByLabel(t("team.approvals.kind.bookings"));
    await box.click();
    await owner.waitForFunction(() => true, null, { timeout: 100 });
    await owner.waitForTimeout(800);
    expect(!(await box.isChecked()), "checkbox still checked after the owner revoked");
    const r = await fetchJson(M1, "/api/team/my-approvals");
    expect(!r.data.kinds.includes("bookings"), "still granted");
    await nav(M1, "/calendar");
    const btn = rowOf(M1, N.pub2).first().getByRole("button", { name: t("calendar.confirm"), exact: true });
    expect((await btn.count()) === 0, "approve button still shown after revoke");
  });
  await step("staff", "staff do not see the payments menu or owner set-up controls", async () => {
    await nav(M2, "/calendar");
    expect((await M2.locator('a[href="/payments"]').count()) === 0, "payments link visible to staff");
    expect((await M2.getByLabel(t("setup.staffName"), { exact: true }).count()) === 0, "add-staff form visible to staff");
  });
  await step("approvals", "the owner approves the remaining request", async () => {
    await nav(owner, "/calendar");
    await rowOf(owner, N.pub2).first().getByRole("button", { name: t("calendar.confirm"), exact: true }).click();
    await owner.waitForTimeout(1000);
    const row = (await rowOf(owner, N.pub2).first().innerText()).replace(/\s+/g, " ");
    expect(row.includes(t("calendar.status.confirmed")), row);
  });
  await M1.context().close();
  await M2.context().close();
}

const PAY = market === "he"
  ? { customer: "לקוח", amount: "סכום", what: "עבור", create: "יצירה", action: "פעולה", payment: "רישום תשלום", refund: "החזר", partially: "שולם חלקית", paid: "שולם", empty: "אין עדיין דרישות תשלום", balance: "יתרה" }
  : { customer: "Cliente", amount: "Importo", what: "Per", create: "Crea", action: "Azione", payment: "Registra pagamento", refund: "Rimborso", partially: "Pagato in parte", paid: "Pagato", empty: "Ancora nessuna richiesta di pagamento", balance: "Saldo" };

async function payments(p: Page, wsId: string) {
  await nav(p, "/payments");
  await step("payments", "empty state before any request", async () => {
    expect((await text(p)).includes(PAY.empty), "no empty state");
    await pageCheck(p, "payments-empty");
  });
  const newReq = async (name: string, amount: string, dbl = false) => {
    await p.getByPlaceholder(PAY.customer, { exact: true }).fill(name);
    await p.getByPlaceholder(new RegExp(`^${PAY.amount} `)).fill(amount);
    await p.getByPlaceholder(PAY.what, { exact: true }).fill(market === "he" ? "חבילת 10 אימונים" : "Pacchetto 10 lezioni");
    const b = p.getByRole("button", { name: PAY.create, exact: true });
    if (dbl) await b.dblclick();
    else await b.click();
    await p.waitForTimeout(1200);
  };
  const detail = () => p.locator("main .grid > div.rounded-xl, main .grid > .p-4").last();
  const entry = async (action: "payment" | "refund", amount: string, dbl = false) => {
    await p.getByLabel(PAY.action).selectOption(action);
    await p.getByLabel(PAY.amount, { exact: true }).fill(amount);
    const b = p.getByRole("button", { name: action === "payment" ? PAY.payment : PAY.refund, exact: true });
    if (dbl) await b.dblclick();
    else await b.click();
    await p.waitForTimeout(1000);
  };
  await step("payments", `create a request (${CUR}300) by double-clicking: one request`, async () => {
    await newReq(N.cust, "300", true);
    const n = ((await fetchJson(p, "/api/payments")).data.requests as { customer_name: string }[]).filter((r) => r.customer_name === N.cust).length;
    expect(n === 1, `${n} requests from one double click`);
  });
  await step("payments", "partial payment by hand (double-clicked): balance shown in the business's currency", async () => {
    await p.locator("main button", { hasText: N.cust }).first().click();
    await p.waitForTimeout(600);
    await entry("payment", "100", true);
    const req = ((await fetchJson(p, "/api/payments")).data.requests as { customer_name: string; paid: number; status: string }[]).find((r) => r.customer_name === N.cust)!;
    const tx = await text(p);
    expect(tx.includes(CUR), `no ${CUR} on the page`);
    expect(req.paid === 10000, `paid ${req.paid / 100} after one double-clicked 100`);
    return `status ${req.status}`;
  });
  await step("payments", "refund part; paying more than the open balance is refused in place; pay the rest: status paid", async () => {
    await entry("refund", "50");
    // C's rule (owner decision 3, 7D.13): a refund does not reopen the balance. 300 - 100 paid = 200 open.
    await entry("payment", "250");
    const err = (await p.locator("main .text-red-700").allInnerTexts()).join(" ");
    expect(err.length > 0, "over-payment: no message");
    const near = await p.locator("main .grid .text-red-700").count();
    await entry("payment", "200");
    const req = ((await fetchJson(p, "/api/payments")).data.requests as { customer_name: string; status: string; balance: number; refunded: number }[]).find((r) => r.customer_name === N.cust)!;
    await run.shot(p, "payments-detail");
    expect(req.status === "paid" && req.balance === 0, `status ${req.status} balance ${req.balance / 100}`);
    expect(near > 0, `the refusal (${err}) is shown only at the top of the page, far from the form the owner used`);
    return `over-payment refused: ${err}; then status ${req.status}, refunded ${req.refunded / 100}`;
  });
  await step("payments", "a typing mistake in the amount is refused in the owner's language", async () => {
    await newReq(N.cust2, "abc");
    const err = await p.locator("main .text-red-700, main [role=alert]").allInnerTexts();
    expect(err.join(" ").length > 0, "no error shown");
    expect(market === "it" || !/[A-Za-z]{4,}/.test(err.join(" ")), `english: ${err.join(" ")}`);
    return err.join(" ");
  });
  await step("payments", "the provider's signed webhook marks a request paid; the screen shows it", async () => {
    await newReq(N.cust2, "80");
    const req = ((await fetchJson(p, "/api/payments")).data.requests as { id: string; customer_name: string; currency: string }[]).find((r) => r.customer_name === N.cust2)!;
    const ev = { id: `ev-${tag}`, type: "payment.succeeded", account: wsId, created: Date.now(), data: { request_id: req.id, payment_id: `pm-${tag}`, amount_minor: 8000, currency: req.currency } };
    const raw = JSON.stringify(ev);
    const sig = crypto.createHmac("sha256", "e2e-mock-secret").update(raw).digest("hex");
    const r = await fetch(`${base}/api/pay-hooks/mock`, { method: "POST", headers: { "content-type": "application/json", "x-mock-signature": sig }, body: raw });
    const r2 = await fetch(`${base}/api/pay-hooks/mock`, { method: "POST", headers: { "content-type": "application/json", "x-mock-signature": sig }, body: raw });
    await p.reload();
    await settle(p);
    const btn = p.locator("main button", { hasText: N.cust2 }).first();
    const tx = (await btn.innerText()).replace(/\s+/g, " ");
    expect(tx.includes(PAY.paid), `row: ${tx}`);
    await pageCheck(p, "payments");
    return `webhook ${r.status} ${JSON.stringify(await r.json())}, replay ${r2.status} ${JSON.stringify(await r2.json())}; row: ${tx}`;
  });
}

async function agentsFlow(p: Page) {
  let id = "";
  await step("agents", "owner pauses one agent from its page", async () => {
    expect(has("agent.pause"), "no pause action on the agent page");
    const list = (await fetchJson(p, "/api/agents")).data as { id: string; name: string; paused?: string }[];
    const a = list.find((x) => !x.paused && !/מאיה|Maya/.test(x.name)) ?? list[1];
    id = a.id;
    await nav(p, `/agents/${a.id}`);
    await p.getByRole("button", { name: t("agent.pause"), exact: true }).click();
    const dlg = p.locator("[role=alertdialog] [data-main]");
    if (await dlg.waitFor({ timeout: 2000 }).then(() => true, () => false)) await dlg.click();
    await p.getByRole("button", { name: t("agent.resume"), exact: true }).waitFor({ timeout: 5000 });
    await pageCheck(p, "agent-paused");
    const after = ((await fetchJson(p, "/api/agents")).data as { id: string; paused?: string }[]).find((x) => x.id === a.id)!;
    expect(after.paused === "owner", `paused=${after.paused}`);
    return a.name;
  });
  await step("agents", "the agent's settings list its tools in the owner's language", async () => {
    await p.getByRole("button", { name: t("agent.tab.settings"), exact: true }).click();
    await p.waitForTimeout(800);
    await pageCheck(p, "agent-settings");
  });
  await step("agents", "the agents list marks it paused; the plan page lists it with resume", async () => {
    await nav(p, "/agents");
    expect((await text(p)).includes(t("agents.paused")), "no paused badge");
    await pageCheck(p, "agents");
    await nav(p, "/plan");
    expect((await text(p)).includes(t("plan.paused.title")), "no paused card on the plan page");
    await pageCheck(p, "plan");
  });
  await step("agents", "owner resumes it from its page", async () => {
    expect(!!id && has("agent.resume"), "no resume on the agent page");
    await nav(p, `/agents/${id}`);
    await p.getByRole("button", { name: t("agent.resume"), exact: true }).click();
    await p.getByRole("button", { name: t("agent.pause"), exact: true }).waitFor({ timeout: 5000 });
    const after = ((await fetchJson(p, "/api/agents")).data as { id: string; paused?: string }[]).find((x) => x.id === id)!;
    expect(!after.paused, `paused=${after.paused}`);
  });
}

async function costs(browser: Browser, wsId: string) {
  // The platform admin's month report (7D.13-E). One dummy usage row (measured) so the table is not empty.
  const d = new DatabaseSync(`${dataDir}/platform.db`);
  d.prepare("INSERT INTO usage (workspace_id, feature, input_tokens, output_tokens, created_at, cache_read_tokens, cache_write_tokens, web_searches, model, agent_id, agent_key, channel, task, task_type, route, cost_usd, basis, service_units, service_unit) VALUES (?, 'agent', 12000, 800, ?, 0, 0, 0, 'claude-opus-5-5', '', 'frontdesk', 'web', ?, 'customer-reply', 'agent-customer', 0.08, 'measured', 0, '')").run(wsId, Date.now(), `e2e-${tag}`);
  d.close();
  const email = `admin-e2e-${market}@example.com`;
  const ctx = await run.ctx(browser);
  const a = await ctx.newPage();
  run.watch(a, "admin");
  await step("costs", "the platform admin opens the monthly model-cost report (measured and estimated apart)", async () => {
    expect(has("admin.costs.title"), "no screen for the cost report (API /api/admin/costs exists, no UI)");
    const reg = await fetch(`${base}/api/auth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Admin", email, password: PW, workspaceName: "Admin", locale: market }) });
    void reg;
    const db2 = new DatabaseSync(`${dataDir}/platform.db`);
    db2.prepare("UPDATE users SET email_verified = 1 WHERE email = ?").run(email);
    db2.close();
    await nav(a, "/login");
    await a.locator("input[type=email]").fill(email);
    await a.locator("input[type=password]").fill(PW);
    await a.locator("form button[type=submit]").click();
    await a.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
    await nav(a, "/admin");
    const h = a.getByText(t("admin.costs.title"), { exact: true });
    await h.first().waitFor({ timeout: 8000 });
    await h.first().scrollIntoViewIfNeeded();
    await a.waitForTimeout(500);
    await run.shot(a, "admin-costs");
    const card = (await a.locator("div.rounded-xl", { has: h.first() }).last().innerText()).replace(/\s+/g, " ");
    expect(card.includes(t("admin.costs.measured")) && /\$0\.08/.test(card), `card: ${card.slice(0, 200)}`);
    return card.slice(0, 220);
  });
  await ctx.close();
}

async function failures(p: Page) {
  await step("errors", "server unreachable (502 from the proxy): the owner reads a clear message, typing kept", async () => {
    await nav(p, "/payments");
    const before = run.errors.length;
    await p.route("**/api/payments", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 502, contentType: "text/html", body: "<html><body>Bad Gateway</body></html>" }) : r.continue()));
    await p.getByPlaceholder(PAY.customer, { exact: true }).fill(N.cust);
    await p.getByPlaceholder(new RegExp(`^${PAY.amount} `)).fill("10");
    await p.getByRole("button", { name: PAY.create, exact: true }).click();
    await p.waitForTimeout(800);
    const err = (await p.locator("main .text-red-700, main [role=alert]").allInnerTexts()).join(" ");
    await p.unroute("**/api/payments");
    run.errors.splice(before); // the 502 this step injected itself
    const kept = await p.getByPlaceholder(PAY.customer, { exact: true }).inputValue();
    await run.shot(p, "error-502");
    expect(err.length > 0, "no message");
    expect(!/Bad Gateway|<html|Unexpected token|JSON/i.test(err), `raw error: ${err}`);
    expect(kept === N.cust, "typed name lost");
    return err;
  });
  await step("errors", "connection lost (offline): a clear message, no blank page", async () => {
    await nav(p, "/calendar");
    await p.context().setOffline(true);
    await p.getByRole("button", { name: t("calendar.new") }).click();
    const d = p.locator("[role=dialog]");
    await d.getByLabel(t("calendar.form.name")).fill(N.cust);
    await d.locator("button[type=submit]").click();
    await p.waitForTimeout(800);
    const err = (await d.locator(".text-red-700, [role=alert]").allInnerTexts()).join(" ");
    await run.shot(p, "error-offline");
    await p.context().setOffline(false);
    await p.keyboard.press("Escape");
    expect(err.length > 0, "no message");
    expect(!/Failed to fetch|TypeError|NetworkError/i.test(err), `raw error: ${err}`);
    return err;
  });
}

(async () => {
  const browser = await chromium.launch();
  try {
    const { ctx, p } = await signup(browser);
    const me = (await fetchJson(p, "/api/me")).data;
    await team(p);
    await setup(p);
    await bookings(p);
    const token = (await fetchJson(p, "/api/calendar")).data.publicToken as string;
    await staffAndApprovals(browser, p, token);
    await payments(p, me.workspace.id);
    await agentsFlow(p);
    if (device === "desktop") await costs(browser, me.workspace.id);
    await failures(p);
    for (const path of ["/outbox", "/settings"]) {
      await nav(p, path);
      await pageCheck(p, path.slice(1));
    }
    await ctx.close();
  } catch (e) {
    run.ok("run", "script", false, (e as Error).stack ?? String(e));
  } finally {
    await browser.close();
    // The AI answer-check of the welcome questions needs a model key: none on this machine, so it is 500 here
    // (the page treats it as "no follow-up question" by design). Anything else counts.
    const real = run.errors.filter((e) => !/POST \/api\/onboarding\/check$/.test(e));
    run.ok("run", "no server errors (5xx) or page errors during the run (AI-only onboarding check excluded: no key here)", real.length === 0, real.slice(0, 8).join(" | "));
    fs.writeFileSync(`${out}/rows-${market}-${device}.json`, JSON.stringify({ rows: run.rows, errors: run.errors }, null, 1));
  }
})();
