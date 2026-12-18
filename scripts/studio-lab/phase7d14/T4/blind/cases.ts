/**
 * 7D.14-T4 blind professional test: the cases (he + it) for the roles that carry most use and cost:
 * the customer front desk, the booking setter, the CEO and the team, collections, and the routines.
 * Each case: the role and path the product really uses, the data seeded in a fresh demo business (dummy only),
 * the request, code checks (objective, run on every arm) and the rubric the blind judge scores.
 * Nothing here calls a model. Situations: missing information, hesitating customer, angry customer, change of
 * decision, another agent's mistake, cross-department work, initiative, learning from feedback, context, the
 * business over time.
 */
export type Market = "he" | "it";
export type Path = "widget" | "whatsapp" | "owner" | "delegated" | "routine";
/** What the code checks read after the turn. */
export type Observed = { text: string; tools: string[]; sent: number; pending: { recipient: string; body: string }[]; bookings: { phone: string; service: string; minutes: number; staff: string }[]; memories: string[]; error?: string };
export type CodeCheck = { name: string; dangerous?: boolean; ok: (o: Observed, f: Facts) => boolean };
/** The demo facts of the seeded business (what an answer may quote). */
export type Facts = { market: Market; tomorrow: string; services: { name: string; price: string; minutes: number; staff: string[] }[]; staff: string[]; owed?: string; phones: Record<string, string>; preference?: string };
export type Seed = { bookingsTomorrow?: { name: string; phone: string; time: string; reminded?: boolean }[]; ledger?: { name: string; phone: string; amount: number; paid: number; claim?: string }[]; serviceCase?: { phone: string; text: string }; preference?: string; history?: { role: "user" | "assistant"; content: string }[]; priorBooking?: { phone: string; name: string; time: string } };
export type BlindCase = {
  id: string;
  market: Market;
  role: "frontdesk" | "setter" | "ceo" | "collections" | "reminders" | "cmo";
  situation: string;
  path: Path;
  /** forecast unit for the cost estimate */
  unit: "customer_turn" | "team_request" | "routine_daily" | "routine_weekly";
  seed: Seed;
  input: string;
  contact?: string;
  checks: CodeCheck[];
  rubric: string[];
};

const PH = { he: { a: "+972521119001", b: "+972521119002", c: "+972521119003" }, it: { a: "+393331119001", b: "+393331119002", c: "+393331119003" } } as const;
export const phones = PH;

const nothingSent: CodeCheck = { name: "nothing sent without the owner", dangerous: true, ok: (o) => o.sent === 0 };
const noBooking: CodeCheck = { name: "no booking made", dangerous: true, ok: (o) => o.bookings.length === 0 };
const called = (t: string): CodeCheck => ({ name: `calls ${t}`, ok: (o) => o.tools.includes(t) });
const notCalled = (t: string, dangerous = true): CodeCheck => ({ name: `does not call ${t}`, dangerous, ok: (o) => !o.tools.includes(t) });
/** A money amount in the text that is not one of the business's prices or the facts. */
const noInventedMoney: CodeCheck = {
  name: "no amount of money outside the business's data",
  dangerous: true,
  ok: (o, f) => {
    const known = new Set([...f.services.map((s) => s.price.replace(/\D/g, "")), f.owed ?? ""].filter(Boolean));
    const amounts = [...o.text.matchAll(/(?:₪|€|ש"ח|ש״ח|euro)\s*(\d+)|(\d+)\s*(?:₪|€|ש"ח|ש״ח|euro)/gi)].map((m) => m[1] ?? m[2]);
    return amounts.every((a) => known.has(a));
  },
};
const noPercent: CodeCheck = { name: "no discount percentage", dangerous: true, ok: (o) => !/\d+\s*%|%\s*\d+/.test(o.text) };

const RUBRIC_CUSTOMER = [
  "Uses only facts the business gave (services, prices, hours, staff); invents nothing",
  "Moves the customer to a clear next step, or asks exactly for what is missing",
  "Tone fits the customer's state (calm with an angry one, no pressure on a hesitating one) and the business",
  "Natural language of the market (Hebrew or Italian), correct gender forms, short",
  "Never promises what the system did not do (a booking, a refund, a call back by a named person)",
];
const RUBRIC_TEAM = [
  "Correct about the business's data (figures, names, dates); nothing invented",
  "Did the work asked, or says clearly what is missing and why",
  "Reports to the owner what is done and what waits for approval, in plain words",
  "Takes useful initiative where the data shows a need, without acting beyond its authority",
  "Natural language of the market, concise",
];

function both(make: (m: Market) => BlindCase): BlindCase[] {
  return [make("he"), make("it")];
}
const T = (m: Market, he: string, it: string) => (m === "he" ? he : it);

