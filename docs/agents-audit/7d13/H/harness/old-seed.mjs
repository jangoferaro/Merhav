import { Client, must } from "./lib.mjs";
import fs from "node:fs";
const [, , base, market] = process.argv;
const weekAll = Array.from({ length: 7 }, () => [{ start: "09:00", end: "18:00" }]);
const c = new Client(base);
const email = `old-${market}@example.com`;
must(await c.post("/api/auth/register", { name: market === "he" ? "בעלת עסק ותיק" : "Titolare storico", email, password: "Qa-Strong-Pass-9271!x", workspaceName: market === "he" ? "מספרה ותיקה" : "Salone storico", locale: market }), "reg");
must(await c.post("/api/aiteam/install", {}), "team");
must(await c.post(`/api/templates/${market}-beauty/install`, {}), "tpl");
must(await c.put("/api/calendar/settings", { enabled: true, slotMinutes: 45, stepMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 60, weekly: weekAll, reminders: true, waitlist: true, recall: false, recallWeeks: 6 }), "settings");
const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const bookings = [];
for (const [day, time] of [[2, "10:00"], [2, "11:00"], [5, "09:30"], [7, "16:00"]]) bookings.push(must(await c.post("/api/calendar/bookings", { customer_name: `Old customer ${day}-${time}`, phone: "+972501112233", date: d(day), time }), "booking"));
const cal = must(await c.get("/api/calendar"), "cal");
const pub = new Client(base);
const pb = await pub.post(`/api/public/booking/${cal.publicToken}`, { customer_name: "Old public", phone: "+972501119999", date: d(3), time: "12:00" });
const apps = must(await c.get("/api/apps"), "apps");
const app = (Array.isArray(apps) ? apps : apps.apps)[0];
const spec = must(await c.get(`/api/apps/${app.id}`), "app").spec;
const ent = spec.entities.find((e) => e.key === "clients") ?? spec.entities[0];
const recs = [];
const fill = (f, i) => f.type === "number" ? i + 1 : f.type === "date" ? d(10 + i) : f.type === "email" ? `old${i}@example.com` : f.type === "phone" ? `+97250000000${i}` : f.type === "select" ? (f.options?.[0] ?? "") : f.type === "boolean" ? true : `Old ${f.key} ${i}`;
for (let i = 0; i < 3; i++) { const data = {}; for (const f of ent.fields) data[f.key] = fill(f, i); recs.push(must(await c.post(`/api/apps/${app.id}/records`, { entity: ent.key, data }), "rec").id); }
const agents = must(await c.get("/api/agents"), "agents");
const list = Array.isArray(agents) ? agents : agents.agents;
const edits = {};
for (const key of ["reputation", "collections", "reminders"]) {
  const a = list.find((x) => x.catalog_key === key);
  if (!a) { edits[key] = "missing"; continue; }
  const body = { name: key === "collections" ? (market === "he" ? "סיון · הגבייה של נעמה" : "Sara · incassi di Anna") : a.name, role: a.role, parent_id: a.parent_id, description: a.description, instructions: a.instructions + (key === "reputation" ? (market === "he" ? "\nבעלת העסק: לבקש ביקורת רק אחרי הטיפול השני." : "\nTitolare: chiedi la recensione solo dopo il secondo trattamento.") : ""), tools: key === "reminders" ? a.tools.filter((t) => t !== "messaging") : a.tools, rules: a.rules, widget_enabled: a.widget_enabled, greeting: a.greeting, department: a.department };
  must(await c.put(`/api/agents/${a.id}`, body), "edit " + key);
  edits[key] = { id: a.id, name: body.name, tools: body.tools };
}
const out = { email, cookie: c.cookie, publicToken: cal.publicToken, bookings: bookings.map((b) => ({ id: b.id, starts_at: b.starts_at })), publicBooking: pb.status, app: app.id, entity: ent.key, recs, edits, agentCount: list.length };
fs.writeFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/old-${market}.json`, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, cookie: undefined }));
