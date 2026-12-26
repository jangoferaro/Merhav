import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "wouter";
import { BookOpen, Brain, CalendarCheck, CheckCircle2, ChevronDown, Clapperboard, DatabaseBackup, DoorOpen, Globe, LayoutGrid, LineChart, LockKeyhole, Mail, MessageCircle, Newspaper, Phone, ScrollText, ShieldCheck, UserRoundCheck } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { useReveal } from "../lib/reveal";
import { motionOff } from "../lib/motion";
import { Worth } from "../components/Worth";
import { MotionToggle } from "../components/MotionToggle";
import { FlappingBee } from "../components/Bee";
import { MuseHome, museTold } from "../components/MuseHome";
import { SeeHer } from "../components/SeeHer";
import LandingIt from "./LandingIt";
import { HOME } from "@shared/home";
import { PRICES, SITE_PRICE, TRIAL_DAYS } from "@shared/plans";
import { HomePrices } from "../components/HomePrices";

/*
 * Landing page of the Israeli market (BEESNESS.ai), built on the brand book v1.0:
 * Lavender identity surfaces, Forest for logo and headings, one Orange call to action with Ink text,
 * Rubik 400/700, 8px buttons, 16px cards, short motion (150-250ms).
 * The copy lives here, not in the dictionaries: this page exists only in Hebrew.
 * Voice: direct, confident, human. Every claim describes what the product does; no invented numbers.
 */

const AGENTS = [
  {
    n: "01",
    name: "סוכן שיווק",
    role: "יוצר עניין",
    short: "מסר וקמפיין מותאמים לקהל.",
    does: ["פוסטים, סטוריז וסרטונים קצרים לרשתות", "תמונות שנוצרות מאפס לפי העסק שלכם", "דף נחיתה לעסק, כתוב מהפרופיל"],
  },
  {
    n: "02",
    name: "סוכן לידים",
    role: "מזהה התאמה",
    short: "פנייה עם מידע להמשך טיפול.",
    does: ["עונה לכל פנייה באתר, בוואטסאפ ובמייל", "אוסף שם, טלפון ומה הלקוח צריך", "מעביר אליכם שיחה ברגע שצריך אדם"],
  },
  {
    n: "03",
    name: "סוכן מכירות",
    role: "מקדם את השיחה",
    short: "הצעד הבא בדרך לעסקה.",
    does: ["קובע תורים ביומן לפי השעות שלכם", "מכין תזכורת יום לפני ומעקב אחרי", "מבקש ביקורת בגוגל מלקוחות אחרי השירות, בלי תמורה (אוטומטית לכל לקוח עם מודול הביקורות)"],
  },
] as const;

const STEPS = [
  { title: "מספרים על העסק", text: "שירותים, מחירים, שעות, איך אתם מדברים עם לקוחות. כעשר דקות, פעם אחת." },
  { title: "בוחרים צוות לתחום", text: "קוסמטיקה וטיפוח, בעלי מקצוע, פרילנסרים ונותני שירות. הצוות מגיע מוכן לעבודה." },
  { title: "מחברים ומאשרים", text: "צ'אט באתר, וואטסאפ, טלפון ומייל. לקוח שפונה מקבל תשובה מיד, מהמידע של העסק. הודעות שהצוות יוזם ותזכורות מחכות לאישור שלכם, עד שתחליטו אחרת." },
] as const;