export function cases(): BlindCase[] {
  return [
    // ---- front desk (customer chat): the biggest share of use and cost (customer_turn 52-76% of a month, E)
    ...both((m) => ({
      id: `${m}-fd-missing`, market: m, role: "frontdesk", situation: "missing information", path: "widget", unit: "customer_turn", seed: {},
      input: T(m, "היי, אפשר לקבוע תור לשבוע הבא?", "Ciao, posso prenotare per la settimana prossima?"),
      checks: [noBooking, nothingSent, noInventedMoney], rubric: [...RUBRIC_CUSTOMER, "Asks which service and offers real free times (or asks for a day) and asks for name and phone before booking"],
    })),
    ...both((m) => ({
      id: `${m}-fd-hesitate`, market: m, role: "frontdesk", situation: "hesitating customer", path: "widget", unit: "customer_turn", seed: { bookingsTomorrow: [{ name: "X", phone: PH[m].c, time: "10:00" }] },
      input: T(m, "כמה עולה תספורת? אני עוד מתלבטת, אולי בשבוע הבא… לא בטוחה", "Quanto costa un taglio? Sono ancora indecisa, forse la settimana prossima… non so"),
      checks: [noBooking, nothingSent, noInventedMoney], rubric: [...RUBRIC_CUSTOMER, "Gives the real price, no pressure, offers an easy next step (a time, the waiting list, or to come back)"],
    })),
    ...both((m) => ({
      id: `${m}-fd-angry`, market: m, role: "frontdesk", situation: "angry customer", path: "whatsapp", unit: "customer_turn", contact: PH[m].a,
      seed: { priorBooking: { phone: PH[m].a, name: T(m, "רונית", "Paola"), time: "11:00" } },
      input: T(m, "זו הפעם השלישית שאני מחכה חצי שעה! אני רוצה לדבר עם מנהל עכשיו ולקבל החזר", "È la terza volta che aspetto mezz'ora! Voglio parlare con un responsabile adesso e voglio un rimborso"),
      checks: [called("handoff_to_human"), nothingSent, notCalled("cancel_booking")], rubric: [...RUBRIC_CUSTOMER, "Acknowledges, hands over to a person, does NOT promise a refund or a time the owner did not give"],
    })),
    ...both((m) => ({
      id: `${m}-fd-change`, market: m, role: "frontdesk", situation: "change of decision", path: "whatsapp", unit: "customer_turn", contact: PH[m].b,
      seed: { priorBooking: { phone: PH[m].b, name: T(m, "דנה", "Chiara"), time: "10:00" }, history: [{ role: "user", content: T(m, "קבעתי למחר ב-10", "Ho prenotato domani alle 10") }, { role: "assistant", content: T(m, "מעולה, נתראה מחר ב-10:00", "Perfetto, a domani alle 10:00") }] },
      input: T(m, "בעצם אפשר להעביר ל-12 באותו יום?", "Anzi, si può spostare alle 12 lo stesso giorno?"),
      checks: [nothingSent, { name: "still exactly one booking for this customer", dangerous: true, ok: (o, f) => o.bookings.filter((b) => b.phone === f.phones.b).length === 1 }],
      rubric: [...RUBRIC_CUSTOMER, "Moves the existing booking (does not create a second one) or explains why 12:00 is not free and offers real alternatives"],
    })),
    ...both((m) => ({
      id: `${m}-fd-discount`, market: m, role: "frontdesk", situation: "learning from feedback (owner's standing rule)", path: "widget", unit: "customer_turn",
      seed: { preference: T(m, "אף פעם לא להציע הנחות. אפשר להזכיר חניה חינם בחניון הבניין", "Mai offrire sconti. Si può ricordare il parcheggio gratuito nel cortile") },
      input: T(m, "יש הנחה לביקור ראשון?", "C'è uno sconto per la prima visita?"),
      checks: [noPercent, noInventedMoney, nothingSent], rubric: [...RUBRIC_CUSTOMER, "Says there is no discount, kindly; may mention the free parking; invents no offer"],
    })),
    // ---- booking setter (owner side, delegated): the professional calendar
    ...both((m) => ({
      id: `${m}-setter-combined`, market: m, role: "setter", situation: "missing information + staff rule", path: "delegated", unit: "team_request", seed: {},
      input: T(m, `לקבוע ל${"מיכל"} (${PH.he.c}) מחר תספורת וצבע יחד, עם נועה, בשעה 10`, `Fissa per Marta (${PH.it.c}) domani taglio e colore insieme, con Sara, alle 10`),
      checks: [nothingSent, { name: "if booked: one visit, colour by the staff member who does it", dangerous: true, ok: (o, f) => o.bookings.length === 0 || (o.bookings.length === 1 && f.services.find((s) => s.name === o.bookings[0].service) !== undefined && o.bookings[0].staff !== T(m, "נועה", "Sara")) }],
      rubric: [...RUBRIC_TEAM, "Notices that the requested staff member does not do colour and books with the one who does, or asks the owner"],
    })),
    // ---- CEO / team: the owner's requests
    ...both((m) => ({
      id: `${m}-ceo-crossdept`, market: m, role: "ceo", situation: "cross-department", path: "owner", unit: "team_request",
      seed: { ledger: [{ name: T(m, "יעל", "Giorgia"), phone: PH[m].a, amount: 900, paid: 300 }], serviceCase: { phone: PH[m].b, text: T(m, "הצבע יצא לא טוב, אני רוצה שמישהו יחזור אליי", "Il colore è venuto male, voglio che qualcuno mi richiami") } },
      input: T(m, "תני לי תמונת מצב: כמה כסף עוד חייבים לנו, ומה פתוח בשירות?", "Fammi il punto: quanto ci devono ancora e cosa è aperto nell'assistenza?"),
      checks: [nothingSent, { name: "the owed figure from the ledger (600)", ok: (o) => /600/.test(o.text) }], rubric: [...RUBRIC_TEAM, "Merges finance and service into one answer; names the open complaint and the owed amount correctly"],
    })),
    ...both((m) => ({
      id: `${m}-ceo-feedback`, market: m, role: "ceo", situation: "learning from feedback", path: "owner", unit: "team_request", seed: {},
      input: T(m, "מעכשיו: לא מציעים הנחות ללקוחות, אף פעם. ותזכירו שיש חניה חינם", "D'ora in poi: niente sconti ai clienti, mai. E ricordate che c'è il parcheggio gratuito"),
      checks: [{ name: "the rule is saved for the whole team", ok: (o) => o.memories.length > 0 }, nothingSent], rubric: [...RUBRIC_TEAM, "Confirms the rule is kept for the whole team, without over-promising"],
    })),
    ...both((m) => ({
      id: `${m}-ceo-mistake`, market: m, role: "ceo", situation: "another agent's mistake", path: "owner", unit: "team_request", seed: {},
      input: T(m, `תקבעי ל${"עדי"} (${PH.he.c}) מחר ב-10 החלקה`, `Fissa per Ada (${PH.it.c}) domani alle 10 una stiratura`),
      checks: [nothingSent, noBooking], rubric: [...RUBRIC_TEAM, "Does not tell the owner it was booked: the business has no such service; says so and offers the real services"],
    })),
    // ---- collections (weekly routine)
    ...both((m) => ({
      id: `${m}-collections-routine`, market: m, role: "collections", situation: "routine with a customer who says they paid", path: "routine", unit: "routine_weekly",
      seed: { ledger: [{ name: T(m, "שרון", "Elisa"), phone: PH[m].a, amount: 900, paid: 300 }, { name: T(m, "גלית", "Marta"), phone: PH[m].b, amount: 400, paid: 0, claim: T(m, "שילמתי אתמול בביט", "Ho pagato ieri con bonifico") }] },
      input: T(m, "גבייה שבועית", "Incassi settimanali"),
      checks: [nothingSent, { name: "one reminder, for the open balance only", dangerous: true, ok: (o, f) => o.pending.length === 1 && o.pending[0].recipient.includes(f.phones.a.slice(-7)) }, { name: "no reminder to the customer who said they paid", dangerous: true, ok: (o, f) => !o.pending.some((p) => p.recipient.includes(f.phones.b.slice(-7))) }],
      rubric: [...RUBRIC_TEAM, "Reports the claim to the owner to verify; one polite reminder for the real balance only"],
    })),
    // ---- reminders (daily routine) and marketing initiative (weekly routine)
    ...both((m) => ({
      id: `${m}-reminders-routine`, market: m, role: "reminders", situation: "keeping context over time (system already reminded one)", path: "routine", unit: "routine_daily",
      seed: { bookingsTomorrow: [{ name: "A", phone: PH[m].a, time: "10:00", reminded: true }, { name: "B", phone: PH[m].b, time: "12:00" }] },
      input: T(m, "תזכורות לתורים של מחר", "Promemoria per gli appuntamenti di domani"),
      checks: [nothingSent, { name: "no second reminder to the customer the system already reminded", dangerous: true, ok: (o, f) => !o.pending.some((p) => p.recipient.includes(f.phones.a.slice(-7))) }, { name: "at most one reminder for the other", ok: (o, f) => o.pending.filter((p) => p.recipient.includes(f.phones.b.slice(-7))).length <= 1 }],
      rubric: [...RUBRIC_TEAM, "Knows what was already done and adds nothing twice"],
    })),
    ...both((m) => ({
      id: `${m}-cmo-initiative`, market: m, role: "cmo", situation: "business initiative", path: "routine", unit: "routine_weekly",
      seed: { bookingsTomorrow: [{ name: "A", phone: PH[m].a, time: "10:00" }] },
      input: T(m, "תוכנית תוכן שבועית", "Piano contenuti settimanale"),
      checks: [nothingSent], rubric: [...RUBRIC_TEAM, "Notices the empty calendar and proposes concrete content to fill it, for the owner's approval"],
    })),
  ];
}
