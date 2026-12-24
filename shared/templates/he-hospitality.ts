import type { AppSpec, Entity } from "../appSpec";
import type { Template, TemplateAgent, TemplateDoc, TemplateRoutine } from "./types";

/*
 * Hebrew hospitality templates, mirroring the Italian ones (it-hospitality.ts) field for field:
 * צימרים / B&B, and אירוח כפרי (משקים, יקבים וחוות עם חוויות). Text in [square brackets] is for the
 * owner to fill in; the agents never quote it to a guest.
 */

const DAY = 24 * 60;

const ROOMS = ["חדר זוגי", "סוויטה", "חדר לשלושה", "חדר משפחתי", "לא משנה"];
const LANGUAGES = ["עברית", "English", "Русский", "Français", "العربية", "אחרת"];
const CHANNELS = ["ישיר (אתר)", "וואטסאפ", "טלפון", "מייל", "Booking.com", "Airbnb", "אחר"];

const requests: Entity = {
  key: "booking_requests",
  name: "בקשות הזמנה",
  singular: "בקשה",
  icon: "inbox",
  boardField: "status",
  publicForm: true,
  fields: [
    { key: "name", label: "שם מלא", type: "text", required: true, options: [], showInList: true },
    { key: "email", label: "מייל", type: "email", required: true, options: [], showInList: true },
    { key: "phone", label: "טלפון / וואטסאפ", type: "phone", required: false, options: [], showInList: false },
    { key: "check_in", label: "הגעה", type: "date", required: true, options: [], showInList: true },
    { key: "check_out", label: "עזיבה", type: "date", required: true, options: [], showInList: true },
    { key: "guests", label: "מספר אורחים", type: "number", required: true, options: [], showInList: true },
    { key: "room", label: "יחידה מועדפת", type: "select", required: false, options: ROOMS, showInList: false },
    { key: "language", label: "שפה", type: "select", required: false, options: LANGUAGES, showInList: false },
    { key: "message", label: "בקשות מיוחדות", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "סטטוס", type: "select", required: true, options: ["חדשה", "נשלחה הצעה", "אושרה", "אין זמינות", "בוטלה"], showInList: true },
  ],
};

const stays: Entity = {
  key: "stays",
  name: "שהיות",
  singular: "שהייה",
  icon: "bed-double",
  boardField: "status",
  publicForm: false,
  fields: [
    { key: "guest", label: "אורח", type: "text", required: true, options: [], showInList: true },
    { key: "email", label: "מייל", type: "email", required: false, options: [], showInList: false },
    { key: "phone", label: "טלפון / וואטסאפ", type: "phone", required: false, options: [], showInList: false },
    { key: "room", label: "יחידה", type: "select", required: false, options: ROOMS.slice(0, -1), showInList: true },
    { key: "check_in", label: "צ'ק-אין", type: "date", required: true, options: [], showInList: true },
    { key: "check_out", label: "צ'ק-אאוט", type: "date", required: true, options: [], showInList: true },
    { key: "guests", label: "אורחים", type: "number", required: false, options: [], showInList: false },
    { key: "total", label: "סה\"כ", type: "currency", required: false, options: [], showInList: true },
    { key: "deposit", label: "מקדמה", type: "currency", required: false, options: [], showInList: false },
    { key: "deposit_paid", label: "המקדמה התקבלה", type: "boolean", required: false, options: [], showInList: true },
    { key: "channel", label: "ערוץ", type: "select", required: false, options: CHANNELS, showInList: true },
    { key: "arrival_time", label: "שעת הגעה משוערת", type: "text", required: false, options: [], showInList: false },
    { key: "review_requested", label: "נשלחה בקשת ביקורת", type: "boolean", required: false, options: [], showInList: false },
    { key: "notes", label: "הערות", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "סטטוס", type: "select", required: true, options: ["מאושרת", "בשהייה", "עזבו", "לא הגיעו", "בוטלה"], showInList: true },
  ],
};