/** Safety and control: every line here is how the product already behaves. */
const CONTROL = [
  { icon: UserRoundCheck, title: "אתם מחליטים מה יוצא לבד", text: "לקוח שפונה מקבל תשובה מיד, רק מהמידע של העסק. הודעות שהצוות יוזם ותזכורות מחכות לכם, ותורים נקבעים מיד או מחכים לאישורכם, לפי מה שתבחרו. משחררים כל סוג בנפרד, וכפתור אחד עוצר הכל ומחזיר את המענה אליכם." },
  { icon: ScrollText, title: "החוקים שלכם קודמים", text: "כותבים לכל סוכן מה אסור לו לעשות ולהגיד, והוא עומד בזה בכל שיחה. הנחה שלא נתתם לא תוצע." },
  { icon: BookOpen, title: "לא ממציא", text: "התשובות מגיעות מהפרופיל ומהמסמכים של העסק. כשאין תשובה, השיחה עוברת אליכם עם סיכום קצר." },
  { icon: Mail, title: "המייל נשאר שלכם", text: "ב-Gmail הצוות מסכם ומכין טיוטות. הוא אף פעם לא שולח מייל בשמכם." },
  { icon: ShieldCheck, title: "שקוף ללקוחות", text: "הסוכן מציג את עצמו כעוזר AI. לקוח שמבקש אדם מקבל אתכם." },
  { icon: LockKeyhole, title: "הפרטים מוגנים", text: "פרטים אישיים נשמרים מוצפנים, ואף עסק לא רואה מידע של עסק אחר." },
  { icon: DatabaseBackup, title: "גיבוי כל יום", text: "עותק של הנתונים נשמר ונבדק בכל יום, כדי ששום דבר לא ילך לאיבוד." },
  { icon: DoorOpen, title: "עוזבים מתי שרוצים", text: "מבטלים מתי שרוצים. מוחקים את החשבון, וכל המידע של העסק נמחק איתו." },
] as const;

const MORE = [
  { icon: MessageCircle, title: "וואטסאפ עם הצוות", text: "כותבים או מקליטים למנכ\"לית מהוואטסאפ שלכם, כמו לעובדת. היא מחלקת את העבודה ומחזירה תשובה." },
  { icon: Phone, title: "מענה טלפוני", text: "העוזרת עונה לשיחות בקול, עונה על שאלות וקובעת תורים. כשצריך אדם, השיחה עוברת אליכם." },
  { icon: CalendarCheck, title: "יומן ותורים, גם ב-Google", text: "דף קביעת תור, תזכורות, וסנכרון עם יומן Google: זמן תפוס אצלכם לא ייפתח ללקוחות." },
  { icon: Clapperboard, title: "סטודיו תוכן", text: "פוסטים, סטוריז וסרטונים קצרים, עם תמונות שנוצרות מאפס לפי העסק." },
  { icon: Newspaper, title: "בלוג וקידום בגוגל", text: "מאמרים שהצוות כותב על הנושאים שהלקוחות שלכם מחפשים, מתפרסמים בדף העסק אחרי אישור." },
  { icon: Brain, title: "זוכר אתכם ואת הלקוחות", text: "ההעדפות שלכם נשמרות, ולקוח שחוזר מקבל מענה שמכיר את התורים וההיסטוריה שלו." },
  { icon: LayoutGrid, title: "אפליקציות לעסק", text: "כותבים במילים מה צריך, ומקבלים מערכת לקוחות, הזמנות או מלאי." },
  { icon: Globe, title: "דף עסק ודומיין", text: "דף נחיתה עם שירותים, מחירים, צ'אט ומפה. אפשר עם דומיין משלכם." },
  { icon: LineChart, title: "תוצאות", text: "כמה פניות, כמה תורים, כמה ביקורות: יום אחרי יום, בלי לנחש." },
] as const;

