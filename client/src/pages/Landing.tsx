import { Link } from "wouter";
import { Bot, Brain, LayoutGrid, MessageCircle, Globe, Zap } from "lucide-react";
import { BRAND } from "@shared/brand";
import { Logo } from "../components/Logo";

const FEATURES = [
  { icon: LayoutGrid, title: "אפליקציה מתיאור אחד", text: "כותבים מה העסק צריך – CRM, הזמנות, מלאי, תורים – ומקבלים אפליקציה עובדת עם מסד נתונים, לוח קנבן, ייבוא/ייצוא וטופס ציבורי." },
  { icon: Bot, title: "צוות סוכני AI", text: "סוכן מנהל וסוכנים מומחים תחתיו, עם ידע, כלים וכללים. הם עונים ללקוחות, מעדכנים נתונים ומכינים הודעות – 24/7." },
  { icon: Brain, title: "מוח עסקי", text: "מעלים מסמכים, מחירונים ונהלים. שואלים שאלות ומקבלים תשובות מבוססות על המידע והנתונים האמיתיים של העסק." },
  { icon: MessageCircle, title: "וואטסאפ, אתר ומייל", text: "וידג'ט צ'אט לאתר בשורת קוד אחת, חיבור לוואטסאפ דרך Twilio, ומענה אוטומטי למיילים נכנסים." },
  { icon: Zap, title: "שגרות אוטומטיות", text: "סוכנים שרצים לפי לוח זמנים: דוח לידים יומי, תזכורות מעקב, בדיקת הזמנות פתוחות." },
  { icon: Globe, title: "API פתוח", text: "מפתחות API לכל עסק, לחיבור למערכות אחרות, Zapier ו-Make." },
];

export default function Landing() {
  return (
    <div className="min-h-full bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-2xl" />
        <div className="flex gap-2">
          <Link href="/login" className="rounded-lg px-4 py-2 font-medium text-slate-600 hover:bg-slate-100">התחברות</Link>
          <Link href="/register" className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">התחילו בחינם</Link>
        </div>
      </header>
      <section className="mx-auto max-w-4xl px-6 pb-16 pt-14 text-center">
        <h1 className="text-4xl font-extrabold leading-tight text-slate-900 md:text-6xl">{BRAND.tagline}</h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
          פלטפורמה אחת שבונה לעסק את התוכנה שהוא צריך, מפעילה צוות סוכני AI שעובד בשבילו, ויודעת לענות על כל שאלה מתוך הנתונים שלו.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/register" className="rounded-xl bg-brand-600 px-6 py-3 text-lg font-semibold text-white shadow-lg shadow-brand-600/20 hover:bg-brand-700">
            פתחו חשבון
          </Link>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-5 px-6 pb-24 md:grid-cols-3">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-2xl border border-slate-200 p-6">
            <f.icon className="mb-3 size-7 text-brand-600" />
            <h3 className="text-lg font-bold">{f.title}</h3>
            <p className="mt-2 text-slate-600">{f.text}</p>
          </div>
        ))}
      </section>
      <footer className="border-t border-slate-100 py-6 text-center text-sm text-slate-400">© {new Date().getFullYear()} {BRAND.name}</footer>
    </div>
  );
}