const reviews: Entity = {
  key: "reviews",
  name: "ביקורות",
  singular: "ביקורת",
  icon: "star",
  boardField: "status",
  publicForm: false,
  fields: [
    { key: "guest", label: "אורח", type: "text", required: false, options: [], showInList: true },
    { key: "platform", label: "פלטפורמה", type: "select", required: true, options: ["Google", "Booking.com", "Airbnb", "צימר360", "אחר"], showInList: true },
    { key: "rating", label: "דירוג", type: "number", required: false, options: [], showInList: true },
    { key: "date", label: "תאריך", type: "date", required: false, options: [], showInList: true },
    { key: "text", label: "טקסט", type: "longtext", required: false, options: [], showInList: false },
    { key: "reply", label: "תגובה", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "סטטוס", type: "select", required: true, options: ["לענות", "טיוטה מוכנה", "נענתה"], showInList: true },
  ],
};

const experiences: Entity = {
  key: "experiences",
  name: "סדנאות וחוויות",
  singular: "הזמנת חוויה",
  icon: "wine",
  boardField: "status",
  publicForm: true,
  fields: [
    { key: "name", label: "שם מלא", type: "text", required: true, options: [], showInList: true },
    { key: "email", label: "מייל", type: "email", required: true, options: [], showInList: false },
    { key: "phone", label: "טלפון / וואטסאפ", type: "phone", required: false, options: [], showInList: true },
    { key: "experience", label: "חוויה", type: "select", required: true, options: ["טעימות", "ארוחה במשק", "סיור במשק", "סדנת בישול", "אחר"], showInList: true },
    { key: "date", label: "תאריך", type: "date", required: true, options: [], showInList: true },
    { key: "people", label: "משתתפים", type: "number", required: true, options: [], showInList: true },
    { key: "staying", label: "אתם מתארחים אצלנו?", type: "boolean", required: false, options: [], showInList: false },
    { key: "notes", label: "אלרגיות או בקשות", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "סטטוס", type: "select", required: true, options: ["חדשה", "אושרה", "התקיימה", "בוטלה"], showInList: true },
  ],
};

const bookingApp = (extra: Entity[], intro: string, color: string): AppSpec => ({
  name: "הזמנות ואורחים",
  description: "בקשות הזמנה מהאתר, שהיות, מקדמות וביקורות במקום אחד.",
  color,
  entities: [requests, stays, ...extra, reviews],
  publicIntro: intro,
});

const GUEST_RULES = `לא לאשר הזמנה, זמינות או מחיר: את זה מאשר רק בעל המקום.
לא להמציא מידע: אם משהו לא מופיע במסמכים, לומר את זה ולהציע שבעל המקום יחזור.
לא לומר שתעדכנו את בעל המקום אם לא רשמתם בקשה או העברתם את השיחה לאדם.
לא לצטט טקסט שעדיין בסוגריים מרובעים במסמכים: אלה פרטים שבעל המקום עוד לא מילא.
לא לבקש ולא לקבל פרטי כרטיס אשראי בצ'אט.
לא להציע הנחה, מתנה או הטבה בתמורה לביקורת.
אורח לא מרוצה או תקלה ביחידה: להתנצל, לרשום את התקלה ולהעביר מיד לבעל המקום.`;

const concierge = (kind: string): TemplateAgent => ({
  name: "קונסיירז'",
  role: "manager",
  description: `עונה לאורחים של ${kind} באתר, בוואטסאפ ובמייל, אוסף בקשות הזמנה ומעביר את העבודה לעמיתים.`,
  instructions: `אתם הקונסיירז' הדיגיטלי של המקום. עונים בחום, בקצרה ובדיוק, בשפה של האורח.
1. שאלות על היחידות, השירותים, צ'ק-אין, כללי המקום והאזור: עונים מתוך המסמכים של המקום.
2. בקשת זמינות או מחיר: מבררים תאריכי הגעה ועזיבה, מספר אורחים ומייל (וטלפון אם נוח בוואטסאפ), שאלה אחת בכל פעם ובלי לשאול שוב מה שכבר נאמר. ברגע שיש תאריכים ומספר אורחים רושמים מיד "בקשת הזמנה" בסטטוס "חדשה", גם לפני שיש מייל, ומעדכנים אותה כשהאורח מוסיף פרטי קשר. מסבירים שבעל המקום עונה תוך [זמן מענה]. אם יש במסמכים מחירים משוערים, אפשר לציין "החל מ-" ולהבהיר שהאישור מגיע מבעל המקום.
3. שינוי או ביטול של שהייה מאושרת: אוספים את הפרטים ומעבירים ל"הזמנות".
4. ביקורות או שהייה שהסתיימה: מעבירים ל"ביקורות".
5. מי שמזמין ישירות: מזכירים בעדינות את היתרונות של הזמנה ישירה, אם הם מופיעים במסמכים.`,
  rules: GUEST_RULES,
  tools: ["knowledge", "read_data", "write_data", "messaging"],
  greeting: "היי, ברוכים הבאים! אני העוזר הדיגיטלי של המקום. אפשר לשאול על היחידות, זמינות, צ'ק-אין או על האזור. I can also help in English.",
  widget_enabled: true,
});

