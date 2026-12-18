import { Client, must } from "./lib.mjs";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
const [, , base, market, dataDir] = process.argv;
const inst = JSON.parse(fs.readFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, "utf8"));
const d = new DatabaseSync(`${dataDir}/platform.db`);
d.prepare("UPDATE users SET email_verified = 1 WHERE email = ?").run(inst.salon.email); // as if the owner clicked the link in the e-mail
const o = new Client(base); o.cookie = inst.salon.cookie;
const inv = await o.post("/api/team/invites", { email: "", role: "member" });
console.log("invite", inv.status, JSON.stringify(inv.data).slice(0, 200)); const link = inv.data.link ?? JSON.stringify(inv.data);
const token = String(link).split("/invite/")[1];
const m = new Client(base);
must(await m.post(`/api/invites/${token}/accept`, { name: market === "he" ? "עובדת" : "Collaboratrice", email: `member-${market}-${Date.now()}@example.com`, password: "Qa-Strong-Pass-9271!x" }), "accept");
const r = { setup: (await m.get("/api/calendar/setup")).status, addStaff: (await m.post("/api/calendar/staff", { name: "X" })).status, timeoff: (await m.post("/api/calendar/timeoff", { from_date: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) })).status, payments: (await m.get("/api/payments")).status, paymentsErr: (await m.get("/api/payments")).data.error };
fs.writeFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/member-${market}.json`, JSON.stringify({ cookie: m.cookie, ...r }));
console.log(JSON.stringify(r));
