import { Client, must } from "./lib.mjs";
import fs from "node:fs";
const [, , base, market] = process.argv;
const inst = JSON.parse(fs.readFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, "utf8"));
const out = {};
const stats = (rs) => { const ms = rs.map((r) => r.ms).sort((a, b) => a - b); const by = {}; for (const r of rs) by[r.status] = (by[r.status] ?? 0) + 1; return { statuses: by, p50: Math.round(ms[Math.floor(ms.length / 2)]), p95: Math.round(ms[Math.floor(ms.length * 0.95)]), max: Math.round(ms.at(-1)) }; };
// stays: 30 parallel for the same nights in one unit
const bnb = new Client(base); bnb.cookie = inst.bnb.cookie;
const ci = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10), co = new Date(Date.now() + 93 * 864e5).toISOString().slice(0, 10);
const unit = market === "he" ? "בקתת האלון" : "Camera Rosa";
let rs = await Promise.all(Array.from({ length: 30 }, (_, i) => bnb.post("/api/calendar/stays", { unit, guest_name: `Stay load ${i}`, adults: 2, check_in: ci, check_out: co })));
out.stays30_sameNights = { ...stats(rs), wins: rs.filter((r) => r.status === 200).length, refusal: rs.find((r) => r.status !== 200)?.data?.error?.slice(0, 100) };
// class: capacity 3, 12 parallel public seat bookings
const salon = new Client(base); salon.cookie = inst.salon.cookie;
const day = new Date(Date.now() + 6 * 864e5); const date = day.toISOString().slice(0, 10);
const cls = market === "he" ? "סדנת צמות" : "Corso trecce";
must(await salon.post("/api/calendar/services", { name: cls, minutes: 60, capacity: 3, waitlist: true, session_times: [{ day: day.getUTCDay(), time: "17:00" }] }), "class");
rs = await Promise.all(Array.from({ length: 12 }, (_, i) => {
  const t0 = performance.now();
  return fetch(`${base}/api/public/booking/${inst.salon.publicToken}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.88.${market === "he" ? 1 : 2}.${i + 1}` }, body: JSON.stringify({ service: cls, date, time: "17:00", customer_name: `Seat ${i}`, phone: `+3933312${String(10000 + i)}` }) }).then(async (r) => ({ status: r.status, ms: performance.now() - t0, data: await r.json().catch(() => null) }));
}));
out.class12_capacity3 = { ...stats(rs), wins: rs.filter((r) => r.status === 200).length, refusal: rs.find((r) => r.status !== 200)?.data?.error?.slice(0, 100) };
console.log(JSON.stringify(out));
fs.writeFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/load2-${market}.json`, JSON.stringify(out, null, 1));
