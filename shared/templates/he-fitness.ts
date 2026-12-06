import type { Template } from "./types";
import { DAY, WEEK, f } from "./helpers";

export const heFitness: Template = {
  key: "he-fitness",
  locale: "he",
  vertical: "fitness",
  name: "כושר, אימונים ואומנויות לחימה",
  description: "מאמנים אישיים, סטודיו, קיקבוקס, יוגה ופילאטיס: מתעניינים, מנויים, שיעורי ניסיון ותזכורות",
  icon: "dumbbell",
  businessDescription: "[שם_העסק] – [סוג_האימונים] ב[עיר]. שעות פעילות: [שעות_פעילות]. אימון ניסיון: [אימון_ניסיון].",
  apps: [
    {
      name: "מתאמנים ומנויים",
      description: "ממתעניין ועד מנוי פעיל",
      color: "#16a34a",
      publicIntro: "רוצים לבוא לאימון ניסיון? השאירו פרטים ונחזור אליכם.",
      entities: [
        {
          key: "trials", name: "אימוני ניסיון", singular: "בקשת ניסיון", icon: "users", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "שם", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone", { required: true, list: true }),
            f("email", "מייל", "email"),
            f("discipline", "איזה אימון?", "text", { required: true, list: true }),
            f("level", "ניסיון קודם", "select", { options: ["מתחיל/ה", "יש קצת ניסיון", "מתקדם/ת"], list: true }),
            f("availability", "מתי נוח", "text"),
            f("notes", "פציעות או מגבלות שחשוב לדעת", "longtext"),
            f("status", "סטטוס", "select", { options: ["חדשה", "נוצר קשר", "נקבע ניסיון", "נרשם", "לא נרשם"], list: true }),
          ],
        },
        {
          key: "members", name: "מנויים", singular: "מנוי", icon: "id-card", boardField: "", publicForm: false,
          fields: [
            f("full_name", "שם", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone", { list: true }),
            f("email", "מייל", "email"),
            f("plan", "סוג מנוי", "text", { list: true }),
            f("plan_ends", "המנוי מסתיים", "date", { list: true }),
            f("medical_cert_ends", "הצהרת בריאות בתוקף עד", "date", { list: true }),
            f("marketing_ok", "הסכים לקבל עדכונים", "boolean"),
            f("notes", "הערות", "longtext"),
          ],
        },
        {
          key: "bookings", name: "הרשמות לשיעורים", singular: "הרשמה", icon: "calendar", boardField: "status", publicForm: false,
          fields: [
            f("member", "מתאמן", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone"),
            f("class_name", "שיעור", "text", { required: true, list: true }),
            f("starts_at", "מועד", "datetime", { required: true, list: true }),
            f("status", "סטטוס", "select", { options: ["נרשם", "אושר", "הגיע", "לא הגיע", "בוטל"], list: true }),
            f("review_requested", "נשלחה בקשת ביקורת", "boolean"),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "מאמן הקבלה",
      description: "עונה למתעניינים, מתאים להם אימון וקובע אימון ניסיון",
      instructions:
        "ענו באנרגיה טובה ובפשטות, רק מתוך המוח העסקי: סוגי אימונים, לו\"ז, מחירים, מנויים ומה להביא. כשזה עוזר להתאים אימון ועוד לא ידוע, שאלו פעם אחת מה המטרה, והציעו את האימון המתאים. כשמישהו מתעניין, רשמו בקשת ניסיון עם שם וטלפון. אם ההזמנה אונליין פעילה, קבעו אימון ניסיון בשעה פנויה; אחרת כתבו שהמאמן יחזור לתאם. אם מוזכרת פציעה או בעיה רפואית, המליצו להתייעץ עם רופא לפני שמתחילים, ורשמו את זה בהערות.",
      rules: "לא לתת ייעוץ רפואי או תזונתי.\nלא להבטיח תוצאה (קילוגרמים, זמן).\nלא לתת מחיר או הנחה שלא מופיעים במוח העסקי.",
      tools: ["knowledge", "read_data", "write_data", "booking"],
      greeting: "היי! איך אפשר לעזור?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "שימור מתאמנים",
      description: "מזכיר על אימוני ניסיון, עוקב אחרי מי שלא נרשם ומזכיר על חידוש מנוי",
      instructions:
        "פעם ביום: לבקשות ניסיון בסטטוס 'נקבע ניסיון' למחר הכינו תזכורת עם השעה, הכתובת ומה להביא. פעם בשבוע: למי שהגיע לניסיון ולא נרשם הכינו הודעת מעקב אישית אחת, ולמנויים שהמנוי שלהם מסתיים בשבוע הקרוב הכינו תזכורת חידוש. סכמו לבעל העסק מה הוכן.",
      rules: "הודעת מעקב אחת בלבד למי שלא נרשם.\nטון אישי, בלי לחץ.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "האימונים שלנו", body: "[סוגי_אימונים]\n\nלו\"ז שבועי: [לוח_זמנים]\nמה להביא: [מה_להביא]" },
    { title: "מנויים ומחירים", body: "[מחירים]\nאימון ניסיון: [אימון_ניסיון]\nהקפאה וביטול: [מדיניות_ביטול]" },
    { title: "שאלות נפוצות", body: "מתאים למתחילים? [מתחילים]\nיש חניה / מקלחות? [מתקנים]\nמאיזה גיל? [גיל]" },
  ],
  routines: [
    { name: "תזכורות לאימוני ניסיון של מחר", agent: "שימור מתאמנים", every_minutes: DAY, prompt: "הכן תזכורות לאימוני הניסיון של מחר, וסכם." },
    { name: "מעקב ניסיון וחידושים שבועי", agent: "שימור מתאמנים", every_minutes: WEEK, prompt: "הכן הודעות מעקב למי שהגיע לניסיון ולא נרשם ותזכורות חידוש למנויים שמתחדשים השבוע, וסכם." },
  ],
  placeholders: ["שם_העסק", "סוג_האימונים", "עיר", "שעות_פעילות", "אימון_ניסיון", "סוגי_אימונים", "לוח_זמנים", "מחירים"],
};
