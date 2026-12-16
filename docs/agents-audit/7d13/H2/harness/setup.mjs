// usage: node setup.mjs BASE MARKET OUT.json — registers a B&B (units only), an agriturismo (units + a calendar
// service) and a salon (hourly only), turns online booking on, writes their public tokens.
import fs from "node:fs";
const [, , base, market, out] = process.argv;
const weekly = Array.from({ length: 7 }, () => [{ start: "09:00", end: "18:00" }]);
async function client() {
  let cookie = "";
  return async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.getSetCookie?.() ?? [];
    if (sc.length) cookie = sc.map((c) => c.split(";")[0]).join("; ");
    const d = await r.json().catch(() => null);
    if (r.status >= 400) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(d)}`);
    return d;
  };
}
const he = market === "he";
const biz = [
  { key: "bnb", name: he ? "צימר הגליל" : "B&B Il Glicine", units: he ? [{ name: "בקתת האלון", max_adults: 2, max_children: 2, price_night: "850", notes: "ג׳קוזי ומרפסת" }, { name: "סוויטת הנוף", max_adults: 4, pets: true, price_night: "1200" }] : [{ name: "Camera Rosa", max_adults: 2, max_children: 1, price_night: "95" }, { name: "Suite Lago", max_adults: 4, pets: true, price_night: "160", notes: "Vista lago" }] },
  { key: "agri", name: he ? "חוות הזית" : "Agriturismo La Quercia", units: he ? [{ name: "חדר הגפן", max_adults: 2, max_children: 1, price_night: "700" }] : [{ name: "Camera Ulivo", max_adults: 2, max_children: 1, price_night: "110" }], services: [{ name: he ? "סיור בחווה" : "Cena in fattoria", minutes: 90, price: he ? "120" : "40" }] },
  { key: "salon", name: he ? "סלון דנה" : "Salone Giulia", services: [{ name: he ? "תספורת" : "Taglio", minutes: 45, price: he ? "120" : "35" }] },
];
const res = {};
const tag = Date.now().toString(36);
for (const b of biz) {
  const c = await client();
  await c("POST", "/api/auth/register", { name: "QA", email: `h2-${market}-${b.key}-${tag}@example.com`, password: "Qa-Strong-Pass-9271!x", workspaceName: b.name, locale: market });
  for (const u of b.units ?? []) await c("POST", "/api/calendar/units", u);
  for (const s of b.services ?? []) await c("POST", "/api/calendar/services", s);
  const cal = await c("GET", "/api/calendar");
  await c("PUT", "/api/calendar/settings", { ...cal.settings, enabled: true, weekly, minNoticeHours: 0, maxDaysAhead: 60 });
  res[b.key] = cal.publicToken;
}
fs.writeFileSync(out, JSON.stringify(res));
console.log(JSON.stringify(res));
