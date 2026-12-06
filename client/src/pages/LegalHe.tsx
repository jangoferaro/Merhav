import { Link, Redirect } from "wouter";
import { useI18n } from "../lib/i18n";
import type { ReactNode } from "react";

/*
 * Terms of use, privacy policy and accessibility statement of BEESNESS.ai (the Israeli product).
 * DRAFTS for review by an Israeli lawyer before launch: the operator's legal details are filled in
 * from OPERATOR below once they exist. The copy lives here because these pages exist only in Hebrew.
 */

const OPERATOR = {
  name: "BEESNESS.ai", // the legal entity's name once registered
  email: "", // contact e-mail on the beesness.ai domain
  accessibilityContact: "", // name and contact of the accessibility coordinator
  updated: "6 בדצמבר 2026",
};
const contact = OPERATOR.email || "כתובת המייל תפורסם כאן עם עליית הדומיין";

function Page({ title, children }: { title: string; children: ReactNode }) {
  // These are BEESNESS's pages; AIUTO.it has its own legal texts.
  const { brand } = useI18n();
  if (brand.key !== "beesness") return <Redirect to="/" />;
  return (
    <div className="min-h-full bg-cream text-ink">
      <header className="border-b border-forest/10 bg-lavender">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-4">
          <Link href="/"><img src="/brand/beesness/logo-horizontal.svg" alt="BEESNESS.ai" className="h-7 w-auto" /></Link>
          <nav className="flex gap-4 text-sm font-medium">
            <Link href="/legal/terms">תנאי שימוש</Link>
            <Link href="/legal/privacy">פרטיות</Link>
            <Link href="/legal/accessibility">נגישות</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <p role="note" className="mb-6 rounded-lg bg-orange/15 px-4 py-2 text-sm font-bold">טיוטה לבדיקה משפטית, לפני השקה.</p>
        <h1 className="mb-2 text-4xl font-bold text-forest">{title}</h1>
        <p className="mb-8 text-sm text-ink/75">עודכן לאחרונה: {OPERATOR.updated}</p>
        <div className="space-y-6 leading-relaxed [&_h2]:mt-8 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-forest [&_li]:ms-5 [&_li]:list-disc">{children}</div>
      </main>
    </div>
  );
}

