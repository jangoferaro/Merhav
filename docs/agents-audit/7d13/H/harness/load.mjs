import { Client } from "./lib.mjs";
import fs from "node:fs";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
const [, , base, market, dataDir] = process.argv;
const inst = JSON.parse(fs.readFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, "utf8"));
const stats = (arr) => { const ms = arr.map((r) => r.ms).sort((a, b) => a - b); const by = {}; for (const r of arr) by[r.status] = (by[r.status] ?? 0) + 1; return { statuses: by, p50: Math.round(ms[Math.floor(ms.length / 2)]), p95: Math.round(ms[Math.floor(ms.length * 0.95)]), max: Math.round(ms.at(-1)) }; };
const run = process.argv[5] ?? "1"; const day = new Date(Date.now() + (3 + Number(run)) * 864e5); const date = day.toISOString().slice(0, 10);
const out = { date };
async function publicBurst(biz, n, body, label) {
  const tok = inst[biz].publicToken;
  const rs = await Promise.all(Array.from({ length: n }, (_, i) => {
    const t0 = performance.now();
    return fetch(`${base}/api/public/booking/${tok}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.9.${Math.floor(i / 250)}.${i % 250 + 1}` }, body: JSON.stringify({ ...body, customer_name: `Load ${i}`, phone: `+97250${String(1000000 + i)}` }) })
      .then(async (r) => ({ status: r.status, ms: performance.now() - t0, data: await r.json().catch(() => null) }));
  }));
  out[label] = { ...stats(rs), wins: rs.filter((r) => r.status === 200).length, sampleRefusal: rs.find((r) => r.status !== 200)?.data?.error?.slice(0, 120) };
}
async function ownerBurst(biz, n, body, label) {
  const c = new Client(base); c.cookie = inst[biz].cookie;
  const rs = await Promise.all(Array.from({ length: n }, (_, i) => c.post("/api/calendar/bookings", { ...body, customer_name: `Owner load ${i}`, phone: `+97252${String(1000000 + i)}` })));
  out[label] = { ...stats(rs), wins: rs.filter((r) => r.status === 200).length, sampleRefusal: rs.find((r) => r.status !== 200)?.data?.error?.slice(0, 120) };
}
const staff1 = market === "he" ? "דנה" : "Giulia";
const svc = market === "he" ? "תספורת" : "Taglio";
await publicBurst("salon", 50, { service: svc, date, time: "10:00", staff: staff1 }, "public50_sameStaffSameSlot");
await publicBurst("salon", 50, { service: svc, date, time: "12:00" }, "public50_anyStaffSameSlot(expect2)");
await publicBurst("freelancer", 50, { service: market === "he" ? "פגישת ייעוץ" : "Consulenza", date, time: "11:00" }, "public50_freelancerSameSlot");
await ownerBurst("salon", 50, { service: svc, date, time: "14:00", staff: staff1 }, "owner50_sameStaffSameSlot");
// webhook duplicates
const db = new DatabaseSync(`${dataDir}/platform.db`, { readOnly: true });
const reqId = inst.salon.payReq.id;
const wsId = db.prepare("SELECT workspace_id FROM biz_pay_requests WHERE id = ?").get(reqId).workspace_id;
const cur = inst.salon.payCurrency;
const sign = (raw) => crypto.createHmac("sha256", "qa-mock-secret").update(raw).digest("hex");
const hook = async (ev) => { const raw = JSON.stringify(ev); const t0 = performance.now(); const r = await fetch(`${base}/api/pay-hooks/mock`, { method: "POST", headers: { "content-type": "application/json", "x-mock-signature": sign(raw) }, body: raw }); return { status: r.status, ms: performance.now() - t0, data: await r.json().catch(() => null) }; };
const ev = { id: `evt_load_1_${run}`, type: "payment.succeeded", account: wsId, created: Date.now(), data: { request_id: reqId, payment_id: `pay_load_1_${run}`, amount_minor: 5000, currency: cur } };
let rs = await Promise.all(Array.from({ length: 50 }, () => hook(ev)));
out.webhook50_sameEvent = { ...stats(rs), states: rs.reduce((a, r) => ((a[r.data?.state] = (a[r.data?.state] ?? 0) + 1), a), {}) };
rs = await Promise.all(Array.from({ length: 20 }, (_, i) => hook({ ...ev, id: `evt_load_2_${run}_${i}`, data: { ...ev.data, payment_id: `pay_load_2_${run}` } })));
out.webhook20_samePaymentDifferentEventIds = { ...stats(rs), states: rs.reduce((a, r) => ((a[r.data?.state] = (a[r.data?.state] ?? 0) + 1), a), {}) };
rs = await Promise.all(Array.from({ length: 10 }, () => fetch(`${base}/api/pay-hooks/mock`, { method: "POST", headers: { "content-type": "application/json", "x-mock-signature": "bad" }, body: JSON.stringify(ev) }).then((r) => ({ status: r.status, ms: 0 }))));
out.webhook10_badSignature = stats(rs);
const entries = db.prepare("SELECT provider_payment_id p, count(*) n, sum(amount_minor) s FROM biz_pay_entries WHERE request_id = ? AND kind='payment' AND source='provider' GROUP BY provider_payment_id").all(reqId);
out.ledgerAfter = entries;
const dup = db.prepare("SELECT a.id FROM bookings a JOIN bookings b ON a.workspace_id = b.workspace_id AND a.id < b.id AND a.status IN ('confirmed','pending') AND b.status IN ('confirmed','pending') AND a.starts_at < b.ends_at AND b.starts_at < a.ends_at AND (a.staff_id = b.staff_id OR a.staff_id = '' OR b.staff_id = '')").all();
out.overlappingActiveBookings = dup.length;
fs.writeFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/load-${market}.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
