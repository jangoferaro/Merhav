import type { Template } from "./types";
import { WEEK, f } from "./helpers";

export const heFreelancer: Template = {
  key: "he-freelancer",
  locale: "he",
  vertical: "services",
  name: "פרילנסרים ונותני שירות",
  description: "יועצים, מעצבים, מאמנים, רואי חשבון ומשרדים קטנים: לידים, לקוחות, פרויקטים וגבייה",
  icon: "briefcase",
  businessDescription: "[שם_העסק] – [מה_אני_עושה] עבור [קהל_יעד]. שעות זמינות: [שעות_פעילות].",
  apps: [
    {
      name: "לקוחות ופרויקטים",
      description: "מליד ראשון ועד תשלום שהתקבל",
      color: "#0891b2",
      publicIntro: "רוצים לשמוע עוד? השאירו פרטים ואחזור אליכם לשיחת היכרות.",
      entities: [
        {
          key: "leads", name: "לידים", singular: "ליד", icon: "users", boardField: "stage", publicForm: true,
          fields: [
            f("full_name", "שם", "text", { required: true, list: true }),
            f("phone", "טלפון", "phone", { required: true, list: true }),
            f("email", "מייל", "email", { list: true }),
            f("company", "חברה / עסק", "text"),
            f("need", "במה אפשר לעזור?", "longtext", { required: true }),
            f("budget", "תקציב משוער", "text"),
            f("stage", "שלב", "select", { options: ["חדש", "שיחת היכרות", "הצעה נשלחה", "נסגר", "לא נסגר"], list: true }),
          ],
        },
        {
          key: "projects", name: "פרויקטים", singular: "פרויקט", icon: "folder", boardField: "status", publicForm: false,
          fields: [
            f("name", "פרויקט", "text", { required: true, list: true }),
            f("client", "לקוח", "text", { required: true, list: true }),
            f("due_date", "דדליין", "date", { list: true }),
            f("amount", "מחיר", "currency", { list: true }),
            f("status", "סטטוס", "select", { options: ["לא התחיל", "בעבודה", "בבדיקה", "נמסר"], list: true }),
            f("notes", "הערות", "longtext"),
          ],
        },
        {
          key: "payments", name: "גבייה", singular: "תשלום", icon: "receipt", boardField: "status", publicForm: false,
          fields: [
            f("client", "לקוח", "text", { required: true, list: true }),
            f("project", "פרויקט", "text", { list: true }),
            f("amount", "סכום", "currency", { required: true, list: true }),
            f("due_date", "לתשלום עד", "date", { list: true }),
            f("status", "סטטוס", "select", { options: ["להפיק חשבונית", "חשבונית נשלחה", "שולם", "באיחור"], list: true }),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "העוזר האישי",
      description: "עונה לפניות מהאתר, מסביר על השירותים ורושם לידים מסודרים",
      instructions:
        "ענו בצורה מקצועית ונעימה על שאלות לגבי השירותים, דרך העבודה והמחירים – רק מתוך המוח העסקי. כשמישהו מתעניין, בקשו שם, מייל, טלפון ותיאור קצר של הצורך, ורשמו ליד חדש. הציעו שיחת היכרות: אם ההזמנה אונליין פעילה, בדקו זמינות וקבעו את השיחה ביומן; אחרת כתבו שבעל העסק יחזור לתאם.",
      rules: "לא להתחייב למחיר או ללוח זמנים שלא מופיעים במוח העסקי.\nלא למסור פרטים על לקוחות אחרים.",
      tools: ["knowledge", "read_data", "write_data", "booking"],
      greeting: "היי! אני העוזר הדיגיטלי של העסק. איך אפשר לעזור?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "מעקב וגבייה",
      description: "מזכיר על לידים שצריך לחזור אליהם וחשבונות שלא שולמו",
      instructions:
        "פעם בשבוע: מצאו לידים בשלב 'הצעה נשלחה' שלא התקדמו כבר שבוע, והכינו לכל אחד הודעת מעקב קצרה ואישית. מצאו תשלומים בסטטוס 'חשבונית נשלחה' שעבר מועד התשלום שלהם או 'באיחור', והכינו תזכורת תשלום מנומסת. סכמו לבעל העסק מה הוכן.",
      rules: "טון מנומס ולא לוחץ.\nתזכורת תשלום אחת בשבוע לכל חשבון לכל היותר.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "השירותים שלי", body: "[רשימת_שירותים]\n\nלמי זה מתאים: [קהל_יעד]\nאיך נראה תהליך העבודה: [תהליך]" },
    { title: "מחירים ותנאים", body: "[מחירים]\nתנאי תשלום: [תנאי_תשלום]\nמה כלול ומה לא: [כלול]" },
    { title: "שאלות נפוצות", body: "כמה זמן לוקח פרויקט? [משך]\nעובדים גם מרחוק? [מרחוק]\nאיך מתחילים? שיחת היכרות קצרה ללא עלות." },
  ],
  routines: [{ name: "מעקב לידים וגבייה שבועי", agent: "מעקב וגבייה", every_minutes: WEEK, prompt: "הכן הודעות מעקב ללידים שהצעה נשלחה אליהם ולא התקדמו, ותזכורות לתשלומים שעבר מועדם, וסכם." }],
  placeholders: ["שם_העסק", "מה_אני_עושה", "קהל_יעד", "שעות_פעילות", "רשימת_שירותים", "מחירים", "תנאי_תשלום"],
};