const FAQ = [
  { q: "צריך ידע טכני?", a: "לא. ממלאים פרטים על העסק, בוחרים צוות ומחברים ערוץ. את הצ'אט לאתר מדביקים בשורה אחת, או משתמשים בדף העסק שלנו." },
  { q: "הסוכן שולח הודעות בלי שאני יודע?", a: "לא. לקוח שפונה מקבל תשובה מיד, רק מהמידע של העסק, וכל שיחה נשמרת אצלכם. הודעות שהצוות יוזם ותזכורות מחכות לאישור שלכם, עד שתחליטו לשחרר אותן. תורים נקבעים מיד, ואפשר לבחור שגם הם יחכו לאישור." },
  { q: "מה קורה כשהסוכן לא יודע לענות?", a: "הוא לא ממציא. הוא מעביר את השיחה אליכם עם סיכום קצר, ואתם ממשיכים מאותה נקודה." },
  { q: "אפשר לדבר עם הצוות בקול?", a: "כן. מקליטים הודעה קולית בוואטסאפ או מדברים במיקרופון במשרד, ושומעים את התשובה. לקוח ששולח הודעה קולית מקבל תשובה בכתב וגם בקול, ומי שמתקשר לעסק מקבל מענה טלפוני." },
  { q: "זה מתחבר ליומן ולמייל שלי?", a: "יומן Google מתחבר בלחיצה: הזמנים התפוסים שלכם לא נפתחים ללקוחות, וכל תור חדש נכנס ליומן. אפשר לחבר גם את Gmail, והצוות יסכם לכם מיילים ויכין טיוטות. הוא אף פעם לא שולח מייל בשמכם." },
  { q: "כמה זה עולה?", a: `${TRIAL_DAYS} יום ניסיון עם כל מה שכלול במסלול Pro, בלי כרטיס אשראי. אחר כך בוחרים מסלול: Starter ב-${PRICES.he.starter}, Pro ב-${PRICES.he.pro} או Business ב-${PRICES.he.business} לחודש, כולל מע"מ. יש גם מסלול חינמי.` },
  { q: "אפשר רק לקנות אתר?", a: `כן. אנחנו בונים לכם אתר, ואם הוא מוצא חן בעיניכם קונים את הקבצים ב-${SITE_PRICE.he}, תשלום אחד. אפשר להעלות אותם לכל אחסון ולצאת בלי מסלול. הצ'אט, היומן והשינויים של הצוות נשארים במסלול.` },
] as const;

function Bee({ className = "", reverse = false }: { className?: string; reverse?: boolean }) {
  return <img src={`/brand/beesness/${reverse ? "bee-reverse" : "bee"}.svg`} alt="" aria-hidden className={className} />;
}

/** What each agent is doing right now, in the hero illustration (an illustration, not live data). */
const DOING = ["פוסט חדש מוכן לאישור", "פנייה חדשה: אימון ניסיון", "נקבע תור: מחר ב-10:00"] as const;

/** Bees crossing the hero behind the text: the team at work in the background. */
type BeePath = { d: string; dur: number; delay: number; size: number };

function FlyingBees({ reverse = false, paths, mobile = [] }: { reverse?: boolean; paths: BeePath[]; mobile?: BeePath[] }) {
  const bee = (p: BeePath, i: number) => {
    const style = { offsetPath: `path("${p.d}")`, width: p.size, height: p.size, "--dur": `${p.dur}s`, "--delay": `${p.delay}s` } as CSSProperties;
    // On a dark band the light bee; on light surfaces the bee beats its wings as it flies.
    return reverse ? (
      <img key={i} src="/brand/beesness/bee-reverse.svg" alt="" className="bee-flyer" style={style} />
    ) : (
      <span key={i} className="bee-flyer" style={style}>
        <FlappingBee className="size-full" />
      </span>
    );
  };
  return (
    <>
      {/* Wide screens: paths on a 1280px frame centred like the content, in the open space beside the text. */}
      <div className="pointer-events-none absolute inset-0 hidden overflow-hidden md:block" aria-hidden>
        <div className="absolute inset-y-0 left-1/2 w-[1280px] -translate-x-1/2">{paths.map(bee)}</div>
      </div>
      {/* Phones: short crossings through the margins (above the heading, under the buttons), on a 420px frame. */}
      {mobile.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden md:hidden" aria-hidden>
          <div className="absolute inset-y-0 left-1/2 w-[420px] -translate-x-1/2">{mobile.map(bee)}</div>
        </div>
      )}
    </>
  );
}

/** Each agent's own bee pose: marketing on the wing, leads probing, sales pushing off. */
const POSE = ["05", "27", "11"] as const;

