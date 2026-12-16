// Two server processes on one database file: 60 parallel public bookings for one staff member and slot, split across both.
import fs from "node:fs";
import crypto from "node:crypto";
const inst = JSON.parse(fs.readFileSync("/tmp/claude-0/s/753500139127/scratchpad/qa/install-he.json", "utf8"));
const date = new Date(Date.now() + 15 * 864e5).toISOString().slice(0, 10);
const rs = await Promise.all(Array.from({ length: 60 }, (_, i) => {
  const base = i % 2 ? "http://localhost:3101" : "http://localhost:3103";
  const t0 = performance.now();
  return fetch(`${base}/api/public/booking/${inst.salon.publicToken}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.66.${i}.1` }, body: JSON.stringify({ service: "תספורת", date, time: "13:00", staff: "דנה", customer_name: `Two ${i}`, phone: `+97253${String(1000000 + i)}` }) }).then((r) => ({ s: r.status, ms: performance.now() - t0, port: base.slice(-4) }));
}));
const by = {}; for (const r of rs) by[`${r.port}:${r.s}`] = (by[`${r.port}:${r.s}`] ?? 0) + 1;
// out-of-order provider events through HTTP: refund before its payment
const { DatabaseSync } = await import("node:sqlite");
const d = new DatabaseSync("/tmp/claude-0/s/753500139127/scratchpad/qa/data-he/platform.db", { readOnly: true });
const c = { cookie: inst.freelancer.cookie };
const req = await fetch("http://localhost:3101/api/payments", { method: "POST", headers: { "content-type": "application/json", cookie: c.cookie }, body: JSON.stringify({ customer_name: "Out of order", amount: "300" }) }).then((r) => r.json());
const id = req.request.id; const ws = d.prepare("SELECT workspace_id FROM biz_pay_requests WHERE id = ?").get(id).workspace_id;
const sign = (raw) => crypto.createHmac("sha256", "qa-mock-secret").update(raw).digest("hex");
const hook = async (port, ev) => { const raw = JSON.stringify(ev); const r = await fetch(`http://localhost:${port}/api/pay-hooks/mock`, { method: "POST", headers: { "content-type": "application/json", "x-mock-signature": sign(raw) }, body: raw }); return (await r.json()).state; };
const tag = Date.now().toString(36);
const refund = await hook(3103, { id: `evt_ooo_r_${tag}`, type: "refund.succeeded", account: ws, created: Date.now(), data: { request_id: id, payment_id: `p_ooo_${tag}`, amount_minor: 10000, currency: "ILS" } });
const pay = await hook(3101, { id: `evt_ooo_p_${tag}`, type: "payment.succeeded", account: ws, created: Date.now() - 1000, data: { request_id: id, payment_id: `p_ooo_${tag}`, amount_minor: 30000, currency: "ILS" } });
const view = await fetch(`http://localhost:3101/api/payments/${id}`, { headers: { cookie: c.cookie } }).then((r) => r.json());
console.log(JSON.stringify({ twoProcesses60: by, wins: rs.filter((r) => r.s === 200).length, p95: Math.round(rs.map((r) => r.ms).sort((a, b) => a - b)[57]), outOfOrder: { refundFirst: refund, thenPayment: pay, status: view.request.status, paid: view.request.paid, refunded: view.request.refunded, balance: view.request.balance } }));
