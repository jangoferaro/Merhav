import { PRICES, type PlanKey } from "./plans";

/**
 * What a small business in Israel pays outside for what our team does here: modest prices that were published and read
 * on CHECKED (secretary, posts, site and bookings with VAT; the pages of the phone service and the designer do not say). The owner changes each number to their own. Only things the plan really includes;
 * where a plan does part of it, the row says which part. Italy needs its own prices before it can show this.
 */
export const CHECKED = "26.12.2026";
export type Paid = { key: "secretary" | "posts" | "design" | "site" | "phone" | "booking"; name: string; here: string; month: number; plan: "starter" | "pro"; from: string };
export const PAID: Paid[] = [
  { key: "secretary", name: "מזכירה אישית", here: "מאיה בוואטסאפ: משימות, תזכורות ותדריך בוקר", month: 1100, plan: "pro", from: "מזכירה אנושית, עד 5 שעות בחודש: 1,100 ₪ (hasherut.co.il, דצמבר 2026). מאיה היא סוכנת AI, ולא עושה סידורים מחוץ למערכת" },
  { key: "posts", name: "מי שמכין לכם פוסטים", here: "הצוות כותב ומעצב, אתם מעלים", month: 800, plan: "starter", from: "פרילנסר לניהול רשתות: 800 עד 3,000 ₪ בחודש (yael.systems, נובמבר 2026)" },
  { key: "design", name: "עיצוב גרפי", here: "לוגו, צבעים, מודעות וסטוריז", month: 600, plan: "pro", from: "מעצבת במנוי שנתי: 600 ₪ בחודש (swiftdesigns.net, מחירון אוקטובר 2025)" },
  { key: "site", name: "אתר ותחזוקה", here: "אתר בכתובת שלכם, והצוות מעדכן אותו", month: 295, plan: "pro", from: "אתר מנוהל במנוי שנתי: 295 ₪ בחודש, ועוד 578 ₪ הקמה שלא ספרנו (brndini.co.il, נובמבר 2026)" },
  { key: "phone", name: "מוקד שעונה לטלפון", here: "60 דקות בחודש, גם בלילה ובשבת", month: 159, plan: "pro", from: "מענה אנושי, 60 דקות, סגור בשבת: 159 ₪ בחודש (firstcall.co.il)" },
  { key: "booking", name: "תוכנה ליומן תורים", here: "הלקוח קובע, היומן מתעדכן", month: 99, plan: "starter", from: "יומן עם תזכורות בוואטסאפ: 99 ₪ בחודש (timingapps.com, נובמבר 2026)" },
];

const price = (p: PlanKey) => Number(PRICES.he[p].replace(/[^\d]/g, ""));

/** `mine`: what they pay a month for each thing they do pay for. The plan is the smallest one that includes all of it. */
export function worth(mine: Partial<Record<Paid["key"], number>>) {
  const has = PAID.filter((p) => (mine[p.key] ?? 0) > 0);
  const plan: "starter" | "pro" = has.some((p) => p.plan === "pro") ? "pro" : "starter";
  const today = has.reduce((s, p) => s + Math.round(mine[p.key]!), 0);
  const ours = price(plan);
  return { plan, today, ours, left: today - ours };
}

/** How many customers bring the plan's price back, at what one customer leaves with them. */
export const payback = (ours: number, customer: number) => (customer > 0 ? Math.ceil(ours / customer) : null);
