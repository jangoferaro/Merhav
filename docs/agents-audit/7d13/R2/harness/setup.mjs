import { Client, must } from "/home/user/Merhav/.claude/worktrees/agent-aae18123aeed50b37/docs/agents-audit/7d13/H/harness/lib.mjs";
import fs from "node:fs";
const base = "http://localhost:5917";
const out = {};
for (const market of ["he", "it"]) {
  const c = new Client(base);
  must(await c.post("/api/auth/register", { name: market === "he" ? "בעלים בדיקה" : "Titolare Prova", email: `r2-${market}-${Date.now()}@example.com`, password: "Qa-Strong-Pass-9271!x", workspaceName: market === "he" ? "סלון דנה" : "Salone Giulia", locale: market }), "register");
  const week = Array.from({ length: 7 }, () => [{ start: "09:00", end: "18:00" }]);
  must(await c.put("/api/calendar/settings", { enabled: true, slotMinutes: 45, stepMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 60, weekly: week, reminders: true, waitlist: true, recall: false, recallWeeks: 6 }), "settings");
  const r = must(await c.post("/api/payments", { customer_name: market === "he" ? "רונית" : "Giulia", customer_contact: market === "he" ? "+972521239999" : "+393331239999", amount: 300 }), "pay");
  must(await c.post(`/api/payments/${r.request.id}/credit`, { amount: 100 }), "credit");
  out[market] = { cookie: c.cookie };
}
fs.writeFileSync("/tmp/claude-0/s/753500139127/scratchpad/r2/install.json", JSON.stringify(out));
console.log("ok");
