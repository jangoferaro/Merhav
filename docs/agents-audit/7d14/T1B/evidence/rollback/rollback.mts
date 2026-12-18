// Production code (d6903c8) opens a database the new code already upgraded: does it start, sign in, list and book?
import type { AddressInfo } from "node:net";
const [, , prodDir, manifestPath] = process.argv;
const fs = await import("node:fs");
const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const { createApp } = await import(`${prodDir}/server/index.ts`);
const { db } = await import(`${prodDir}/server/db.ts`);
const server = createApp().listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
let cookie = "";
const call = async (p: string, body?: unknown, method?: string) => {
  const r = await fetch(base + p, { method: method ?? (body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
  return { status: r.status, json: await r.json().catch(() => null) as any };
};
const out: Record<string, unknown> = {};
for (const b of m.businesses) {
  cookie = "";
  const login = await call("/api/auth/login", { email: b.ownerEmail, password: "Qa-Strong-Pass-9271!x" });
  const agents = await call("/api/agents");
  const cal = await call("/api/calendar");
  const day = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  const book = await call("/api/calendar/bookings", { customer_name: "Rollback test", phone: "+972500009999", date: day, time: "12:00" });
  const again = await call("/api/calendar/bookings", { customer_name: "Rollback test 2", phone: "+972500009998", date: day, time: "12:00" });
  const outbox = await call("/api/outbox");
  out[b.key] = { login: login.status, agents: [agents.status, (Array.isArray(agents.json) ? agents.json : agents.json?.agents)?.length], calendar: cal.status, book: book.status, sameSlotAgain: again.status, outbox: outbox.status };
}
console.log(JSON.stringify(out));
console.log("integrity:", JSON.stringify(db().prepare("PRAGMA integrity_check").get()));
server.close();
