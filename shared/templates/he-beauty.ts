import type { Template } from "./types";
import { DAY, WEEK, f } from "./helpers";

export const heBeauty: Template = {
  key: "he-beauty",
  locale: "he",
  vertical: "beauty",
  name: "קוסמטיקה, יופי וטיפוח",
  description: "קוסמטיקאיות, ציפורניים, גבות, מספרות ומאפרות: לידים, לקוחות, תורים, תזכורות וביקורות",
  icon: "sparkles",
  businessDescription:
    "{שם_העסק} – {סוג_הטיפולים} ב{עיר}. שעות פעילות: {שעות_פעילות}. כתובת: {כתובת}. קובעים תור בוואטסאפ או באתר.",
  apps: [
    {
      name: "ניהול לקוחות ותורים",
      description: "לידים, לקוחות, תורים ומעקב אחרי ביקורות",
      color: "#db2777",
      publicIntro: "רוצים לקבוע תור? השאירו פרטים ונחזור אליכם עוד היום.",
      entities: [
        {
          key: "leads", name: "פניות", singular: "פנייה", icon: "inbox", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "שם מלא", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone", { required: true, list: true }),
            f("treatment", "טיפול מבוקש", "text", { list: true }),
            f("preferred_time", "מועד מועדף", "text"),
            f("source", "איך הגעת אלינו", "select", { options: ["אינסטגרם", "פייסבוק", "גוגל", "המלצה", "אחר"], list: true }),
            f("status", "סטטוס", "select", { options: ["חדש", "נוצר קשר", "נקבע תור", "לא רלוונטי"], list: true }),
            f("notes", "הערות", "longtext"),
          ],
        },
        {
          key: "clients", name: "לקוחות", singular: "לקוח", icon: "users", boardField: "", publicForm: false,
          fields: [
            f("full_name", "שם מלא", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone", { required: true, list: true }),
            f("email", "מייל", "email"),
            f("birthday", "יום הולדת", "date", { list: true }),
            f("last_visit", "ביקור אחרון", "date", { list: true }),
            f("marketing_ok", "הסכימה לקבל עדכונים ומבצעים", "boolean"),
            f("notes", "הערות (העדפות, רגישויות)", "longtext"),
          ],
        },
        {
          key: "appointments", name: "תורים", singular: "תור", icon: "calendar", boardField: "status", publicForm: false,
          fields: [
            f("client_name", "לקוח", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone", { list: true }),
            f("treatment", "טיפול", "text", { required: true, list: true }),
            f("starts_at", "מועד", "datetime", { required: true, list: true }),
            f("price", "מחיר", "currency", { list: true }),
            f("status", "סטטוס", "select", { options: ["נקבע", "אושר", "הגיע", "לא הגיע", "בוטל"], list: true }),
            f("review_requested", "נשלחה בקשת ביקורת", "boolean"),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "עוזרת הקבלה",
      description: "עונה ללקוחות באתר ובוואטסאפ, רושמת פניות ומתאמת תורים",
      instructions:
        "דברי בחום, בקצרה ובגובה העיניים. כשמישהו מתעניין בטיפול: ענו על השאלה מתוך המוח העסקי (מחירים, משך, הכנה לטיפול), ואז בקשו שם, טלפון ומועד מועדף ורשמו פנייה חדשה באפליקציה. אל תקבעו שעה סופית בעצמכם – כתבו שנחזור לאשר. לשאלות על טיפול רפואי או תגובה עורית – הפנו לבעלת העסק.",
      rules: "לא להבטיח הנחות או מחירים שלא מופיעים במחירון.\nלא לתת ייעוץ רפואי.\nלא למסור פרטים של לקוחות אחרים.",
      tools: ["knowledge", "read_data", "write_data"],
      greeting: "היי! 😊 אני העוזרת הדיגיטלית של {שם_העסק}. במה אפשר לעזור – מחירים, טיפולים או קביעת תור?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "תזכורות וביקורות",
      description: "מכינה תזכורות לתורים של מחר ובקשות ביקורת אחרי טיפול",
      instructions:
        "בדקי בתורים: לכל תור של מחר בסטטוס 'נקבע' או 'אושר' הכיני תזכורת וואטסאפ קצרה עם השעה והכתובת. לכל תור שהסתיים ב'הגיע' בשבוע האחרון ועוד לא נשלחה לו בקשת ביקורת – הכיני הודעה קצרה ואישית עם קישור הביקורת מהמוח העסקי, וסמני 'נשלחה בקשת ביקורת'. ההודעות נכנסות לדואר היוצא לאישור.",
      rules: "בקשת ביקורת – פעם אחת בלבד לכל תור, בלי לתת הטבה בתמורה לביקורת.\nלא לשלוח הודעות שיווק ללקוח שלא הסכים לקבל עדכונים.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    {
      title: "מחירון וטיפולים",
      body: "{רשימת_טיפולים_ומחירים}\n\nדוגמה למבנה:\nטיפול פנים קלאסי – 60 דקות – {מחיר}\nלק ג'ל – 45 דקות – {מחיר}\nעיצוב גבות – 20 דקות – {מחיר}",
    },
    {
      title: "שעות, כתובת והגעה",
      body: "כתובת: {כתובת}\nשעות פעילות: {שעות_פעילות}\nחנייה: {חנייה}\nטלפון / וואטסאפ: {טלפון}",
    },
    {
      title: "מדיניות ביטולים ואיחורים",
      body: "ביטול או שינוי תור – עד {שעות_לפני} שעות לפני המועד, ללא חיוב.\nביטול מאוחר או אי הגעה – {מדיניות_חיוב}.\nאיחור של יותר מ-{דקות} דקות עלול לקצר את הטיפול.",
    },
    {
      title: "שאלות נפוצות",
      body: "איך מתכוננים לטיפול? {הכנה}\nאפשר לשלם באשראי / ביט? {אמצעי_תשלום}\nיש שוברי מתנה? {שוברים}\nקישור לביקורת בגוגל: {קישור_ביקורת_גוגל}",
    },
  ],
  routines: [
    { name: "תזכורות לתורים של מחר", agent: "תזכורות וביקורות", every_minutes: DAY, prompt: "הכיני תזכורות וואטסאפ לכל התורים של מחר שעוד לא בוטלו, וסכמי כמה הוכנו." },
    { name: "בקשות ביקורת שבועיות", agent: "תזכורות וביקורות", every_minutes: WEEK, prompt: "הכיני בקשות ביקורת ללקוחות שהגיעו לטיפול בשבוע האחרון ועוד לא התבקשו, וסכמי." },
  ],
  placeholders: ["{שם_העסק}", "{סוג_הטיפולים}", "{עיר}", "{כתובת}", "{שעות_פעילות}", "{רשימת_טיפולים_ומחירים}", "{מדיניות_חיוב}", "{קישור_ביקורת_גוגל}"],
};
