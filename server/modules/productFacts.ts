import { ENV } from "../env";
import { translate } from "../../shared/i18n";
import type { MessageKey } from "../../shared/i18n";
import { PLANS, PRICES, PERSONAL_CALLS, SITE_PRICE, TRIAL_DAYS, BUSINESS_PLAN_KEYS } from "../../shared/plans";
import { ADDONS, ADDON_KEYS, BUNDLES, BUNDLE_KEYS, soldIn } from "../../shared/addons";
import { sellable } from "./addons";
import { growReady } from "./grow";
import { ownerIsAdmin } from "../plans";

/**
 * BEESNESS.ai described exactly, for the business that sells it (the platform's own workspace): every
 * feature, plan, price and add-on. Plans, limits, prices and add-ons come from the code, so the sheet is
 * always what the product really is; the feature list says only what the product does today.
 */

const he = (k: string) => translate("he", k as MessageKey);
const n = (x: number) => (x >= 1_000_000 ? "ללא הגבלה" : String(x));

const FEATURES = `## מה זה BEESNESS.ai
צוות עובדים מבוסס בינה מלאכותית לעסקים קטנים בישראל. בעל העסק מדבר עם המנכ"לית, מאיה, בוואטסאפ (בכתב או בהקלטה), והיא מחלקת את העבודה לצוות: שיווק, מכירות, שירות לקוחות ותפעול. הכל בעברית.

## איך מתחילים
- נרשמים באתר beesness.ai, עונים על כמה שאלות על העסק (כ-10 דקות), והצוות נבנה לבד.
- אפשר לתת כתובת של אתר קיים, והמערכת קוראת ממנו את השירותים, המחירים והשעות.
- אפשר לשלוח למאיה בוואטסאפ קובץ (PDF או Word) או צילום של מחירון: היא קוראת אותו, שומרת אותו בידע של הצוות וממלאת ממנו את פרטי העסק.
- מחברים את הוואטסאפ של בעל העסק בלחיצה, ומאיה כותבת שלום ושואלת מה הכי חשוב לו: לקוחות חדשים, מענה ללקוחות, תורים, עוזרת אישית או תוכן.

## מה הצוות עושה
- מענה ללקוחות 24/7 בצ'אט באתר, בוואטסאפ ובמייל: עונה על שאלות מתוך פרטי העסק, אוסף שם, טלפון ומה הלקוח צריך, ומעביר לבעל העסק כשצריך אדם.
- מענה טלפוני בקול (בתוכניות עם דקות טלפון): עונה, מסביר מחירים וקובע תורים.
- תורים: דף קביעת תור, תזכורת יום לפני, סנכרון עם יומן Google (זמן תפוס לא נפתח ללקוחות, כל תור נכנס ליומן), רשימת המתנה, והזמנה חוזרת ללקוחות קבועים.
- הודעות קוליות: לקוח ששולח הקלטה מקבל תשובה בכתב וגם בקול. בעל העסק יכול לדבר עם מאיה בקול.
- תמונות: הצוות מבין תמונות שלקוחות שולחים.
- זיכרון: ההעדפות של בעל העסק נשמרות, ולקוח שחוזר מקבל מענה שמכיר את ההיסטוריה שלו.
- Gmail: הצוות מסכם מיילים ומכין טיוטות. הוא אף פעם לא שולח מייל בשם בעל העסק.
- סטודיו תוכן: פוסטים, סטוריז, תמונות שנוצרות לפי העסק, וסרטונים קצרים: חיתוך, כתוביות בעברית, גרסה אנכית.
- פרסום לפייסבוק ולאינסטגרם אחרי חיבור (החיבור ממתין עדיין לאישור של Meta).
- בלוג: מאמרים על מה שלקוחות מחפשים, מתפרסמים בדף העסק אחרי אישור.
- דף עסק: דף נחיתה עם שירותים, מחירים, צ'אט ומפה, בכמה סגנונות עיצוב. דומיין משלכם בתוכניות Pro ו-Business.
- מותג: לוגו (העלאה או יצירה), צבעים וגופנים, שמופיעים בכל מקום.
- אפליקציות לעסק: כותבים במילים מה צריך (ניהול לקוחות, הזמנות, מלאי) ומקבלים אפליקציה.
- מסמכים ידע: הצוות עונה מתוך המסמכים של העסק.
- תוכנית ללקוחות הראשונים: שבוע של צעד אחד ביום, עם מאיה.
- תדריך בוקר קצר בוואטסאפ (רק כשיש פעילות), ולכל היותר שתי התראות ביום על דברים דחופים. אף פעם לא בלילה.
- תוצאות: פניות, תורים וביקורות, יום אחרי יום.
- סיכומי פגישות: מקליטים פגישה ומקבלים סיכום.
- נירית, העוזרת האישית: מתקשרת בשביל בעל העסק לעסקים ולאנשים (לקבוע תור, לברר מחיר, להזיז פגישה, למסור הודעה). אומרת בתחילת השיחה שהיא עוזרת AI ושהשיחה מתומללת, שואלת את בעל העסק בוואטסאפ באמצע השיחה כשצריך החלטה, ומחזירה דיווח. לא עושה שיחות מכירה או פרסום לאנשים שלא ביקשו, ומי שמבקש שלא יתקשרו אליו לא יקבל שיחה שוב.

## שליטה ובטיחות
- לקוח שפונה מקבל תשובה מיד, רק מפרטי העסק. הודעות שהצוות יוזם ללקוחות ותזכורות מחכות לאישור של בעל העסק; תורים נקבעים מיד, ואפשר לבחור שגם הם יחכו לאישור. משחררים כל סוג בנפרד.
- כפתור אחד עוצר הכל ומחזיר את המענה לבעל העסק.
- בעל העסק כותב חוקים לכל סוכן, והם נשמרים בכל שיחה. הנחה שלא אושרה לא תוצע.
- לא ממציא: כשאין תשובה, השיחה עוברת לבעל העסק עם סיכום.
- שקוף: הסוכן מציג את עצמו כעוזר AI. לקוח שמבקש אדם מקבל את בעל העסק.
- פרטים אישיים נשמרים מוצפנים, ואף עסק לא רואה מידע של עסק אחר.
- גיבוי כל יום. מבטלים מתי שרוצים, ומחיקת החשבון מוחקת את כל המידע.
- לא צריך ידע טכני.`;