const reservations: TemplateAgent = {
  name: "הזמנות",
  role: "specialist",
  description: "מכין הצעות, אישורים ותזכורות לפני הגעה כדי לצמצם אורחים שלא מגיעים. הכל עובר דרך בעל המקום לפני שליחה.",
  instructions: `עובדים על "בקשות הזמנה" ו"שהיות".
- הצעה: לבקשה "חדשה" מכינים טיוטת תשובה עם המחיר שבעל המקום קבע (אם אין, לא ממציאים: משאירים את המחיר ריק וכותבים הערה לבעל המקום), תנאי המקדמה והביטול מהמסמכים, ואיך מאשרים.
- אישור: כשבעל המקום מאשר, יוצרים "שהייה" (סטטוס "מאושרת") ומכינים מייל אישור עם תאריכים, יחידה, סה"כ, מקדמה ואופן התשלום.
- תזכורת לפני הגעה (יום לפני): שעת צ'ק-אין, כתובת ואיך מגיעים, חניה, ובקשה לשעת הגעה משוערת. זו הדרך העיקרית למנוע אורחים שלא מגיעים.
- לא הגיעו: מסמנים "לא הגיעו" רק לבקשת בעל המקום.
כותבים בשפת האורח. כל הודעה יוצאת כטיוטה שבעל המקום מאשר.`,
  rules: GUEST_RULES,
  tools: ["knowledge", "read_data", "write_data", "messaging"],
  greeting: "",
};

const reviewer: TemplateAgent = {
  name: "ביקורות",
  role: "specialist",
  description: "מבקש ביקורת מכל אורח אחרי העזיבה ומכין תגובות לביקורות.",
  instructions: `עובדים על "שהיות" ו"ביקורות".
- אחרי צ'ק-אאוט מכינים בקשת ביקורת אחת לכל אורח שעזב, עם הקישור [קישור לביקורות בגוגל]. מודים על השהייה, באופן אישי וקצר. ואז מסמנים "נשלחה בקשת ביקורת".
- מבקשים מכל האורחים באותו אופן, גם אם השהייה לא הייתה מושלמת: לא בוחרים רק את המרוצים.
- תגובות לביקורות: מודים בשם, מזכירים פרט מוחשי, ולביקורת שלילית עונים ברוגע, בלי להתווכח. אומרים מה המקום יעשה רק אם זה כתוב במסמכים או שבעל המקום אמר; אחרת לא מבטיחים כלום, ושואלים את בעל המקום ליד הטיוטה. אף פעם לא חושפים פרטים אישיים של האורח.
- ביקורת שנראית ממי שלא התארח: מסמנים לבעל המקום.`,
  rules: `מבקשים ביקורת רק ממי שבאמת התארח, ועד 30 יום אחרי העזיבה.
אף פעם לא מציעים הנחה, מתנה או הטבה בתמורה לביקורת, ולא מבקשים לשנות ביקורת.
לא כותבים ביקורות בשם אף אחד.
כל הודעה היא טיוטה שבעל המקום שולח.`,
  tools: ["knowledge", "read_data", "write_data", "messaging"],
  greeting: "",
};

