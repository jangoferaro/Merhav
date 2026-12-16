import { Client, must } from "./lib.mjs";
import fs from "node:fs";
const [, , base, market] = process.argv;
const out = {};
const W = (n) => [[], [{start:"09:00",end:"18:00"}], [{start:"09:00",end:"18:00"}], [{start:"09:00",end:"18:00"}], [{start:"09:00",end:"18:00"}], [{start:"09:00",end:"18:00"}], []];
const weekAll = Array.from({length:7}, () => [{start:"09:00",end:"18:00"}]);
const biz = market === "he"
  ? [ { kind: "salon", tpl: "he-beauty", name: "סלון דנה", staff: ["דנה", "רוני"], services: [{ name: "תספורת", minutes: 45, price: "120" }, { name: "צבע", minutes: 90, price: "350" }] },
      { kind: "bnb", tpl: "he-bnb", name: "צימר הגליל", units: [{ name: "בקתת האלון", max_adults: 2, max_children: 2, price_night: "850" }, { name: "סוויטת הנוף", max_adults: 4, pets: true, price_night: "1200" }] },
      { kind: "freelancer", tpl: "he-freelancer", name: "יעל עיצוב", services: [{ name: "פגישת ייעוץ", minutes: 60, price: "400" }] } ]
  : [ { kind: "salon", tpl: "it-beauty", name: "Salone Giulia", staff: ["Giulia", "Marco"], services: [{ name: "Taglio", minutes: 45, price: "35" }, { name: "Colore", minutes: 90, price: "70" }] },
      { kind: "bnb", tpl: "it-bnb", name: "B&B Il Glicine", units: [{ name: "Camera Rosa", max_adults: 2, max_children: 1, price_night: "95" }, { name: "Suite Lago", max_adults: 4, pets: true, price_night: "160" }] },
      { kind: "freelancer", tpl: "it-professional", name: "Studio Rossi", services: [{ name: "Consulenza", minutes: 60, price: "80" }] } ];
const tag = Date.now().toString(36);
for (const b of biz) {
  const c = new Client(base);
  const email = `qa-${market}-${b.kind}-${tag}@example.com`;
  const log = { email, steps: [] };
  const step = (n, r) => { log.steps.push({ n, status: r.status, ms: Math.round(r.ms) }); return r; };
  must(step("register", await c.post("/api/auth/register", { name: market === "he" ? "בעלים בדיקה" : "Titolare Prova", email, password: "Qa-Strong-Pass-9271!x", workspaceName: b.name, locale: market })), "register");
  // the real onboarding without an AI key: must fail safely (no 500 for the screen)
  step("onboarding/finish", await c.post("/api/onboarding/finish", { answers: [{ q: "What do you do?", a: b.name }], phone: "", website: "" }));
  await new Promise((r) => setTimeout(r, 1500));
  const fin = step("onboarding/finish status", await c.get("/api/onboarding/finish"));
  log.onboarding = fin.data;
  const team = must(step("aiteam/install", await c.post("/api/aiteam/install", {})), "team");
  const tpl = must(step("template install", await c.post(`/api/templates/${b.tpl}/install`, {})), "template");
  const chart = must(step("aiteam", await c.get("/api/aiteam")), "aiteam");
  const agents = must(step("agents", await c.get("/api/agents")), "agents");
  log.agentCount = Array.isArray(agents) ? agents.length : agents.agents?.length;
  log.teamInstall = JSON.stringify(team).slice(0, 200);
  must(step("settings", await c.put("/api/calendar/settings", { enabled: true, slotMinutes: 45, stepMinutes: 15, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 60, weekly: weekAll, reminders: true, waitlist: true, recall: false, recallWeeks: 6 })), "settings");
  const staffIds = [];
  for (const s of b.staff ?? []) staffIds.push(must(step("staff", await c.post("/api/calendar/staff", { name: s, weekly: weekAll })), "staff").id);
  for (const s of b.services ?? []) must(step("service", await c.post("/api/calendar/services", { ...s, staff_ids: staffIds })), "service");
  for (const u of b.units ?? []) must(step("unit", await c.post("/api/calendar/units", u)), "unit");
  const setup = must(step("setup", await c.get("/api/calendar/setup")), "setup");
  log.setup = { staff: setup.staff.length, services: setup.services.length, units: setup.units.length, pro: setup.pro };
  const cal = must(step("calendar", await c.get("/api/calendar")), "calendar");
  log.publicToken = cal.publicToken;
  const pay = must(step("payments", await c.get("/api/payments")), "payments");
  log.payCurrency = pay.currency;
  const pr = must(step("payment request", await c.post("/api/payments", { customer_name: market === "he" ? "לקוחה ראשונה" : "Cliente Uno", amount: "250", description: "QA" })), "pr");
  log.payReq = { id: pr.request.id, status: pr.request.status, currency: pr.request.currency };
  must(step("payment partial", await c.post(`/api/payments/${pr.request.id}/payment`, { amount: "100" })), "pay");
  const lk = step("payment link", await c.post(`/api/payments/${pr.request.id}/link`, {})); log.linkNoProvider = lk.status + " " + JSON.stringify(lk.data).slice(0,80);
  const pub = new Client(base);
  const pinfo = must(step("public booking info", await pub.get(`/api/public/booking/${cal.publicToken}`)), "public");
  log.public = { staff: pinfo.staff.length, services: pinfo.services.length, locale: pinfo.locale };
  if (b.units) {
    const d = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10), d2 = new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10);
    log.stay = step("stay", await c.post("/api/calendar/stays", { unit: b.units[0].name, guest_name: "QA Guest", adults: 2, check_in: d, check_out: d2 })).status;
    log.stayOverlap = step("stay overlap", await c.post("/api/calendar/stays", { unit: b.units[0].name, guest_name: "QA Guest2", adults: 2, check_in: d, check_out: d2 })).status;
  }
  out[b.kind] = { ...log, cookie: c.cookie };
}
fs.writeFileSync(`/tmp/claude-0/s/753500139127/scratchpad/qa/install-${market}.json`, JSON.stringify(out, null, 1));
for (const [k, v] of Object.entries(out)) console.log(k, JSON.stringify({ ...v, cookie: undefined, steps: v.steps.filter((s) => s.status >= 400 || s.n.startsWith("onb")) }));