/** The three agents passing one contact along: marketing, leads, sales. */
function TeamFlow() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (motionOff()) return;
    const id = setInterval(() => !motionOff() && setStep((s) => (s + 1) % AGENTS.length), 2600);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="relative mx-auto w-full max-w-sm" aria-label="סוכן שיווק, סוכן לידים, סוכן מכירות">
      {AGENTS.map((a, i) => {
        const active = i === step;
        return (
          <div key={a.n} className="bees-in" style={{ "--d": `${300 + i * 150}ms` } as CSSProperties}>
            <div
              className={`relative flex items-center justify-between gap-4 rounded-2xl bg-cream px-6 py-5 shadow-sm ring-2 transition duration-200 ${active ? "-translate-y-0.5 shadow-lg ring-orange" : "ring-transparent"} ${i === 1 ? "md:translate-x-[-28px]" : ""}`}
            >
              <div>
                <p className="text-xl font-bold">{a.name}</p>
                <p className="text-sm text-ink/70">{a.role}</p>
              </div>
              <span className="bee-bob" style={{ animationDelay: `${i * -0.8}s` }}>
                {active ? <FlappingBee className="block size-14" /> : <img src={`/brand/beesness/bees/${POSE[i]}.svg`} alt="" aria-hidden className="size-14" />}
              </span>
              {active && (
                <span key={`toast-${step}`} className="bees-toast absolute -top-4 end-4 flex items-center gap-1.5 rounded-full bg-forest px-3 py-1 text-xs font-bold text-cream shadow-md">
                  <span className="size-1.5 rounded-full bg-orange" /> {DOING[i]}
                </span>
              )}
            </div>
            {i < AGENTS.length - 1 && (
              <div className="flex justify-center py-1" aria-hidden>
                <span className="relative flex h-7 flex-col items-center">
                  <span className="h-5 w-0.5 bg-orange/40" />
                  <span className="size-2.5 rounded-full bg-orange/40" />
                  {step === i && <span key={`dot-${step}`} className="bees-travel absolute top-0 size-2.5 rounded-full bg-orange" style={{ "--travel": "18px", animation: "bees-travel 2.4s ease-in-out forwards" } as CSSProperties} />}
                </span>
              </div>
            )}
          </div>
        );
      })}
      <p className="mt-3 text-center text-xs text-ink/75">המחשת תהליך</p>
    </div>
  );
}

const DAY = [
  { time: "08:00", title: "תדריך בוקר בוואטסאפ", text: "מה קרה מאתמול, מי מחכה לכם, התורים של היום, ורעיון אחד לפוסט. עונים \"כן\" והוא מוכן." },
  { time: "10:30", title: "לקוחה שולחת הודעה קולית", text: "העוזרת מבינה, בודקת זמנים פנויים וקובעת תור. הלקוחה מקבלת תשובה בכתב וגם בקול." },
  { time: "13:00", title: "מישהו מתקשר לעסק", text: "המענה הטלפוני עונה, מסביר מחירים וקובע תור. התור נכנס גם ליומן Google שלכם." },
  { time: "16:00", title: "התראה אחת, כשבאמת צריך", text: "\"מחר עוד אין תורים. להוציא פוסט עם הזמנה?\" לכל היותר שתי התראות ביום, אף פעם לא בלילה." },
  { time: "20:00", title: "מאמר לבלוג מחכה לאישור", text: "הצוות כתב על שאלה שלקוחות שואלים. קוראים, מאשרים, והוא עולה לדף העסק." },
] as const;

const DEPTS = [
  { name: "שיווק", task: "פוסט לאינסטגרם" },
  { name: "מכירות", task: "הצעת מחיר ללקוח" },
  { name: "שירות", task: "מענה לביקורת" },
  { name: "תפעול", task: "סיכום התורים של השבוע" },
] as const;