/** The whole sheet, in Hebrew, from the live catalog. */
export function productFacts() {
  const plans = BUSINESS_PLAN_KEYS.map((k) => {
    const p = PLANS[k];
    const extra = [p.whatsapp && "וואטסאפ", p.email && "מייל", p.customDomain && "דומיין משלכם", p.removeBranding && "בלי מיתוג BEESNESS"].filter(Boolean).join(", ");
    return `- ${he(`plan.name.${k}`)}: ${PRICES.he[k]} לחודש. תשובות AI ללקוחות בחודש: ${n(p.aiReplies)}. בקשות לצוות בחודש: ${n(p.teamTasks)}. מענה טלפוני: ${p.phoneMinutes ? `${n(p.phoneMinutes)} דקות` : "אין"}. תמונות וסרטונים בחודש: ${n(p.media)}. סוכנים פעילים: ${n(p.agents)} (סוכנים מעבר לזה מושהים ונשמרים, לא נמחקים). אפליקציות: ${n(p.apps)}. מסמכים: ${n(p.docs)}.${extra ? ` כולל: ${extra}.` : ""}`;
  });
  const addons = ADDON_KEYS.filter((k) => soldIn(k, "he")).map((k) => {
    const a = ADDONS[k];
    const quota = a.unit !== "none" && a.quota.starter ? ` (${a.quota.starter} ${unitHe(a.unit)} בחודש)` : "";
    return `- ${he(`addons.${k}.name`)}: ${he(`addons.${k}.desc`)} ₪${a.price.he} לחודש${quota}.${sellable(k) ? "" : " [עוד לא זמין, בקרוב. לא למכור]"}`;
  });
  const bundles = BUNDLE_KEYS.map((k) => {
    const b = BUNDLES[k];
    const ready = sellable(k);
    return `- ${he(`addons.${k}.name`)}: ${b.items.map((i) => he(`addons.${i}.name`)).join(" + ")}, ₪${b.price.he} לחודש.${ready ? "" : " [עוד לא זמינה. לא למכור]"}`;
  });
  return [
    FEATURES,
    `## מסלולים (המחירים כוללים מע"מ)\n${TRIAL_DAYS} יום ניסיון חינם עם כל מה שיש ב-Pro, בלי כרטיס אשראי (המלא נפתח אחרי אימות המייל). אחר כך בוחרים מסלול, או נשארים בחינמי.\n${plans.join("\n")}`,
    `## קניית האתר בלי מסלול\nאתר שבנינו לעסק ועלה לאוויר אפשר לקנות בתשלום אחד, ${SITE_PRICE.he}: תיקייה עם העמוד, התמונות והגופנים, להעלאה לכל אחסון. הצ'אט, היומן והשינויים של הצוות נשארים במסלול. שנה ברצף ב-Business: הקבצים במתנה. מבקשים בעמוד המסלול.`,
    `## עוזרת אישית בלבד (לאנשים פרטיים, לא לעסק)\nנירית לבד, בלי צוות: ${PRICES.he.personal} לחודש, ${PERSONAL_CALLS.paid} שיחות בחודש (${PERSONAL_CALLS.trial} שיחות בניסיון). נרשמים ב-beesness.ai/personal.`,
    `## תוספות (Starter ו-Pro קונים לפי צורך. ב-Business כולן כלולות)\n${addons.join("\n")}`,
    `## חבילות\n${bundles.join("\n")}`,
    `## תשלום\n${growReady() ? "משלמים בעמוד המסלול (beesness.ai/plan), בהוראת קבע, עם חשבונית." : "התשלום המקוון עוד בהקמה: מי שרוצה מסלול בתשלום פונה אלינו מעמוד המסלול."} מבטלים מתי שרוצים.`,
  ].join("\n\n");
}

function unitHe(u: string) {
  return ({ minutes: "דקות", videos: "סרטונים", messages: "הודעות", media: "תמונות וסרטונים", recordings: "הקלטות", languages: "שפות", calls: "שיחות" } as Record<string, string>)[u] ?? "";
}

/**
 * For the agents of the business that sells BEESNESS itself (its owner is a platform admin, Israel):
 * the exact product, to answer prospects and fill in the business details. Empty for everyone else.
 */
export function productFactsPrompt(ws: string) {
  if (ENV.market === "it" || !ownerIsAdmin(ws)) return "";
  return (
    "This business sells the BEESNESS.ai platform itself. These are the exact facts about the product (from the live catalog). " +
    "Answer customers and the owner from them; never promise anything that isn't written here, and never sell what is marked not available. " +
    "When the business details (the profile) lack any of this, you may fill them in with update_business_info.\n\n" +
    productFacts()
  );
}
