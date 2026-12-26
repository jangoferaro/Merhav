/**
 * What is coming in the calendar of the business's country. Reckoned here, never by a model: a post for a holiday that
 * was last week is worse than none. Days of mourning and fasts are not in it: nothing is sold on them.
 */
type L = "he" | "it";
const DAY = 864e5;

/** By the Hebrew calendar, the first day of each. */
const HEBREW: Record<string, string> = {
  "1 Tishri": "ראש השנה", "15 Tishri": "סוכות", "22 Tishri": "שמחת תורה", "25 Kislev": "חנוכה", "15 Shevat": "ט״ו בשבט", "30 Shevat": "יום המשפחה", "14 Adar": "פורים", "14 Adar II": "פורים",
  "15 Nisan": "פסח", "18 Iyar": "ל״ג בעומר", "6 Sivan": "שבועות", "15 Av": "ט״ו באב",
};
const FIXED: Record<L, Record<string, string>> = {
  he: { "02-14": "ולנטיין", "03-08": "יום האישה", "06-21": "תחילת הקיץ", "09-01": "תחילת שנת הלימודים", "11-11": "יום הרווקים" },
  it: {
    "01-01": "Capodanno", "01-06": "Epifania", "02-14": "San Valentino", "03-08": "Festa della donna", "03-19": "Festa del papà", "06-21": "Inizio dell'estate", "08-15": "Ferragosto",
    "09-12": "Ritorno a scuola (la data cambia da regione a regione)", "12-08": "Immacolata", "12-25": "Natale", "12-31": "San Silvestro",
  },
};
const hebrew = new Intl.DateTimeFormat("en-u-ca-hebrew", { timeZone: "UTC", day: "numeric", month: "long" });
const hebrewDay = (at: number) => { const p = hebrew.formatToParts(at), of = (t: string) => p.find((x) => x.type === t)?.value; return `${of("day")} ${of("month")}`; };

/** Easter Sunday of a year (Meeus/Jones/Butcher), at noon UTC. */
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1, 12);
}

/** `date`: today where the business is (2026-12-25). In how many days each comes, today included. */
export function comingUp(locale: L, date: string, days = 35): { what: string; in: number; date: string }[] {
  const from = Date.parse(`${date}T12:00:00Z`), out: { what: string; in: number; date: string }[] = [];
  for (let i = 0; i <= days; i++) {
    const at = from + i * DAY, day = new Date(at), iso = day.toISOString().slice(0, 10), add = (what?: string) => what && out.push({ what, in: i, date: iso });
    add(FIXED[locale][iso.slice(5)]);
    // The day after the fourth Thursday of November.
    if (day.getUTCMonth() === 10 && day.getUTCDay() === 5 && day.getUTCDate() > 22 && day.getUTCDate() < 30) add("Black Friday");
    if (locale === "he") add(HEBREW[hebrewDay(at)]);
    else {
      if (at === easter(day.getUTCFullYear())) add("Pasqua");
      // The second Sunday of May.
      if (day.getUTCMonth() === 4 && day.getUTCDay() === 0 && day.getUTCDate() > 7 && day.getUTCDate() < 15) add("Festa della mamma");
    }
  }
  return out;
}

/** Days nobody works on in Israel: the eves and the days themselves, Yom Kippur too. An empty diary there is as it should be. */
const REST = new Set(["29 Elul", "1 Tishri", "2 Tishri", "9 Tishri", "10 Tishri", "14 Tishri", "15 Tishri", "21 Tishri", "22 Tishri", "14 Nisan", "15 Nisan", "20 Nisan", "21 Nisan", "5 Sivan", "6 Sivan", "9 Av"]);
export const restDay = (locale: L, iso: string) => {
  const at = Date.parse(`${iso}T12:00:00Z`);
  return locale === "he" ? REST.has(hebrewDay(at)) : !!FIXED.it[iso.slice(5)] || [0, 1].some((n) => at - n * DAY === easter(new Date(at).getUTCFullYear()));
};
