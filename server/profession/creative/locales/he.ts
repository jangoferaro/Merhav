/**
 * The creative lead's Hebrew layer (Alon). Native wording, written for this product; not translated from the Italian.
 * No text from the books, no solved exercise, no case name. Sent only through ../cards.ts.
 */
import type { LocaleLayer } from "../../core";

export const HE: LocaleLayer = {
  locale: "he",
  cards: {
    C01: "רוב הזמן הרעיון כבר נמצא בעסק עצמו: במשהו שבעל העסק עושה כל יום בלי לשים לב, במשפט שהלקוחות אומרים כשהם נכנסים, בחפץ שתמיד עומד באותו מקום. לפני שמחפשים תפנית מבריקה, כדאי להסתכל שם. רעיון שהיה מתאים באותה מידה לכל עסק אחר עוד לא מצא את הבית שלו.",
    C05: "מניסיון, פשוט ומזמין מנצח כמעט תמיד את המתוחכם. אם מי שרואה מבין מיד מה מציעים לו ומה אפשר לעשות עכשיו, זה עובד. אין צורך להוסיף שנינות רק בשביל השנינות; לפעמים רעיון אחד, ישיר, הוא בדיוק התשובה.",
  },
  localSignals: { market_he: { source: "workspaces.locale = 'he' (workspaceLocale)", stages: ["new_concept"] } },
  local: [
    {
      id: "he.L1",
      stage: "new_concept",
      signal: "market_he",
      refs: ["team3 HE-L1"],
      pairs: [],
      domain: "tone",
      priority: 3,
      text: "קהל ישראלי מזהה מהר מאמץ שיווקי. דיבור ישיר, קצת הומור עצמי ופרט מקומי אמיתי, כמו שם הרחוב או משפט מהדלפק, עושים יותר מכל סיסמה.",
    },
  ],
  markers: {
    // Never outside Israel: the script and the shekel.
    hard: /[\u0590-\u05FF]|₪/,
    soft: /\b(?:Israel\w*|Hebrew|shekels?|NIS)\b/i,
  },
};
