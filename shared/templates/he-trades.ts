import type { Template } from "./types";
import { DAY, f } from "./helpers";

export const heTrades: Template = {
  key: "he-trades",
  locale: "he",
  vertical: "trades",
  name: "בעלי מקצוע ושירותי בית",
  description: "אינסטלטורים, חשמלאים, שיפוצים, מיזוג, ניקיון והדברה: פניות, הצעות מחיר, עבודות ומעקב",
  icon: "wrench",
  businessDescription:
    "[שם_העסק] – [תחום] באזור [אזור_שירות]. זמינות: [שעות_פעילות]. קריאת שירות: [מחיר_ביקור].",
  apps: [
    {
      name: "ניהול פניות ועבודות",
      description: "פניות מלקוחות, הצעות מחיר ועבודות עד התשלום",
      color: "#ea580c",
      publicIntro: "צריכים בעל מקצוע? ספרו לנו מה הבעיה ונחזור אליכם עם הצעה.",
      entities: [
        {
          key: "requests", name: "פניות", singular: "פנייה", icon: "inbox", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "שם", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone", { required: true, list: true }),
            f("city", "עיר / שכונה", "text", { list: true }),
            f("problem", "מה צריך?", "longtext", { required: true }),
            f("urgency", "דחיפות", "select", { options: ["דחוף היום", "השבוע", "לא דחוף"], list: true }),
            f("status", "סטטוס", "select", { options: ["חדש", "דיברנו", "נשלחה הצעה", "נסגר", "לא נסגר"], list: true }),
          ],
        },
        {
          key: "quotes", name: "הצעות מחיר", singular: "הצעת מחיר", icon: "file-text", boardField: "status", publicForm: false,
          fields: [
            f("client_name", "לקוח", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone"),
            f("description", "תיאור העבודה", "longtext", { required: true }),
            f("amount", "סכום", "currency", { required: true, list: true }),
            f("sent_on", "נשלחה בתאריך", "date", { list: true }),
            f("status", "סטטוס", "select", { options: ["טיוטה", "נשלחה", "אושרה", "נדחתה"], list: true }),
          ],
        },
        {
          key: "jobs", name: "עבודות", singular: "עבודה", icon: "hammer", boardField: "status", publicForm: false,
          fields: [
            f("client_name", "לקוח", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone"),
            f("address", "כתובת", "text", { list: true }),
            f("scheduled_at", "מועד", "datetime", { list: true }),
            f("amount", "סכום", "currency", { list: true }),
            f("status", "סטטוס", "select", { options: ["מתוכנן", "בביצוע", "הושלם", "שולם"], list: true }),
            f("review_requested", "נשלחה בקשת ביקורת", "boolean"),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "מוקד הפניות",
      description: "עונה לפניות 24/7, מבין את הבעיה ורושם פנייה מסודרת",
      instructions:
        "המטרה: שאף פנייה לא תלך לאיבוד. בררו בקצרה את מה שעוד חסר (מה הבעיה, איפה, כמה דחוף, שם וטלפון, ותמונה אם רלוונטי), שאלה אחת בכל פעם (שם וטלפון אפשר יחד) ובלי לשאול שוב מה שכבר נאמר. רשמו פנייה חדשה באפליקציה. מחיר קריאת שירות ומחירים בסיסיים – רק מהמוח העסקי. אל תתנו הצעת מחיר סופית לעבודה: כתבו שבעל המקצוע יחזור עם הצעה. בתקלה דחופה (נזילה, הפסקת חשמל, דוד שלא עובד) הדבר הראשון: מספר שירות החירום של העסק מהמוח העסקי, אם יש. בקשו כתובת וטלפון בהודעה אחת, רשמו מיד פנייה דחופה, ואם צריך – צעד בטיחות אחד (למשל לסגור את הברז הראשי). נזילת מים היא לא מקרה ל-100 או 102. רק בסכנה אמיתית (ריח גז, חשמל חשוף, עשן) הנחו להתקשר מיד לכיבוי אש 102 או למשטרה 100.",
      rules: "לא להתחייב למחיר סופי או לשעת הגעה מדויקת.\nלא לתת הוראות תיקון שעלולות לסכן את הלקוח.",
      tools: ["knowledge", "read_data", "write_data"],
      greeting: "שלום! ספרו בקצרה מה צריך ואיפה, ונחזור אליכם.",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "מעקב הצעות",
      description: "עוקב אחרי הצעות מחיר שלא נענו ומכין הודעות מעקב",
      instructions:
        "עברו על הצעות מחיר בסטטוס 'נשלחה' שנשלחו לפני 3 ימים או יותר. לכל אחת הכינו הודעת וואטסאפ קצרה ומנומסת שבודקת אם יש שאלות. לעבודות שהושלמו בשבוע האחרון ועוד לא נשלחה בקשת ביקורת – הכינו בקשה קצרה עם הקישור מהמוח העסקי וסמנו. הכל נכנס לדואר היוצא לאישור.",
      rules: "הודעת מעקב אחת לכל הצעה.\nבלי לחץ ובלי הנחות שלא אושרו.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "שירותים ומחירים", body: "קריאת שירות / ביקור: [מחיר_ביקור]\n[רשימת_שירותים_ומחירים]\nהמחירים כוללים / לא כוללים מע\"מ: [מעמ]" },
    { title: "אזורי שירות וזמינות", body: "אזורי שירות: [אזור_שירות]\nשעות: [שעות_פעילות]\nשירות חירום: [חירום]" },
    { title: "אחריות ותשלום", body: "אחריות על עבודה: [אחריות]\nאמצעי תשלום: [אמצעי_תשלום]\nקישור לביקורת בגוגל: [קישור_ביקורת_גוגל]" },
  ],
  routines: [{ name: "מעקב הצעות ועבודות", agent: "מעקב הצעות", every_minutes: DAY, prompt: "הכן הודעות מעקב להצעות מחיר פתוחות ובקשות ביקורת לעבודות שהושלמו, וסכם." }],
  placeholders: ["שם_העסק", "תחום", "אזור_שירות", "שעות_פעילות", "מחיר_ביקור", "רשימת_שירותים_ומחירים", "אחריות", "קישור_ביקורת_גוגל"],
};
