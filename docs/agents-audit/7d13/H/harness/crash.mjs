// Kill the server (SIGKILL on the real node process) while bookings, stays and payment events are in flight; restart; check invariants.
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
const Q = "/tmp/claude-0/s/753500139127/scratchpad/qa";
const W = "/home/user/Merhav/.claude/worktrees/agent-ac4e1156e91099ec6";
const DATA = `${Q}/data-he`; const RUN = Date.now().toString(36); const PORT = 3401; const base = `http://localhost:${PORT}`;
const inst = JSON.parse(fs.readFileSync(`${Q}/install-he.json`, "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function start() {
  const p = spawn(`${Q}/start-code.sh`, [W, "he", String(PORT), DATA], { stdio: ["ignore", fs.openSync(`${Q}/crash.log`, "a"), fs.openSync(`${Q}/crash.log`, "a")] });
  return p;
}
async function up() { for (let i = 0; i < 60; i++) { try { const r = await fetch(base + "/api/me"); if (r.status) return true; } catch {} await sleep(250); } return false; }
function nodePids(rootPid) { const all = [rootPid]; for (let i = 0; i < all.length; i++) { try { all.push(...execSync(`pgrep -P ${all[i]}`).toString().trim().split("\n").filter(Boolean).map(Number)); } catch {} } return all; }
const sign = (raw) => crypto.createHmac("sha256", "qa-mock-secret").update(raw).digest("hex");
const ro = () => new DatabaseSync(`${DATA}/platform.db`, { readOnly: true });
const salonWs = ro().prepare("SELECT workspace_id FROM biz_pay_requests WHERE id = ?").get(inst.salon.payReq.id).workspace_id;
function invariants() {
  const d = ro();
  const r = {};
  r.integrity = d.prepare("PRAGMA integrity_check").get().integrity_check;
  r.overlappingBookings = d.prepare("SELECT count(*) n FROM bookings a JOIN bookings b ON a.workspace_id = b.workspace_id AND a.id < b.id AND a.status IN ('confirmed','pending') AND b.status IN ('confirmed','pending') AND a.starts_at < b.ends_at AND b.starts_at < a.ends_at AND (a.staff_id = b.staff_id OR a.staff_id = '' OR b.staff_id = '') AND a.seats = 1 AND b.seats = 1").get().n;
  r.bookingsWithoutTimes = d.prepare("SELECT count(*) n FROM bookings WHERE ends_at <= starts_at").get().n;
  // a stay is all its nights or none
  const stays = d.prepare("SELECT id, unit_id, check_in, check_out, status FROM stays").all();
  let badStays = 0;
  for (const s of stays) {
    const n = d.prepare("SELECT count(*) n FROM stay_nights WHERE stay_id = ?").get(s.id).n;
    const want = s.status === "cancelled" ? 0 : Math.round((Date.parse(s.check_out) - Date.parse(s.check_in)) / 864e5);
    if (n !== want && s.status !== "completed") badStays++;
  }
  r.stays = stays.length; r.staysWithWrongNights = badStays;
  r.orphanNights = d.prepare("SELECT count(*) n FROM stay_nights WHERE stay_id NOT IN (SELECT id FROM stays)").get().n;
  // payments: every applied payment event has exactly one entry; no entry without its event
  r.appliedEventsWithoutEntry = d.prepare("SELECT count(*) n FROM biz_pay_events e WHERE e.state = 'applied' AND e.type = 'payment.succeeded' AND NOT EXISTS (SELECT 1 FROM biz_pay_entries x WHERE x.provider_payment_id = e.payment_id AND x.kind = 'payment')").get().n;
  r.entriesWithoutEvent = d.prepare("SELECT count(*) n FROM biz_pay_entries x WHERE x.source = 'provider' AND NOT EXISTS (SELECT 1 FROM biz_pay_events e WHERE e.payment_id = x.provider_payment_id AND e.state = 'applied')").get().n;
  r.duplicatePaymentEntries = d.prepare("SELECT count(*) n FROM (SELECT provider_payment_id, count(*) c FROM biz_pay_entries WHERE source='provider' AND kind='payment' GROUP BY provider_payment_id HAVING c > 1)").get().n;
  r.outbox = Object.fromEntries(d.prepare("SELECT status, count(*) n FROM outbox GROUP BY status").all().map((x) => [x.status, x.n]));
  r.requestStatuses = Object.fromEntries(d.prepare("SELECT status, count(*) n FROM biz_pay_requests GROUP BY status").all().map((x) => [x.status, x.n]));
  return r;
}
const results = [];
for (let round = 1; round <= 3; round++) {
  const p = start();
  if (!(await up())) throw new Error("server did not start");
  const pids = nodePids(p.pid);
  const date = new Date(Date.now() + (20 + round) * 864e5).toISOString().slice(0, 10);
  const work = [];
  const t0 = Date.now();
  let stop = false, i = 0;
  const one = (i) => {
    const time = `${String(9 + (i % 8)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`;
    const ci = new Date(Date.now() + (40 + round * 7 + (i % 5)) * 864e5).toISOString().slice(0, 10), co = new Date(Date.parse(ci) + 2 * 864e5).toISOString().slice(0, 10);
    const ev = { id: `evt_crash_${RUN}_${round}_${i % 30}`, type: "payment.succeeded", account: salonWs, created: Date.now(), data: { request_id: inst.salon.payReq.id, payment_id: `pay_crash_${RUN}_${round}_${i % 30}`, amount_minor: 100, currency: "ILS" } };
    const raw = JSON.stringify(ev);
    return Promise.all([
      fetch(`${base}/api/public/booking/${inst.salon.publicToken}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.${round}.${i % 250}.${1 + Math.floor(i / 250)}` }, body: JSON.stringify({ service: "תספורת", date, time, customer_name: `Crash ${round}-${i}`, phone: `+97254${round}${String(100000 + i)}` }) }).then((r) => r.status).catch(() => "conn"),
      fetch(`${base}/api/calendar/stays`, { method: "POST", headers: { "content-type": "application/json", cookie: inst.bnb.cookie }, body: JSON.stringify({ unit: "סוויטת הנוף", guest_name: `Crash guest ${round}-${i}`, adults: 2, check_in: ci, check_out: co }) }).then((r) => r.status).catch(() => "conn"),
      fetch(`${base}/api/pay-hooks/mock`, { method: "POST", headers: { "content-type": "application/json", "x-mock-signature": sign(raw) }, body: raw }).then((r) => r.status).catch(() => "conn"),
    ]);
  };
  const lanes = Array.from({ length: 8 }, async () => { const got = []; while (!stop) got.push(...(await one(i++))); return got; });
  const killAfter = [300, 650, 1000][round - 1];
  await sleep(killAfter);
  for (const pid of pids.reverse()) { try { process.kill(pid, "SIGKILL"); } catch {} }
  stop = true;
  for (const l of lanes) work.push(...(await l));
  const statuses = work;
  const count = statuses.reduce((a, s) => ((a[s] = (a[s] ?? 0) + 1), a), {});
  const afterKill = invariants();
  // restart and replay all webhook events (a provider retries): must be idempotent
  const p2 = start(); await up(); const pids2 = nodePids(p2.pid);
  const replay = [];
  for (let i = 0; i < 30; i++) {
    const ev = { id: `evt_crash_${RUN}_${round}_${i}`, type: "payment.succeeded", account: salonWs, created: Date.now(), data: { request_id: inst.salon.payReq.id, payment_id: `pay_crash_${RUN}_${round}_${i}`, amount_minor: 100, currency: "ILS" } };
    const raw = JSON.stringify(ev);
    replay.push(await fetch(`${base}/api/pay-hooks/mock`, { method: "POST", headers: { "content-type": "application/json", "x-mock-signature": sign(raw) }, body: raw }).then(async (r) => `${r.status}:${(await r.json()).state}`));
  }
  const afterRestart = invariants();
  const me = await fetch(`${base}/api/calendar`, { headers: { cookie: inst.salon.cookie } }).then((r) => r.status);
  for (const pid of pids2.reverse()) { try { process.kill(pid, "SIGTERM"); } catch {} }
  await sleep(1500);
  results.push({ round, killAfterMs: killAfter, inFlightOutcome: count, afterKill, replay: replay.reduce((a, s) => ((a[s] = (a[s] ?? 0) + 1), a), {}), afterRestart, calendarAfterRestart: me });
}
fs.writeFileSync(`${Q}/crash.json`, JSON.stringify(results, null, 1));
console.log(JSON.stringify(results, null, 1));
