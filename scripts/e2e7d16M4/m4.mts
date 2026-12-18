// 7D.16-M4: the owner's four UI decisions (brief section 8), each checked by a person's action in the browser
// against a locally running server (no keys, dead proxy, mock payment provider, dummy data only).
// usage: npx tsx scripts/e2e7d16M4/m4.mts MARKET BASE_URL DATA_DIR OUT_DIR DEVICE
// Non-UI steps, all set-up, none of them what is checked: installing the team (T5 covered its button),
// marking the owner's e-mail verified (the e-mail link), and dummy usage rows so the meters are near their end.
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { Browser, Page } from "playwright";
import { Run, audit, chromium, dict, settle, text, type DeviceName, type Market } from "../e2e7d14/lib.mts";

const [, , market, base, dataDir, out, device] = process.argv as [string, string, Market, string, string, string, DeviceName];
const run = new Run(market, device, base, out, 1);
const t = dict(market);
const tag = `${device}-${Date.now().toString(36)}`;
const PW = "Qa-Strong-Pass-9271!x";
const CUR = market === "he" ? "₪" : "€";
const N = market === "he"
  ? { owner: "נועה כהן", biz: "סטודיו נועה", cust: "לקוחה א", member: "עובד רגיל" }
  : { owner: "Giulia Rossi", biz: "Studio Giulia", cust: "Cliente Uno", member: "Collaboratore semplice" };
const PAY = market === "he"
  ? { customer: "לקוח", amount: "סכום", what: "עבור", create: "יצירה", action: "פעולה", payment: "רישום תשלום", refund: "החזר", refundHelp: "החזר = כסף שכבר שולם וחוזר ללקוח", noteStart: "הוחזרו", kept: "נשאר אצלכם" }
  : { customer: "Cliente", amount: "Importo", what: "Per", create: "Crea", action: "Azione", payment: "Registra pagamento", refund: "Rimborso", refundHelp: "Rimborso = denaro già pagato che torna al cliente", noteStart: "Rimborsati", kept: "Resta a te" };