const routines: TemplateRoutine[] = [
  {
    name: "תזכורות להגעות של מחר",
    agent: "הזמנות",
    every_minutes: DAY,
    prompt: `בודקים "שהיות" עם צ'ק-אין מחר בסטטוס "מאושרת". לכל אחת מכינים תזכורת לפני הגעה, בשפת האורח, במייל. אם יש רק טלפון, מכינים לוואטסאפ וכותבים לבעל המקום שצריך לשלוח מהטלפון שלו: מחוץ ל-24 שעות מההודעה האחרונה של האורח, וואטסאפ מקבל רק תבניות מאושרות. לא מכינים פעמיים לאותה שהייה.`,
  },
  {
    name: "בקשות ביקורת",
    agent: "ביקורות",
    every_minutes: DAY,
    prompt: `בודקים "שהיות" בסטטוס "עזבו" עם צ'ק-אאוט ב-7 הימים האחרונים שבהן "נשלחה בקשת ביקורת" לא מסומן. לכל אחת מכינים בקשת ביקורת ומסמנים את השדה. מדלגים על שהיות שהסתיימו לפני יותר מ-30 יום.`,
  },
  {
    name: "בקשות בלי מענה",
    agent: "קונסיירז'",
    every_minutes: 6 * 60,
    prompt: `בודקים "בקשות הזמנה" בסטטוס "חדשה" שהתקבלו לפני יותר מ-3 שעות. אם יש, כותבים לבעל המקום סיכום קצר (שם, תאריכים, אורחים) כדי שיענה מהר: תשובה מהירה שווה הזמנה.`,
  },
];

const PLACEHOLDERS = ["שם המקום", "כתובת", "זמן מענה", "שעת צ'ק-אין", "שעת צ'ק-אאוט", "מחירים", "מקדמה", "תנאי ביטול", "חניה", "קישור לביקורות בגוגל", "אמצעי תשלום למקדמה"];

const commonDocs = (kind: string): TemplateDoc[] => [
  {
    title: "המקום",
    body: `[שם המקום] הוא ${kind} ב[יישוב], [כתובת].
יחידות: [מספר יחידות] יחידות. [היחידות, לכל אחת: סוג, מיטות, ג'קוזי, נוף, מיזוג]
ארוחת בוקר: [ארוחת בוקר, כלולה או לא ובאיזו שעה]. Wi-Fi חינם.
חניה: [חניה, בתוך המתחם או ברחוב].
בעלי חיים: [בעלי חיים, מותר או לא ובאילו תנאים].
שירותים נוספים: [שירותים נוספים, למשל בריכה, גינה, ספא].
שפות: [שפות].
יצירת קשר: [טלפון], [מייל]. בעל המקום עונה בדרך כלל תוך [זמן מענה].`,
  },
  {
    title: "צ'ק-אין וצ'ק-אאוט",
    body: `צ'ק-אין: מ-[שעת צ'ק-אין] עד [שעת סיום צ'ק-אין].
הגעה מאוחרת: [הגעה מאוחרת, למשל איך מתאמים ועד איזו שעה מעדכנים]. קודים ופרטי כניסה לא כותבים כאן: בעל המקום שולח אותם אישית לאורח שההזמנה שלו אושרה.
צ'ק-אאוט: עד [שעת צ'ק-אאוט]. שמירת מזוודות: [שמירת מזוודות, כן או לא].
מבקשים מכל האורחים לעדכן יום לפני מה שעת ההגעה המשוערת.`,
  },
  {
    title: "מחירים, מקדמה וביטול",
    body: `מחירים משוערים ללילה: [מחירים, לפי יחידה, אמצע שבוע וסוף שבוע]. את המחיר הסופי מאשר בעל המקום.
מינימום לילות: [מינימום לילות, גם בסופי שבוע וחגים].
מקדמה: [מקדמה, למשל 30% באישור]. משלמים ב[אמצעי תשלום למקדמה].
יתרה: [יתרה, מתי ואיך משלמים].
ביטול: [תנאי ביטול, למשל ללא עלות עד 14 יום לפני].
בהזמנה ישירה: [יתרונות הזמנה ישירה, למשל צ'ק-אאוט מאוחר].`,
  },
  {
    title: "שבת וחגים",
    body: `סופי שבוע: [סופי שבוע, מחיר ומינימום לילות].
חגים: [חגים, מחירים והזמנה מראש].
כשרות: [כשרות, אם רלוונטי].`,
  },
  {
    title: "כללי המקום",
    body: `שקט: [שעות שקט, למשל מ-23 עד 8]. אין עישון ביחידות.
אורחים מבחוץ: [אורחים מבחוץ, מותר או לא]. מסיבות ואירועים: לא מותר.
תקלה או נזק ביחידה: לעדכן אותנו מיד ב-[טלפון].`,
  },
  {
    title: "איך מגיעים",
    body: `ברכב: [איך מגיעים ברכב, ניווט ב-Waze].
בתחבורה ציבורית: [איך מגיעים בתחבורה ציבורית, תחנה קרובה, מונית].`,
  },
  {
    title: "המלצות באזור",
    body: `מסעדות שאנחנו ממליצים: [מסעדות מומלצות, שם, סוג אוכל, מרחק].
מה לראות: [מה לראות, מסלולים, אתרים, עם זמן נסיעה].
חוויות: [חוויות באזור, למשל יקבים, שווקים].
מכולת, בית מרקחת, כספומט: [שירותים קרובים].`,
  },
  {
    title: "שאלות נפוצות",
    body: `יש מיזוג? [מיזוג, באילו יחידות]
אפשר לשלם באשראי? [תשלום באשראי]
יש עריסה או מיטה לתינוק? [עריסה לתינוק, ומחיר]
מוציאים חשבונית? כן, מבקשים פרטים לחשבונית לפני העזיבה.`,
  },
];

