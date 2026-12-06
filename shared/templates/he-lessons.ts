import type { Template } from "./types";
import { DAY, WEEK, f } from "./helpers";

export const heLessons: Template = {
  key: "he-lessons",
  locale: "he",
  vertical: "education",
  name: "מורים פרטיים ושיעורים",
  description: "שיעורים פרטיים, מורי נהיגה, מוזיקה ושפות, הכנה לבגרות: תלמידים, שיעורים, תשלומים ותזכורות",
  icon: "graduation-cap",
  businessDescription: "[שם_העסק] – שיעורים פרטיים ב[מקצוע] ל[קהל_יעד], ב[מיקום_השיעורים]. שעות פעילות: [שעות_פעילות].",
  apps: [
    {
      name: "תלמידים ושיעורים",
      description: "מפנייה ראשונה ועד שיעור ששולם",
      color: "#7c3aed",
      publicIntro: "רוצים לקבוע שיעור ראשון? השאירו פרטים ואחזור אליכם.",
      entities: [
        {
          key: "students", name: "תלמידים", singular: "תלמיד", icon: "users", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "שם התלמיד", "text", { required: true, list: true }),
            f("parent_name", "שם ההורה (לתלמידים צעירים)", "text"),
            f("phone", "טלפון", "phone", { required: true, list: true }),
            f("level", "כיתה / רמה", "text", { list: true }),
            f("goal", "מה המטרה?", "longtext", { required: true }),
            f("status", "סטטוס", "select", { options: ["פנייה חדשה", "שיעור ראשון נקבע", "תלמיד פעיל", "הפסיק"], list: true }),
          ],
        },
        {
          key: "lessons", name: "שיעורים", singular: "שיעור", icon: "calendar", boardField: "status", publicForm: false,
          fields: [
            f("student", "תלמיד", "text", { required: true, list: true }),
            f("date", "תאריך", "date", { required: true, list: true }),
            f("topic", "נושא", "text", { list: true }),
            f("homework", "שיעורי בית", "longtext"),
            f("price", "מחיר", "currency", { list: true }),
            f("status", "סטטוס", "select", { options: ["מתוכנן", "התקיים", "בוטל", "שולם"], list: true }),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "עוזר השיעורים",
      description: "עונה לתלמידים ולהורים, מסביר על השיעורים וקובע שיעור ראשון",
      instructions:
        "ענו לתלמידים ולהורים בחום ובבהירות, רק מתוך המוח העסקי: מקצועות, רמות, מחירים, משך שיעור ומיקום. כשמישהו מתעניין, בררו את מה שעוד חסר (המטרה, הכיתה או הרמה, שם וטלפון), שאלה אחת בכל פעם ובלי לשאול שוב מה שכבר נאמר, ורשמו תלמיד חדש. אם ההזמנה אונליין פעילה, הציעו שעה פנויה לשיעור ראשון וקבעו אותה; אחרת כתבו שהמורה יחזור לתאם.",
      rules: "לא להבטיח ציון או תוצאה במבחן.\nלא לתת מחיר שלא מופיע במוח העסקי.\nעם קטינים: לבקש פרטי הורה לתיאום.",
      tools: ["knowledge", "read_data", "write_data", "booking"],
      greeting: "היי! אני העוזר של המורה. על איזה מקצוע או מבחן מדובר?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "תזכורות ותשלומים",
      description: "מזכיר על שיעורים של מחר ועל שיעורים שלא שולמו",
      instructions:
        "פעם ביום: לשיעורים 'מתוכנן' של מחר הכינו תזכורת קצרה לתלמיד או להורה עם השעה, המקום ומה להביא. פעם בשבוע: לשיעורים 'התקיים' שעדיין לא שולמו הכינו תזכורת תשלום מנומסת. סכמו לבעל העסק מה הוכן.",
      rules: "טון חם ולא לוחץ.\nתזכורת תשלום אחת בשבוע לכל שיעור לכל היותר.",
      tools: ["read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "השיעורים שלי", body: "[מקצועות_ורמות]\n\nאיך נראה שיעור: [מבנה_שיעור]\nאיפה: [מיקום_השיעורים]" },
    { title: "מחירים ותנאים", body: "[מחירים]\nביטול שיעור: [מדיניות_ביטול]\nאמצעי תשלום: [אמצעי_תשלום]" },
    { title: "שאלות נפוצות", body: "יש שיעור ניסיון? [שיעור_ניסיון]\nאפשר גם בזום? [אונליין]\nכמה שיעורים צריך לפני מבחן? תלוי במטרה. נתאם בשיעור הראשון." },
  ],
  routines: [
    { name: "תזכורות לשיעורי מחר", agent: "תזכורות ותשלומים", every_minutes: DAY, prompt: "הכן תזכורות לשיעורים המתוכננים למחר, וסכם." },
    { name: "תזכורות תשלום שבועיות", agent: "תזכורות ותשלומים", every_minutes: WEEK, prompt: "הכן תזכורות תשלום לשיעורים שהתקיימו ולא שולמו, וסכם." },
  ],
  placeholders: ["שם_העסק", "מקצוע", "קהל_יעד", "מיקום_השיעורים", "שעות_פעילות", "מקצועות_ורמות", "מחירים", "מדיניות_ביטול"],
};