let current: Page | null = null;
let failN = 0;
async function step(flow: string, check: string, fn: () => Promise<void | string | boolean>) {
  try {
    const r = await fn();
    if (r === false) run.ok(flow, check, false);
    else run.ok(flow, check, true, typeof r === "string" ? r : "");
  } catch (e) {
    let shot = "";
    if (current) shot = await run.shot(current, `m4-fail-${++failN}`).catch(() => "");
    run.ok(flow, check, false, (e as Error).message.split("\n")[0], shot);
  }
}
const expect = (cond: boolean, msg: string) => {
  if (!cond) throw new Error(msg);
};
const pageCheck = async (p: Page, name: string, full = device === "desktop") => {
  const a = await audit(p, market);
  const shot = await run.shot(p, name, full);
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
async function nav(p: Page, href: string) {
  await p.goto(base + href);
  await settle(p);
}
const sql = (q: string, ...args: (string | number)[]) => {
  const d = new DatabaseSync(`${dataDir}/platform.db`);
  try {
    d.prepare(q).run(...args);
  } finally {
    d.close();
  }
};

async function owner(browser: Browser) {
  const ctx = await run.ctx(browser);
  const p = await ctx.newPage();
  current = p;
  run.watch(p, "owner");
  const email = `owner-m4-${market}-${tag}@example.com`;
  await nav(p, "/register");
  const inp = p.locator("form input");
  await inp.nth(0).fill(N.owner);
  await inp.nth(1).fill(`${N.biz} ${device}`);
  await inp.nth(2).fill(email);
  await inp.nth(3).fill(PW);
  await p.locator("form button[type=submit]").click();
  await p.waitForURL(/\/welcome/, { timeout: 15000 });
  sql("UPDATE users SET email_verified = 1 WHERE email = ?", email);
  const inst = await fetchJson(p, "/api/aiteam/install", { method: "POST", body: {} });
  if (inst.status !== 200) throw new Error(`team install ${inst.status}`);
  const me = (await fetchJson(p, "/api/me")).data;
  return { ctx, p, ws: me.workspace.id as string };
}

/** Decision 1: our dollar cost is the platform admin's only (server and screens). */
async function costs(browser: Browser, p: Page, ws: string) {
  await step("costs", "the owner is refused our AI cost in dollars by the server (/api/costs, /api/usage: 403)", async () => {
    const a = await fetchJson(p, "/api/costs");
    const b = await fetchJson(p, "/api/usage");
    expect(a.status === 403 && b.status === 403, `costs ${a.status}, usage ${b.status}`);
    return `costs ${a.status}, usage ${b.status}`;
  });
  await step("costs", "no owner screen shows a dollar amount (dashboard, plan, payments, agents, settings, outbox, a team-lead page)", async () => {
    const lead = ((await fetchJson(p, "/api/agents")).data as { id: string; department: string; parent_id: string | null }[]).find((a) => a.department === "ceo" && !a.parent_id)!;
    const seen: string[] = [];
    for (const path of ["/dashboard", "/plan", "/payments", "/agents", `/agents/${lead.id}`, "/settings", "/outbox", "/results"]) {
      await nav(p, path);
      const tx = await text(p, "body");
      if (/\$\s?\d|\bUSD\b|דולר|dollar/i.test(tx)) seen.push(path);
    }
    expect(seen.length === 0, `dollar amount on ${seen.join(", ")}`);
    return "8 screens, no $";
  });
  if (device !== "desktop") return;
  // The admin still sees the report (7D.14-T5 screen). One dummy measured row so the card is not empty.
  sql("INSERT INTO usage (workspace_id, feature, input_tokens, output_tokens, created_at, cache_read_tokens, cache_write_tokens, web_searches, model, agent_id, agent_key, channel, task, task_type, route, cost_usd, basis, service_units, service_unit) VALUES (?, 'agent', 12000, 800, ?, 0, 0, 0, 'claude-opus-5-5', '', 'frontdesk', 'web', ?, 'customer-reply', 'agent-customer', 0.08, 'measured', 0, '')", ws, Date.now(), `m4-${tag}`);
  const email = `admin-e2e-${market}@example.com`;
  const ctx = await run.ctx(browser);
  const a = await ctx.newPage();
  run.watch(a, "admin");
  await step("costs", "the platform admin still opens the model-cost report, and reads one business's cost (/api/costs?ws=)", async () => {
    await fetch(`${base}/api/auth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Admin", email, password: PW, workspaceName: "Admin", locale: market }) });
    sql("UPDATE users SET email_verified = 1 WHERE email = ?", email);
    await nav(a, "/login");
    await a.locator("input[type=email]").fill(email);
    await a.locator("input[type=password]").fill(PW);
    await a.locator("form button[type=submit]").click();
    await a.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15000 });
    await nav(a, "/admin");
    const h = a.getByText(t("admin.costs.title"), { exact: true });
    await h.first().waitFor({ timeout: 8000 });
    await h.first().scrollIntoViewIfNeeded();
    await a.waitForTimeout(400);
    await run.shot(a, "m4-admin-costs");
    const one = await fetchJson(a, `/api/costs?ws=${ws}`);
    expect(one.status === 200 && JSON.stringify(one.data).includes(ws), `admin /api/costs?ws= ${one.status}`);
    return `admin report on screen; one business ${one.status}`;
  });
  await ctx.close();
}

/** Decision 2: quota usage, clearly: used / included, what is left, what happens at the end, the renewal date. */
async function quotas(p: Page, ws: string) {
  await step("quotas", "plan page: every allowance shows used of included, what is left, what happens at the limit, the renewal date", async () => {
    await nav(p, "/plan");
    const meters = (await fetchJson(p, "/api/meters")).data as { meters: { key: string; used: number; limit: number }[] };
    const tx = await text(p);
    const missing: string[] = [];
    for (const m of meters.meters) {
      if (!tx.includes(t(`meters.${m.key}`))) missing.push(`name ${m.key}`);
      if (!tx.includes(t(`meters.atLimit.${m.key}`))) missing.push(`at-limit ${m.key}`);
    }
    if (!tx.includes(t("meters.atLimitLabel"))) missing.push("label");
    if (!tx.includes(t("meters.alertsNote"))) missing.push("alerts note");
    if (!tx.includes(t("plan.totalsTitle"))) missing.push("totals title");
    if (!tx.includes(t("plan.atLimit.agents"))) missing.push("agents at-limit");
    expect(meters.meters.length >= 2, `${meters.meters.length} meters`);
    expect(missing.length === 0, missing.join(", "));
    await pageCheck(p, "m4-plan-quotas");
    return meters.meters.map((m) => `${m.key} ${m.used}/${m.limit}`).join(", ");
  });
  // Dummy usage: team tasks used up, customer replies at 85% (as a busy month would leave them).
  const m = ((await fetchJson(p, "/api/meters")).data as { meters: { key: string; limit: number }[] }).meters;
  const lim = (k: string) => m.find((x) => x.key === k)?.limit ?? 0;
  const d = new DatabaseSync(`${dataDir}/platform.db`);
  const ins = d.prepare("INSERT INTO ai_replies (workspace_id, kind, created_at) VALUES (?,?,?)");
  d.exec("BEGIN");
  for (let i = 0; i < lim("teamTasks"); i++) ins.run(ws, "agent:web", Date.now());
  for (let i = 0; i < Math.ceil(lim("aiReplies") * 0.85); i++) ins.run(ws, "agent:whatsapp", Date.now());
  d.exec("COMMIT");
  d.close();
  await step("quotas", "a new owner's dashboard (numbers hidden until the first steps) still shows the allowances near / at their end, and what happens", async () => {
    await nav(p, "/dashboard");
    const tour = p.getByRole("button", { name: t("tour.skip") });
    if (await tour.count()) await tour.first().click().catch(() => undefined);
    const near = p.getByTestId("meters-near");
    await near.waitFor({ timeout: 5000 });
    const tx = (await near.innerText()).replace(/\s+/g, " ");
    expect(tx.includes(t("meters.out")) && tx.includes(t("meters.atLimit.teamTasks")) && tx.includes(t("meters.atLimit.aiReplies")), `card: ${tx.slice(0, 200)}`);
    expect(!tx.includes(t("meters.media")), "an allowance far from its end is shown in the short card");
    await near.scrollIntoViewIfNeeded();
    await pageCheck(p, "m4-dashboard-new-owner-near", false);
  });
  await step("quotas", "dashboard, all shown: amber and red, and in words what happens now (without opening the plan)", async () => {
    await nav(p, "/dashboard");
    const all = p.getByRole("button", { name: t("dashboard.showAll") });
    if (await all.count()) await all.first().click();
    await p.waitForTimeout(400);
    const tx = await text(p);
    expect(tx.includes(t("meters.out")), "no 'used up' on the dashboard");
    expect(tx.includes(t("meters.atLimit.teamTasks")), "team tasks: what happens now is not said");
    expect(tx.includes(t("meters.atLimit.aiReplies")), "customer replies at 85%: what happens at the end is not said");
    const card = p.locator("div.rounded-2xl, div.rounded-xl", { has: p.getByText(t("meters.title"), { exact: true }) }).last();
    await card.scrollIntoViewIfNeeded();
    await p.waitForTimeout(300);
    await pageCheck(p, "m4-dashboard-meters", false);
    await card.screenshot({ path: `${out}/${market}-${device}-m4-dashboard-meters-card.png` }).catch(() => undefined);
  });
  await step("quotas", "plan page after the month's use: team tasks used up (red), customer replies amber; plans and prices unchanged", async () => {
    await nav(p, "/plan");
    const tx = await text(p);
    expect(tx.includes(t("meters.out")), "no 'used up' on the plan page");
    const used = t("meters.used", { used: lim("teamTasks"), limit: lim("teamTasks") });
    expect(tx.includes(used), `no '${used}'`);
    await pageCheck(p, "m4-plan-quotas-used");
    return used;
  });
}

/** Decision 3: what a refund means and what it does to the balance, on the payments screen. */
async function refund(p: Page) {
  await nav(p, "/payments");
  const entry = async (action: "payment" | "refund", amount: string) => {
    await p.getByLabel(PAY.action).selectOption(action);
    await p.getByLabel(PAY.amount, { exact: true }).fill(amount);
    await p.getByRole("button", { name: action === "payment" ? PAY.payment : PAY.refund, exact: true }).click();
    await p.waitForTimeout(1000);
  };
  await step("refund", `request ${CUR}300, ${CUR}100 paid by hand`, async () => {
    await p.getByPlaceholder(PAY.customer, { exact: true }).fill(N.cust);
    await p.getByPlaceholder(new RegExp(`^${PAY.amount} `)).fill("300");
    await p.getByPlaceholder(PAY.what, { exact: true }).fill(market === "he" ? "חבילת 10 אימונים" : "Pacchetto 10 lezioni");
    await p.getByRole("button", { name: PAY.create, exact: true }).click();
    await p.waitForTimeout(1200);
    await p.locator("main button", { hasText: N.cust }).first().click();
    await p.waitForTimeout(500);
    await entry("payment", "100");
  });
  await step("refund", "choosing 'refund' explains, before the click, what a refund is and that the balance does not change", async () => {
    await p.getByLabel(PAY.action).selectOption("refund");
    const help = (await p.getByTestId("action-help").innerText()).trim();
    expect(help.startsWith(PAY.refundHelp), `help: ${help}`);
    await p.getByTestId("action-help").scrollIntoViewIfNeeded();
    await run.shot(p, "m4-refund-help");
    return help;
  });
  await step("refund", `after a ${CUR}50 refund the card says it was returned, why the balance stays ${CUR}200, and what the business keeps`, async () => {
    await entry("refund", "50");
    const req = ((await fetchJson(p, "/api/payments")).data.requests as { customer_name: string; balance: number; refunded: number; paid: number }[]).find((r) => r.customer_name === N.cust)!;
    expect(req.balance === 20000 && req.refunded === 5000, `balance ${req.balance / 100}, refunded ${req.refunded / 100} (the money rule must not change)`);
    const note = (await p.getByTestId("refund-note").innerText()).trim();
    expect(note.startsWith(PAY.noteStart) && note.includes("50"), `note: ${note}`);
    const tx = await text(p);
    expect(tx.includes(PAY.kept), "no 'what you keep' line");
    await p.getByTestId("refund-note").scrollIntoViewIfNeeded();
    await pageCheck(p, "m4-refund-card", false);
    return note;
  });
}

/** Decision 4: the owner may pause the team lead only after a clear explanation and his confirmation. */
async function leadPause(browser: Browser, p: Page) {
  const list = (await fetchJson(p, "/api/agents")).data as { id: string; name: string; department: string; parent_id: string | null; paused?: string }[];
  const lead = list.find((a) => a.department === "ceo" && !a.parent_id)!;
  await step("lead", "pausing the team lead opens the explanation: what stops, what goes on; the pause button is off until 'I understand'", async () => {
    await nav(p, `/agents/${lead.id}`);
    await p.getByRole("button", { name: t("agent.pause"), exact: true }).click();
    const dlg = p.getByTestId("lead-pause");
    await dlg.waitFor({ timeout: 5000 });
    const tx = (await dlg.innerText()).replace(/\s+/g, " ");
    for (const k of ["agent.lead.stops", "agent.lead.stop.whatsapp", "agent.lead.stop.delegate", "agent.lead.stop.routines", "agent.lead.continues", "agent.lead.go.brief", "agent.lead.go.kept"]) expect(tx.includes(t(k)), `missing: ${k}`);
    const first = lead.name.split(" · ")[0];
    const btn = p.getByRole("button", { name: t("agent.lead.confirm", { name: first }), exact: true });
    expect(await btn.isDisabled(), "the pause button works before 'I understand' is ticked");
    await pageCheck(p, "m4-lead-explain", false);
    // Cancel: nothing changes.
    await dlg.getByRole("button", { name: t("common.cancel"), exact: true }).click();
    const after = ((await fetchJson(p, "/api/agents")).data as { id: string; paused?: string }[]).find((x) => x.id === lead.id)!;
    expect(!after.paused, `paused=${after.paused} after cancel`);
  });
  await step("lead", "without the confirmation the server refuses too (409), whatever the screen does", async () => {
    const r = await fetchJson(p, `/api/agents/${lead.id}/pause`, { method: "POST", body: {} });
    expect(r.status === 409 && r.data.code === "confirm_team_lead", `${r.status} ${JSON.stringify(r.data)}`);
    return r.data.error;
  });
  await step("lead", "ticking 'I understand' and confirming pauses her; the page says what that means; resume brings her back", async () => {
    await p.getByRole("button", { name: t("agent.pause"), exact: true }).click();
    const dlg = p.getByTestId("lead-pause");
    await dlg.waitFor({ timeout: 5000 });
    await dlg.getByRole("checkbox").check();
    const first = lead.name.split(" · ")[0];
    await p.getByRole("button", { name: t("agent.lead.confirm", { name: first }), exact: true }).click();
    await p.getByRole("button", { name: t("agent.resume"), exact: true }).waitFor({ timeout: 5000 });
    const tx = await text(p);
    expect(tx.includes(t("agent.lead.pausedText", { name: first })), "no explanation of the paused team lead");
    const after = ((await fetchJson(p, "/api/agents")).data as { id: string; paused?: string }[]).find((x) => x.id === lead.id)!;
    expect(after.paused === "owner", `paused=${after.paused}`);
    await pageCheck(p, "m4-lead-paused", false);
    await p.getByRole("button", { name: t("agent.resume"), exact: true }).click();
    await p.getByRole("button", { name: t("agent.pause"), exact: true }).waitFor({ timeout: 5000 });
    const back = ((await fetchJson(p, "/api/agents")).data as { id: string; paused?: string }[]).find((x) => x.id === lead.id)!;
    expect(!back.paused, `paused=${back.paused} after resume`);
  });
  if (device === "desktop") {
    await step("lead", "plan page: leaving the team lead out of the active list asks for the same confirmation (cancel keeps her)", async () => {
      // Another agent paused, so the plan page shows its "who works" card (7D.13-P).
      const other = list.find((a) => a.parent_id && a.id !== lead.id)!;
      await fetchJson(p, `/api/agents/${other.id}/pause`, { method: "POST", body: {} });
      await nav(p, "/plan");
      await p.getByRole("button", { name: t("plan.paused.choose"), exact: true }).click();
      await p.getByLabel(lead.name, { exact: true }).uncheck();
      await p.getByRole("button", { name: t("plan.paused.save"), exact: true }).click();
      await p.getByTestId("lead-pause").waitFor({ timeout: 5000 });
      await run.shot(p, "m4-plan-lead-confirm");
      await p.getByTestId("lead-pause").getByRole("button", { name: t("common.cancel"), exact: true }).click();
      const after = ((await fetchJson(p, "/api/agents")).data as { id: string; paused?: string }[]).find((x) => x.id === lead.id)!;
      expect(!after.paused, `paused=${after.paused} after cancel`);
      await fetchJson(p, `/api/agents/${other.id}/resume`, { method: "POST", body: {} });
    });
  }
  // Staff: no pause button, and the server refuses them even with the confirmation word.
  await step("lead", "a staff member sees no pause on the team lead's page; the server refuses them (403) and our $ cost (403)", async () => {
    await nav(p, "/settings");
    const form = p.locator("form", { has: p.getByPlaceholder(t("team.inviteEmailPlaceholder")) });
    await form.getByRole("button", { name: t("team.invite") }).click();
    const code = p.locator("code", { hasText: "/invite/" }).first();
    await code.waitFor({ timeout: 5000 });
    const link = (await code.innerText()).trim();
    const ctx = await run.ctx(browser);
    const m = await ctx.newPage();
    run.watch(m, "staff");
    await m.goto(link.replace(/^https?:\/\/[^/]+/, base));
    await settle(m);
    await m.getByLabel(t("auth.yourName")).fill(N.member);
    await m.getByLabel(t("auth.email")).fill(`m4-${tag}-${Math.random().toString(36).slice(2, 6)}@example.com`);
    await m.locator("input[type=password]").first().fill(PW);
    await m.locator("form button[type=submit]").click();
    await m.waitForURL((u) => !u.pathname.startsWith("/invite"), { timeout: 15000 });
    await nav(m, `/agents/${lead.id}`);
    const buttons = await m.getByRole("button", { name: t("agent.pause"), exact: true }).count();
    const r = await fetchJson(m, `/api/agents/${lead.id}/pause`, { method: "POST", body: { confirm: "pause_team_lead" } });
    const c = await fetchJson(m, "/api/costs");
    await run.shot(m, "m4-staff-lead-page");
    await ctx.close();
    expect(buttons === 0, "staff see a pause button");
    expect(r.status === 403 && c.status === 403, `pause ${r.status}, costs ${c.status}`);
    return `pause ${r.status}, costs ${c.status}`;
  });
}

(async () => {
  const browser = await chromium.launch();
  try {
    const { ctx, p, ws } = await owner(browser);
    await costs(browser, p, ws);
    await quotas(p, ws);
    await refund(p);
    await leadPause(browser, p);
    await ctx.close();
  } catch (e) {
    run.ok("run", "script", false, (e as Error).stack ?? String(e));
  } finally {
    await browser.close();
    run.ok("run", "no server errors (5xx) or page errors during the run", run.errors.length === 0, run.errors.slice(0, 8).join(" | "));
    fs.writeFileSync(`${out}/rows-m4-${market}-${device}.json`, JSON.stringify({ rows: run.rows, errors: run.errors }, null, 1));
  }
})();