export function TermsHe() {
  return (
    <Page title="תנאי שימוש">
      <p>ברוכים הבאים ל-{OPERATOR.name} ("השירות"): פלטפורמה שמעמידה לרשות עסקים צוות סוכני בינה מלאכותית לשיווק, מכירות ושירות לקוחות. השימוש בשירות כפוף לתנאים אלה.</p>
      <h2>1. מי יכול להשתמש</h2>
      <p>השירות מיועד לעסקים ולעצמאים. מי שנרשם מצהיר שהוא בן 18 ומעלה ומוסמך לפעול בשם העסק.</p>
      <h2>2. מה השירות עושה, ומה לא</h2>
      <ul>
        <li>הסוכנים מכינים תשובות, טיוטות הודעות, תוכן שיווקי, תורים ורשומות, על סמך המידע שהעסק הזין.</li>
        <li>תוכן שנוצר בבינה מלאכותית עלול להכיל טעויות. העסק אחראי לבדוק אותו לפני שימוש, ובפרט מחירים, הבטחות ופרטים מקצועיים.</li>
        <li>הודעות ללקוחות נשמרות כטיוטות לאישור העסק, אלא אם העסק בחר במפורש לשלוח אוטומטית.</li>
        <li>השירות אינו נותן ייעוץ משפטי, רפואי, פיננסי או מס.</li>
      </ul>
      <h2>3. אחריות העסק</h2>
      <ul>
        <li>להזין מידע נכון ולעדכן אותו.</li>
        <li>לשלוח דיוור שיווקי רק למי שנתן הסכמה, בהתאם לסעיף 30א לחוק התקשורת (בזק ושידורים).</li>
        <li>ליידע את לקוחותיו שהם משוחחים עם עוזר בינה מלאכותית (השירות מציג זאת בצ'אט).</li>
        <li>לא להשתמש בשירות לתוכן פוגעני, מטעה, מפר זכויות או בלתי חוקי.</li>
      </ul>
      <h2>4. תשלום, ניסיון וביטול</h2>
      <p>תקופת ניסיון של 30 יום, ללא כרטיס אשראי. לאחריה, המשך שימוש במסלול בתשלום לפי המחירון באתר, כולל מע"מ כחוק. אפשר לבטל בכל עת. הביטול נכנס לתוקף בסוף תקופת החיוב הנוכחית, בכפוף לחוק הגנת הצרכן כשהוא חל.</p>
      <h2>5. מכסות</h2>
      <p>לכל מסלול מכסה חודשית של תשובות AI, תמונות וסרטונים. כשהמכסה נגמרת, פניות של לקוחות לא הולכות לאיבוד: הן עוברות לטיפול העסק.</p>
      <h2>6. קניין רוחני</h2>
      <p>התוכן שהעסק מעלה, והתוכן שנוצר עבורו בשירות, שייכים לעסק. הפלטפורמה, הקוד והמותג שייכים ל-{OPERATOR.name}.</p>
      <h2>7. הגבלת אחריות</h2>
      <p>השירות ניתן כמות שהוא (AS IS). ככל שהחוק מתיר, אחריות {OPERATOR.name} מוגבלת לסכום ששולם בעבור השירות בשלושת החודשים שקדמו לאירוע.</p>
      <h2>8. דין וסמכות שיפוט</h2>
      <p>על תנאים אלה חל הדין הישראלי. סמכות השיפוט הבלעדית לבתי המשפט המוסמכים בתל אביב-יפו.</p>
      <h2>9. יצירת קשר</h2>
      <p>{contact}</p>
    </Page>
  );
}

export function PrivacyHe() {
  return (
    <Page title="מדיניות פרטיות">
      <p>מדיניות זו מסבירה איזה מידע {OPERATOR.name} אוסף ומעבד, למה, ומה הזכויות שלכם, בהתאם לחוק הגנת הפרטיות, התשמ"א-1981 ותקנותיו.</p>
      <h2>1. שני תפקידים</h2>
      <ul>
        <li><strong>לגבי בעלי העסקים והמשתמשים בחשבון</strong>, {OPERATOR.name} היא בעלת המאגר.</li>
        <li><strong>לגבי הלקוחות של העסק</strong> (מי שכותב בצ'אט, קובע תור או משאיר פרטים), העסק הוא בעל המאגר, ו-{OPERATOR.name} מעבדת את המידע עבורו ולפי הוראותיו.</li>
      </ul>
      <h2>2. איזה מידע</h2>
      <ul>
        <li>פרטי חשבון: שם, מייל, סיסמה מוצפנת, פרטי העסק.</li>
        <li>תוכן שהעסק מזין: פרופיל, מסמכים, תמונות, רשומות באפליקציות.</li>
        <li>שיחות, פניות ותורים של לקוחות העסק.</li>
        <li>נתוני שימוש טכניים: כתובת IP, סוג דפדפן, יומני שגיאות.</li>
      </ul>
      <h2>3. למה</h2>
      <p>כדי לספק את השירות: להפעיל את הסוכנים, לשמור נתונים, לגבות תשלום, לאבטח את המערכת ולשפר אותה. איננו מוכרים מידע אישי, ואיננו משתמשים בתוכן העסק כדי לאמן מודלים.</p>
      <h2>4. ספקי משנה</h2>
      <ul>
        <li>Anthropic (ארה"ב): עיבוד בינה מלאכותית של שיחות ותוכן.</li>
        <li>OpenAI (ארה"ב): יצירת תמונות. נשלח רק תיאור טקסט של התמונה, בלי פרטי לקוחות.</li>
        <li>Railway (אירופה): אחסון השרת והנתונים.</li>
        <li>לאחר חיבורם: Twilio (וואטסאפ), Resend (מייל) וחברת הסליקה.</li>
      </ul>
      <p>חלק מספקים אלה נמצאים מחוץ לישראל. העברת המידע נעשית בהתאם לתקנות הגנת הפרטיות (העברת מידע אל מאגרי מידע שמחוץ לגבולות המדינה).</p>
      <h2>5. אבטחה ושמירה</h2>
      <p>המידע נשמר בשרת מאובטח עם גיבוי יומי. סיסמאות נשמרות מוצפנות. נתוני עסק נשמרים כל עוד החשבון פעיל, ונמחקים לפי בקשה או תוך 90 יום מסגירת החשבון, אלא אם החוק מחייב אחרת.</p>
      <h2>6. הזכויות שלכם</h2>
      <p>לעיין במידע עליכם, לבקש לתקן או למחוק אותו, ולהתנגד לדיוור. לקוחות של עסק פונים קודם לעסק עצמו; נסייע לו לטפל בבקשה.</p>
      <h2>7. יצירת קשר</h2>
      <p>{contact}</p>
    </Page>
  );
}

export function AccessibilityHe() {
  return (
    <Page title="הצהרת נגישות">
      <p>{OPERATOR.name} רואה חשיבות בהנגשת השירות לאנשים עם מוגבלות, בהתאם לחוק שוויון זכויות לאנשים עם מוגבלות, התשנ"ח-1998, ולתקנות הנגישות לשירות (תקנה 35).</p>
      <h2>רמת הנגישות</h2>
      <p>האתר והמערכת מותאמים לתקן הישראלי ת"י 5568, ברמה AA של הנחיות WCAG 2.0. אנחנו פועלים להתאים אותם גם ל-WCAG 2.2.</p>
      <h2>מה הותאם</h2>
      <ul>
        <li>ניווט מלא במקלדת, ומיקוד נראה.</li>
        <li>מבנה כותרות וסימון שפה וכיוון (עברית, מימין לשמאל).</li>
        <li>ניגודיות צבעים לפי התקן (מסמך המותג מגדיר יחסי ניגודיות של 5.5:1 ומעלה לכפתורים).</li>
        <li>טקסט חלופי לתמונות, ותוויות לשדות בטפסים.</li>
        <li>כיבוי אנימציות למי שהגדיר "הפחתת תנועה" במכשיר.</li>
        <li>תמיכה בהגדלת טקסט עד 200% ובקוראי מסך נפוצים.</li>
      </ul>
      <h2>מגבלות ידועות</h2>
      <ul>
        <li>תמונות וסרטונים שהעסקים יוצרים בסטודיו התוכן לא כוללים תמיד תיאור טקסט מלא.</li>
        <li>תצוגת "המשרד החי" מתעדכנת בזמן אמת. אנחנו משפרים את ההכרזות לקוראי מסך.</li>
      </ul>
      <h2>רכז הנגישות</h2>
      <p>{OPERATOR.accessibilityContact || "שם ופרטי הקשר של רכז הנגישות יפורסמו כאן לפני ההשקה."}</p>
      <p>נתקלתם בבעיית נגישות? כתבו לנו ({contact}) ונטפל בה תוך 14 יום.</p>
    </Page>
  );
}