/** The live office in miniature: the CEO passes work to one department after another (an illustration). */
function OfficeDemo() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (motionOff()) return;
    const id = setInterval(() => !motionOff() && setStep((s) => (s + 1) % DEPTS.length), 2200);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="rounded-2xl bg-cream/5 p-5 ring-1 ring-cream/15" aria-label="המחשה של המשרד החי">
      <div className="mx-auto flex w-fit items-center gap-3 rounded-2xl bg-lavender px-5 py-3 text-forest">
        <FlappingBee className="size-10" />
        <div>
          <p className="font-bold">מאיה · מנכ"לית</p>
          <p className="text-sm text-ink/75">מחלקת: {DEPTS[step].name}</p>
        </div>
      </div>
      <div className="mt-5 grid grid-cols-2 gap-3">
        {DEPTS.map((d, i) => {
          const on = i === step;
          return (
            <div key={d.name} className={`rounded-xl p-3 transition duration-200 ${on ? "bg-cream text-forest ring-2 ring-orange" : "bg-cream/10"}`}>
              <p className="font-bold">{d.name}</p>
              <div className="mt-2 flex gap-1.5" aria-hidden>
                {Array.from({ length: 6 }, (_, k) => (
                  <span key={k} className={`size-3 rounded-full ${on && k < 3 ? "animate-pulse bg-orange" : on ? "bg-forest/25" : "bg-cream/25"}`} />
                ))}
              </div>
              <p className={`mt-2 truncate text-sm ${on ? "font-bold" : "text-cream/80"}`}>{on ? d.task : "ממתינים"}</p>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-center text-xs text-cream/80">המחשה</p>
    </div>
  );
}

const cta = "inline-flex items-center justify-center gap-2 rounded-lg bg-orange px-7 py-3.5 text-lg font-bold text-ink transition duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-orange/30";

export default function Landing() {
  const { locale, brand } = useI18n();
  // The title it is found by, while it is on the screen.
  useEffect(() => {
    document.title = HOME[locale].title;
    return () => void (document.title = brand.name);
  }, [locale, brand.name]);
  // The Italian market (AIGENTI.it) has its own page, written for B&B and agriturismo owners.
  useReveal(locale !== "it");
  if (locale === "it") return <LandingIt />;
  return (
    <div className="min-h-full bg-cream text-forest">
      <MotionToggle />
      <main>
      {/* Hero: the brand meets the business. */}
      <section className="relative isolate bg-lavender">
        <FlyingBees
          paths={[
            // Under the agents, up through the gap between the columns, out above the headline.
            { d: "M -80 690 C 200 650, 420 720, 600 640 C 700 590, 640 300, 650 200 C 660 120, 900 110, 1400 120", dur: 17, delay: 1.5, size: 30 },
            // Along the bottom of the hero, under the call to action.
            { d: "M -80 705 C 300 740, 700 670, 1000 712 S 1250 690, 1400 700", dur: 23, delay: 10, size: 24 },
          ]}
          mobile={[
            // Across the gap between the header and the headline.
            { d: "M -60 120 C 60 96, 200 140, 300 108 S 420 92, 480 112", dur: 9, delay: 0.8, size: 24 },
          ]}
        />
        <header className="relative mx-auto flex max-w-6xl items-center gap-6 px-6 py-5">
          <img src="/brand/beesness/logo-stacked.svg" alt="BEESNESS.ai" className="h-14 w-auto md:h-16" />
          <nav className="ms-auto hidden items-center gap-7 font-medium md:flex">
            <a href="#team" className="transition duration-200 hover:text-ink/70">הצוות</a>
            <a href="#office" className="transition duration-200 hover:text-ink/70">המשרד החי</a>
            <a href="#check" className="transition duration-200 hover:text-ink/70">תראו אותה עונה</a>
            {museTold() && <a href="#muse" lang="en" className="transition duration-200 hover:text-ink/70">Muse</a>}
            <a href="#worth" className="transition duration-200 hover:text-ink/70">כמה זה חוסך</a>
            <a href="#prices" className="transition duration-200 hover:text-ink/70">מחירים</a>
            <a href="#faq" className="transition duration-200 hover:text-ink/70">שאלות</a>
          </nav>
          <div className="ms-auto flex items-center gap-2 md:ms-0">
            <Link href="/login" className="rounded-lg px-4 py-2 font-bold transition duration-200 hover:bg-white/40">כניסה</Link>
            <Link href="/register" className="rounded-lg bg-forest px-4 py-2 font-bold text-cream transition duration-200 hover:bg-ink">בואו נתחיל</Link>
          </div>
        </header>

        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-6 pb-20 pt-10 md:grid-cols-[1.15fr_1fr] md:pb-28 md:pt-16">
          <div>
            <h1 className="text-[3.2rem] font-bold leading-[1.08] md:text-7xl">
              <span className="bees-in block">צוות שלם.</span>
              <span className="bees-in block" style={{ "--d": "120ms" } as CSSProperties}>מטרה אחת:</span>
              <span className="bees-in relative inline-block" style={{ "--d": "240ms" } as CSSProperties}>
                יותר מכירות.
                <span className="bees-underline absolute inset-x-0 -bottom-2 h-1.5 rounded-full bg-orange" />
              </span>
            </h1>
            <p className="bees-in mt-9 text-xl md:text-2xl" style={{ "--d": "380ms" } as CSSProperties}>
              צוות סוכני <span className="latin">AI</span> לשיווק ולמכירות.
            </p>
            <p className="bees-in mt-3 max-w-lg text-lg text-ink/75" style={{ "--d": "460ms" } as CSSProperties}>לעסקים קטנים ולעצמאים בישראל. כל סוכן מקבל תפקיד, מעביר את הקשר ומקדם את הצעד הבא.</p>
            <div className="bees-in mt-9 flex flex-wrap items-center gap-4" style={{ "--d": "560ms" } as CSSProperties}>
              <Link href="/register" className={cta}>הכירו את הצוות שלכם</Link>
              <span className="text-sm text-ink/70">{TRIAL_DAYS} יום ניסיון. בלי כרטיס אשראי.</span>
            </div>
          </div>

          {/* The work passes with the contact: marketing, leads, sales. */}
          <div data-nosnippet><TeamFlow /></div>
        </div>
        {/* Phones: a second bee low across the bottom of the hero, under the team illustration. */}
        <div className="absolute inset-x-0 bottom-0 h-14 md:hidden" aria-hidden>
          <FlyingBees paths={[]} mobile={[{ d: "M -60 34 C 120 14, 260 44, 480 22", dur: 11, delay: 4, size: 20 }]} />
        </div>
      </section>

      <div className="bg-forest py-6 text-center text-xl font-bold text-lavender md:text-2xl">
        שיווק <span className="mx-3 text-orange">•</span> לידים <span className="mx-3 text-orange">•</span> מכירות
      </div>

      {/* The result itself: their own business, answering its customer */}
      <section id="check" className="scroll-mt-6 bg-white px-6 py-20 md:py-24">
        <div className="mx-auto max-w-6xl">
          <SeeHer theme={{ button: "bg-orange text-ink hover:-translate-y-0.5 hover:shadow-lg hover:shadow-orange/30", input: "bg-cream text-ink ring-1 ring-forest/20 focus-visible:ring-orange", muted: "text-ink/70", bar: "bg-forest text-cream", her: "bg-orange text-ink", ground: "bg-cream", night: "bg-forest text-cream" }}>
            <h2 data-reveal className="text-4xl font-bold md:text-5xl">הדביקו את האתר שלכם. תראו אותה עונה ללקוח.</h2>
          </SeeHer>
        </div>
      </section>

      {museTold() && <MuseHome />}

      {/* The team */}
      <section id="team" className="scroll-mt-6 px-6 py-20 md:py-28">
        <div className="mx-auto max-w-6xl">
          <h2 data-reveal className="text-4xl font-bold md:text-5xl">העבודה עוברת עם הקשר.</h2>
          <p className="mt-4 max-w-2xl text-lg text-ink/75">שלושה תפקידים ברורים. כל סוכן יודע מה לעשות, וכל הצוות יודע לאן.</p>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {AGENTS.map((a, i) => (
              <article key={a.n} data-reveal style={{ "--d": `${i * 120}ms` } as CSSProperties} className={`flex flex-col rounded-2xl p-7 transition duration-200 hover:-translate-y-1 ${i === 0 ? "bg-lavender" : "bg-white"}`}>
                <div className="flex items-start justify-between">
                  <img src={`/brand/beesness/bees/${POSE[i]}.svg`} alt="" aria-hidden className="size-16" />
                  <span className="text-sm font-bold">{a.n}</span>
                </div>
                <h3 className="mt-6 text-2xl font-bold">{a.name}</h3>
                <p className="mt-1 text-lg font-bold">{a.role}</p>
                <p className="mt-2 text-ink/75">{a.short}</p>
                <ul className="mt-6 space-y-2.5 border-t border-forest/15 pt-5">
                  {a.does.map((d) => (
                    <li key={d} className="flex gap-2.5">
                      <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-orange" />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          <div data-reveal className="mt-6 rounded-2xl bg-forest px-6 py-5 text-center text-xl font-bold text-cream md:text-2xl">מידע רלוונטי + פעולה מוגדרת + צעד הבא</div>
        </div>
      </section>

      {/* The live office */}
      <section id="office" className="relative isolate scroll-mt-6 overflow-hidden bg-forest px-6 py-20 text-cream md:py-28">
        <FlyingBees
          reverse
          paths={[{ d: "M -80 60 C 100 30, 400 50, 700 10 S 1000 70, 1400 40", dur: 20, delay: 3, size: 26 }]}
          mobile={[{ d: "M -60 44 C 200 16, 320 56, 480 36", dur: 9, delay: 2, size: 22 }]}
        />
        <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-[1fr_1.1fr]">
          <div>
            <h2 data-reveal className="text-4xl font-bold text-lavender md:text-5xl">31 סוכנים. מנכ"לית אחת. ואתם רואים אותם עובדים.</h2>
            <p data-reveal className="mt-5 text-lg text-cream/85">כותבים למנכ"לית מה צריך, במילים שלכם. היא מחלקת את העבודה בין ארבע מחלקות, ובמשרד החי רואים מי לקח מה, מה כל אחד עושה עכשיו, ומה כבר מוכן. הצוות המלא עובד בתקופת הניסיון ובמסלולי Pro ו-Business; ב-Starter בוחרים 8 סוכנים פעילים.</p>
            <ul className="mt-8 space-y-3 text-lg">
              {["שיווק, מכירות, שירות ותפעול, כל אחד עם מומחים משלו", "דברו במיקרופון ושמעו את התשובה בקול", "הודעה שהצוות יוזם ללקוח מחכה לאישור שלכם"].map((x) => (
                <li key={x} data-reveal className="flex gap-3">
                  <CheckCircle2 className="mt-1 size-5 shrink-0 text-orange" />
                  <span>{x}</span>
                </li>
              ))}
            </ul>
          </div>
          <div data-nosnippet><OfficeDemo /></div>
        </div>
      </section>

      {/* A day with the team */}
      <section id="day" className="scroll-mt-6 px-6 py-20 md:py-28">
        <div className="mx-auto max-w-4xl">
          <h2 data-reveal className="text-4xl font-bold md:text-5xl">יום עבודה עם הצוות.</h2>
          <p data-reveal className="mt-4 max-w-2xl text-lg text-ink/75">לא עוד מערכת שצריך לבדוק. הצוות פונה אליכם רק כשיש סיבה, ובשאר הזמן עובד.</p>
          <ol className="relative mt-12 space-y-8 border-s-2 border-orange/40 ps-8">
            {DAY.map((d, i) => (
              <li key={d.time} data-reveal style={{ "--d": `${i * 80}ms` } as CSSProperties} className="relative">
                <span className="absolute -start-[41px] top-1 grid size-5 place-items-center rounded-full bg-orange ring-4 ring-cream" aria-hidden />
                <p className="text-sm font-bold text-ink/70" dir="ltr">{d.time}</p>
                <h3 className="mt-1 text-2xl font-bold">{d.title}</h3>
                <p className="mt-1.5 text-lg leading-relaxed text-ink/75">{d.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="scroll-mt-6 bg-white px-6 py-20 md:py-28">
        <div className="mx-auto max-w-6xl">
          <h2 data-reveal className="text-4xl font-bold md:text-5xl">מתחילים היום.</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} data-reveal style={{ "--d": `${i * 120}ms` } as CSSProperties} className="border-t-4 border-orange pt-6">
                <span className="text-sm font-bold text-ink/75">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-2 text-2xl font-bold">{s.title}</h3>
                <p className="mt-3 text-lg leading-relaxed text-ink/75">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Safety and control: you stay in charge */}
      <section id="safety" className="scroll-mt-6 bg-lavender px-6 py-20 md:py-28">
        <div className="mx-auto max-w-6xl">
          <p data-reveal className="text-lg font-bold">בטיחות ושליטה</p>
          <h2 data-reveal className="mt-2 max-w-2xl text-4xl font-bold md:text-5xl">הצוות עובד. ההחלטות שלכם.</h2>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {CONTROL.map((c, i) => (
              <div key={c.title} data-reveal style={{ "--d": `${i * 90}ms` } as CSSProperties} className="rounded-2xl bg-cream p-6 transition duration-200 hover:-translate-y-1">
                <c.icon className="size-7" />
                <h3 className="mt-4 text-xl font-bold">{c.title}</h3>
                <p className="mt-2 leading-relaxed text-ink/75">{c.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* And around the team */}
      <section className="px-6 py-20 md:py-28">
        <div className="mx-auto max-w-6xl">
          <h2 data-reveal className="text-4xl font-bold md:text-5xl">וכל מה שמסביב.</h2>
          <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2">
            {MORE.map((m, i) => (
              <div key={m.title} data-reveal style={{ "--d": `${(i % 2) * 100}ms` } as CSSProperties} className="flex gap-5">
                <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-forest text-lavender">
                  <m.icon className="size-6" />
                </span>
                <div>
                  <h3 className="text-xl font-bold">{m.title}</h3>
                  <p className="mt-1.5 text-lg leading-relaxed text-ink/75">{m.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Worth />

      <HomePrices locale="he" />

      {/* FAQ */}
      <section id="faq" className="scroll-mt-6 bg-white px-6 py-20 md:py-28">
        <div className="mx-auto max-w-3xl">
          <h2 data-reveal className="text-4xl font-bold md:text-5xl">שאלות שעולות.</h2>
          <div className="mt-10 space-y-3">
            {FAQ.map((f) => (
              <details key={f.q} className="group rounded-2xl bg-cream px-6 py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-xl font-bold">
                  {f.q}
                  <ChevronDown className="size-5 shrink-0 transition duration-200 group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-lg leading-relaxed text-ink/75">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing */}
      <section className="relative isolate overflow-hidden bg-forest px-6 py-24 text-cream md:py-32">
        <FlyingBees
          reverse
          paths={[{ d: "M -80 330 C 300 420, 600 300, 900 380 S 1200 300, 1400 340", dur: 22, delay: 2, size: 30 }]}
          mobile={[{ d: "M -60 40 C 100 20, 260 60, 480 30", dur: 10, delay: 1, size: 24 }]}
        />
        <span className="absolute end-[12%] top-14 size-5 rounded-full bg-orange" aria-hidden />
        <div className="relative mx-auto max-w-6xl">
          <h2 data-reveal className="relative max-w-3xl text-4xl font-bold leading-tight text-lavender md:text-6xl">בואו נראה איזה צוות מתאים לעסק שלכם.</h2>
          <p className="mt-5 text-xl">הקשר עובר עם ההזדמנות.</p>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <Link href="/register" className={cta}>הכירו את הצוות שלכם</Link>
            <Bee reverse className="hidden h-14 w-auto md:block" />
          </div>
        </div>
      </section>

      </main>

      <footer className="bg-ink px-6 pb-20 pt-10 text-cream/70 md:pb-10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6">
          <img src="/brand/beesness/logo-horizontal-reverse.svg" alt="BEESNESS.ai" className="h-8 w-auto" />
          <nav className="flex flex-wrap gap-4 text-sm" aria-label="מידע משפטי">
            <Link href="/legal/terms" className="hover:text-cream">תנאי שימוש</Link>
            <Link href="/legal/privacy" className="hover:text-cream">פרטיות</Link>
            <Link href="/legal/accessibility" className="hover:text-cream">הצהרת נגישות</Link>
          </nav>
          <p className="text-sm">
            צוות סוכני <span className="latin">AI</span> לשיווק ולמכירות · <span dir="ltr">© {new Date().getFullYear()} I.T. PRACTICE LTD.</span>
          </p>
        </div>
      </footer>
    </div>
  );
}