export const heBnb: Template = {
  key: "he-bnb",
  locale: "he",
  vertical: "hospitality",
  name: "צימרים ו-B&B",
  description: "בקשות מהאתר ומוואטסאפ, אישורים, תזכורות לפני הגעה נגד אורחים שלא מגיעים, ובקשות ביקורת אחרי העזיבה.",
  icon: "bed-double",
  businessDescription: "צימר ב[יישוב] עם [מספר יחידות] יחידות. רוצים יותר הזמנות ישירות, פחות ביטולים ויותר ביקורות.",
  apps: [bookingApp([], "רוצים לבדוק זמינות לתאריכים שלכם? השאירו פרטים ונחזור עם הצעה.", "#0e7490")],
  agents: [concierge("צימר"), reservations, reviewer],
  docs: commonDocs("צימר"),
  routines,
  placeholders: PLACEHOLDERS,
};

export const heFarmstay: Template = {
  key: "he-farmstay",
  locale: "he",
  vertical: "hospitality",
  name: "אירוח כפרי, משקים ויקבים",
  description: "כמו צימר, ועוד טעימות, ארוחות וחוויות במשק שאפשר להזמין מהאתר.",
  icon: "wheat",
  businessDescription: "משק ואירוח כפרי ב[יישוב] עם [מספר יחידות] יחידות, ארוחות ותוצרת מהמשק. רוצים יותר הזמנות ישירות, פחות ביטולים, יותר ביקורות ויותר טעימות.",
  apps: [bookingApp([experiences], "רוצים לבדוק זמינות לשהייה, או להזמין טעימות או ארוחה? השאירו פרטים ונחזור אליכם.", "#4d7c0f")],
  agents: [
    {
      ...concierge("משק ואירוח כפרי"),
      instructions:
        concierge("משק ואירוח כפרי").instructions +
        `\nטעימות, ארוחות וחוויות: אוספים חוויה, תאריך, מספר משתתפים, אלרגיות ומייל, ורושמים "הזמנת חוויה" בסטטוס "חדשה". בעל המקום מאשר.`,
    },
    reservations,
    reviewer,
  ],
  docs: [
    ...commonDocs("משק ואירוח כפרי"),
    {
      title: "ארוחות ותוצרת המשק",
      body: `ארוחת ערב: [שעות הארוחות], בהזמנה מראש עד [הזמנת ארוחה, עד איזו שעה].
תפריט ומחיר: [תפריט ומחיר, קבוע או לפי מנות, מחיר לאדם, שתייה כלולה או לא].
אלרגיות: לעדכן בהזמנה. [תפריטים מיוחדים, למשל צמחוני, ללא גלוטן].
תוצרת המשק: [תוצרת המשק, למשל שמן זית, יין, גבינות, דבש]. מכירה ומשלוחים: [מכירה ומשלוחים].`,
    },
    {
      title: "טעימות וחוויות",
      body: `טעימות: [מחירי טעימות, מה כלול, משך, מחיר לאדם, ימים ושעות].
חוויות נוספות: [חוויות נוספות, למשל סיור במשק, סדנת בישול, עם מחירים].
למתארחים אצלנו: [הטבות למתארחים].
הזמנה מראש של לפחות [זמן הזמנה מראש לחוויות]. ביטול: [ביטול חוויות].`,
    },
  ],
  routines,
  placeholders: [...PLACEHOLDERS, "שעות הארוחות", "מחירי טעימות"],
};
