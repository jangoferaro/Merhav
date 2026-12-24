/**
 * 7D.14 T1B: builds a realistic DUMMY database with the PRODUCTION code (d6903c8), the version the live
 * sites run. Nothing here is real: invented businesses, people, phones (+97250000xxxx / +39300000xxxx),
 * e-mails at example.com. No network (run.sh sends outbound HTTP(S) to a dead proxy), no keys.
 *
 * Usage (from run.sh): cd <prod checkout> && VITEST=1 MARKET=he DATA_DIR=<dir> tsx seedProd.mts <prodDir> <market> <manifest.json>
 *
 * Built through the production HTTP API where the API exists (register, invite + accept, team and
 * template install, calendar settings, bookings, agent edits, routines on/off, apps and records), and by
 * SQL where production fills the table from a live provider or a model (conversations and messages,
 * activity, usage, opted-out contacts, outbox, subscriptions).
 */
import fs from "node:fs";
import type { AddressInfo } from "node:net";

const [, , prodDir, market, manifestPath] = process.argv;
if (!prodDir || (market !== "he" && market !== "it") || !manifestPath) throw new Error("usage: seedProd.mts <prodDir> <he|it> <manifest.json>");
if (process.env.MARKET !== market) throw new Error("MARKET env must match");

const { createApp } = await import(`${prodDir}/server/index.ts`);
const { db } = await import(`${prodDir}/server/db.ts`);
const he = market === "he";
const DAY = 864e5;
const T0 = Date.now();
const phone = (n: number) => (he ? `+9725000${String(n).padStart(5, "0")}` : `+39300${String(n).padStart(7, "0")}`);
const PASS = "Qa-Strong-Pass-9271!x";

const server = createApp().listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const jar: Record<string, string> = {};
async function call(who: string, path: string, opts: { method?: string; body?: unknown } = {}) {
  const res = await fetch(base + path, {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.${Object.keys(jar).length}.1`, ...(jar[who] ? { cookie: jar[who] } : {}) },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const set = res.headers.get("set-cookie");
  if (set) jar[who] = set.split(";")[0];
  const json = await res.json().catch(() => null);
  if (res.status >= 400) throw new Error(`${who} ${opts.method ?? "?"} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json as any;
}

const manifest: any = { market, builtAt: T0, prodCommit: "d6903c8", businesses: [] as any[] };

let bizIndex = 0;
/** One business: owner registers, staff join by invite, team/template, calendar, data. */
async function business(spec: { key: string; name: string; template?: string; team: boolean; extraAgents?: number; plan: "starter" | "pro" | "business" | "free" | "trial"; staff: { role: "owner" | "member"; name: string }[] }) {
  const bi = ++bizIndex;
  const ph = (k: number) => phone(bi * 100 + k);
  const owner = `${spec.key}-owner`;
  const email = `${spec.key}-${market}-owner@example.com`;
  await call(owner, "/api/auth/register", { body: { name: he ? "בעלת העסק " + spec.key : "Titolare " + spec.key, email, password: PASS, workspaceName: spec.name, locale: market } });
  const me = await call(owner, "/api/me");
  const ws: string = me.workspace?.id ?? me.workspaceId ?? me.currentWorkspace?.id;
  if (!ws) throw new Error("no workspace id in /api/me: " + JSON.stringify(me).slice(0, 300));
  db().prepare("UPDATE users SET email_verified = 1 WHERE email = ?").run(email);
  db().prepare("UPDATE workspaces SET trial_full = 1 WHERE id = ?").run(ws);
  const b: any = { key: spec.key, ws, ownerEmail: email, staff: [] as any[], plan: spec.plan };

  if (spec.team) await call(owner, "/api/aiteam/install", { body: {} });
  if (spec.template) await call(owner, `/api/templates/${spec.template}/install`, { body: {} });
  // The owner's own agents, made on the trial (Pro allowance).
  for (let i = 0; i < (spec.extraAgents ?? 0); i++)
    await call(owner, "/api/agents", { body: { name: (he ? "העוזרת שלי " : "La mia assistente ") + (i + 1), role: "specialist", description: "owner-made", instructions: he ? "עוני על שאלות על המחירון." : "Rispondi sulle domande del listino.", tools: ["knowledge"] } });

  // Staff by invite (co-owner and members), with their own sessions.
  for (const [i, s] of spec.staff.entries()) {
    const sEmail = `${spec.key}-${market}-staff${i}@example.com`;
    const inv = await call(owner, "/api/team/invites", { body: { email: sEmail, role: s.role } });
    const token = String(inv.link).split("/invite/")[1];
    const who = `${spec.key}-staff${i}`;
    await call(who, `/api/invites/${token}/accept`, { body: { name: s.name, email: sEmail, password: PASS } });
    const uid = (db().prepare("SELECT id FROM users WHERE email = ?").get(sEmail) as { id: string }).id;
    b.staff.push({ email: sEmail, role: s.role, userId: uid });
  }

  // Calendar: on, the owner's hours, reminders and wait list.
  const week = Array.from({ length: 7 }, (_, d) => (d === 6 ? [] : [{ start: "09:00", end: "18:00" }]));
  await call(owner, "/api/calendar/settings", { method: "PUT", body: { enabled: true, slotMinutes: 45, stepMinutes: 15, bufferMinutes: 10, minNoticeHours: 0, maxDaysAhead: 60, weekly: week, reminders: true, waitlist: true, recall: true, recallWeeks: 6 } });
  const day = (n: number) => new Date(T0 + n * DAY).toISOString().slice(0, 10);
  const bookings: any[] = [];
  for (const [n, time, k] of [[2, "10:00", 1], [2, "11:00", 2], [5, "09:30", 3], [9, "16:00", 4]] as const) {
    const bk = await call(owner, "/api/calendar/bookings", { body: { customer_name: (he ? "לקוחה " : "Cliente ") + k, phone: ph(k), date: day(n), time, service: he ? "תספורת" : "Taglio", notes: k === 3 ? (he ? "אלרגית לאמוניה" : "Allergica all'ammoniaca") : "" } });
    bookings.push(bk.id ?? bk.booking?.id);
  }
  // One future booking cancelled by the owner.
  await call(owner, `/api/calendar/bookings/${bookings[1]}`, { method: "PATCH", body: { status: "cancelled" } });
  // Past bookings (history), written as production stores them: confirmed in the past, one no-show, one reviewed.
  const insB = db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, notes, starts_at, ends_at, status, source, conversation_id, reminder_at, created_at, review_asked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  for (const [k, ago, status, review] of [[11, 30, "confirmed", 1], [12, 14, "confirmed", 0], [13, 7, "no_show", 0], [14, 3, "cancelled", 0]] as const) {
    const id = `past-${spec.key}-${k}`;
    const st = T0 - ago * DAY;
    insB.run(id, ws, he ? "צבע" : "Colore", (he ? "לקוח ותיק " : "Cliente storico ") + k, ph(k), "", "", st, st + 45 * 60e3, status, "owner", null, st - DAY, st - 40 * DAY, review ? st + DAY : null);
    bookings.push(id);
  }
  b.bookings = bookings;

  // Agents: owner edits (rename, own instruction line, a permission taken away), one widget off.
  const list = await call(owner, "/api/agents");
  const agents: any[] = Array.isArray(list) ? list : list.agents;
  b.agentCount = agents.length;
  if (spec.team && agents.length >= 3) {
    const pick = (i: number) => agents[i];
    const [a1, a2, a3] = [pick(3), pick(5), pick(7)];
    const put = async (a: any, patch: any) =>
      call(owner, `/api/agents/${a.id}`, { method: "PUT", body: { name: a.name, role: a.role, parent_id: a.parent_id, description: a.description, instructions: a.instructions, tools: a.tools, rules: a.rules, widget_enabled: a.widget_enabled, greeting: a.greeting, department: a.department, ...patch } });
    await put(a1, { name: he ? "סיון · של נעמה" : "Sara · di Anna" });
    await put(a2, { instructions: a2.instructions + (he ? "\nבעלת העסק: לא לשלוח הודעות בשבת." : "\nTitolare: niente messaggi la domenica.") });
    await put(a3, { tools: a3.tools.filter((t: string) => t !== "messaging" && t !== "email") });
    b.edits = { renamed: a1.id, ownLine: a2.id, toolsCut: { id: a3.id, tools: a3.tools.filter((t: string) => t !== "messaging" && t !== "email") } };
  }

  // Routines: the team's routines are installed; the owner switches one off and adds one of her own.
  const routines = (await call(owner, "/api/routines")) as any[];
  if (routines.length) await call(owner, `/api/routines/${routines[0].id}`, { method: "PATCH", body: { enabled: false } });
  if (agents.length) {
    await call(owner, "/api/routines", { body: { agent_id: agents[0].id, name: he ? "סיכום יומי שלי" : "Il mio riepilogo", prompt: he ? "סכם לי את היום" : "Riassumi la giornata", every_minutes: 1440 } }).catch((e) => (b.routineAddError = String(e.message).slice(0, 200)));
  }

  // An app with records.
  const apps = await call(owner, "/api/apps").catch(() => []);
  const appList: any[] = Array.isArray(apps) ? apps : apps?.apps ?? [];
  if (appList.length) {
    const spec2 = (await call(owner, `/api/apps/${appList[0].id}`)).spec;
    const ent = spec2.entities[0];
    const fill = (f: any, i: number) => (f.type === "number" ? i + 1 : f.type === "date" ? day(10 + i) : f.type === "email" ? `rec${i}@example.com` : f.type === "phone" ? ph(40 + i) : f.type === "select" ? f.options?.[0] ?? "" : f.type === "boolean" ? true : `Dummy ${f.key} ${i}`);
    for (let i = 0; i < 3; i++) {
      const data: any = {};
      for (const f of ent.fields) data[f.key] = fill(f, i);
      await call(owner, `/api/apps/${appList[0].id}/records`, { body: { entity: ent.key, data } });
    }
  }

  // Customers and history, as production writes them from live channels.
  const ins = (sql: string, ...v: unknown[]) => db().prepare(sql).run(...(v as any[]));
  ins("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, consent_text, opted_out_at) VALUES (?,?,?,?,?,?,?)", ws, ph(21), "Opted in", "booking", T0 - 20 * DAY, "yes", null);
  ins("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, consent_text, opted_out_at) VALUES (?,?,?,?,?,?,?)", ws, ph(22), "Opted out", "booking", T0 - 20 * DAY, "yes", T0 - 2 * DAY);
  ins("INSERT INTO do_not_call (phone, workspace_id, created_at) VALUES (?,?,?)", ph(23), ws, T0 - DAY);
  const front = agents.find((a) => a.widget_enabled) ?? agents[0];
  if (front) {
    for (const [i, mode] of [[1, "ai"], [2, "human"]] as const) {
      const cid = `conv-${spec.key}-${i}`;
      ins("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at, mode, handoff_summary, contact) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", cid, ws, front.id, "customer", "whatsapp", ph(30 + i), "Dummy chat " + i, T0 - 5 * DAY, T0 - 4 * DAY, mode, mode === "human" ? "wants a person" : "", ph(30 + i));
      ins("INSERT INTO messages (conversation_id, role, content, created_at, author) VALUES (?,?,?,?,?)", cid, "user", he ? "היי, אפשר תור למחר?" : "Ciao, posso prenotare per domani?", T0 - 5 * DAY, "");
      ins("INSERT INTO messages (conversation_id, role, content, created_at, author) VALUES (?,?,?,?,?)", cid, "assistant", he ? "בטח, יש 10:00 או 11:00." : "Certo, alle 10:00 o alle 11:00.", T0 - 5 * DAY + 1000, "");
    }
    ins("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, subject, body, status, created_at) VALUES (?,?,?,?,?,?,?,?)", ws, front.id, "whatsapp", ph(31), "", he ? "תזכורת לתור מחר ב-10:00" : "Promemoria: domani alle 10:00", "pending", T0 - 3600e3);
    ins("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, subject, body, status, created_at, sent_at) VALUES (?,?,?,?,?,?,?,?,?)", ws, front.id, "whatsapp", ph(32), "", he ? "תודה שביקרת" : "Grazie della visita", "sent", T0 - 2 * DAY, T0 - 2 * DAY + 5000);
    for (let i = 0; i < 6; i++) ins("INSERT INTO activity (workspace_id, agent_id, kind, summary, detail, created_at) VALUES (?,?,?,?,?,?)", ws, front.id, i % 2 ? "message" : "booking", `Dummy activity ${i}`, JSON.stringify({ i }), T0 - (10 - i) * DAY);
    for (let i = 0; i < 8; i++)
      ins("INSERT INTO usage (workspace_id, feature, input_tokens, output_tokens, created_at, cache_read_tokens, cache_write_tokens, web_searches, model) VALUES (?,?,?,?,?,?,?,?,?)", ws, i < 5 ? `agent:${front.id}` : "brief", 3000 + i, 400 + i, T0 - i * DAY, 1000, 200, 0, "claude-opus-4-1");
    ins("INSERT INTO memories (workspace_id, text, created_at) VALUES (?,?,?)", ws, he ? "הלקוחות אוהבים תורים בבוקר" : "I clienti preferiscono la mattina", T0 - DAY);
  }
  // The plan, as production's billing leaves it.
  if (spec.plan === "trial") db().prepare("UPDATE workspaces SET plan = 'free', trial_ends_at = ? WHERE id = ?").run(T0 + 10 * DAY, ws);
  else {
    db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ? WHERE id = ?").run(spec.plan, T0 - 5 * DAY, ws);
    if (spec.plan !== "free")
      ins("INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, failures, next_try, created_at, provider) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", ws, spec.plan, "dummy-token", 12, 2030, "4242", 199, "active", T0 + 25 * DAY, 0, 0, T0 - 5 * DAY, "mock");
  }
  manifest.businesses.push(b);
}

try {
  // A full team on Starter (installed in the trial, then Starter bought): 31+ agents on an 8-agent plan.
  await business({ key: "salon", name: he ? "מספרת הדמה" : "Salone Prova", template: `${market}-beauty`, team: true, plan: "starter", staff: [{ role: "owner", name: he ? "שותפה" : "Socia" }, { role: "member", name: he ? "עובדת" : "Dipendente" }] });
  // A Pro business inside the allowance, and a business still on its trial.
  await business({ key: "studio", name: he ? "סטודיו כושר דמה" : "Palestra Prova", template: `${market}-fitness`, team: false, plan: "pro", staff: [{ role: "member", name: he ? "מאמן" : "Istruttore" }] });
  await business({ key: "trial", name: he ? "עסק בניסיון" : "Attività in prova", team: true, plan: "trial", staff: [] });
  // A business that fell to Free after its trial, with more agents than Free allows.
  await business({ key: "free", name: he ? "עסק חינמי" : "Attività gratuita", template: `${market}-beauty`, team: false, extraAgents: 2, plan: "free", staff: [] });
  manifest.counts = Object.fromEntries(
    (db().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'chunks_fts%'").all() as { name: string }[]).map((t) => [t.name, (db().prepare(`SELECT count(*) AS n FROM "${t.name}"`).get() as { n: number }).n])
  );
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
  console.log("seeded", market, manifest.businesses.map((b: any) => `${b.key}:${b.agentCount} agents, ${b.staff.length} staff`).join("; "));
} finally {
  server.close();
  db().exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db().close();
}
