# מחר: אישורים של Google ושל Meta, דף אחד מסודר

עובדים לפי הסדר, צעד אחד בכל פעם. אחרי כל צעד כותבים לי "בוצע".

הקובץ הזה לא כולל ולא יכלול סיסמאות, מפתחות או מסמכי זיהוי. מסמכי העסק עוברים רק במערכות של Google ושל Meta.

---

## חלק א': מה שלוקח הכי הרבה זמן אצלם, ולכן מתחילים בו (כ-20 דקות)

### 1. Meta: אימות עסק (Business Verification)
1. נכנסים ל-**business.facebook.com**.
   - אם אין תיק עסקי (Business portfolio), יוצרים אחד בשם החברה.
2. **Settings** ← **Security Center** ← **Start verification**.
3. ממלאים פרטי עסק: שם החברה כפי שרשום, כתובת, טלפון ואתר `https://beesness.ai`.
4. מעלים מסמך שמראה את שם החברה ומספר ח.פ. (תעודת התאגדות, או אישור עוסק).
5. אימות הטלפון או המייל של העסק, לפי מה ש-Meta מבקשת.

### 2. Google: הוכחת בעלות על הדומיינים (Search Console)
1. נכנסים ל-**search.google.com/search-console** ← **Add property** ← **Domain** ← `beesness.ai`.
2. Google נותנת רשומת TXT. מוסיפים אותה אצל רשם הדומיין ← **Verify**.
3. עושים אותו דבר עבור `aigenti.it`.

---

## חלק ב': Meta, יצירת האפליקציה (כ-20 דקות)

1. נכנסים ל-**developers.facebook.com** ← **My Apps** ← **Create App**.
   - Use case: **Other**. Type: **Business**. Name: `BEESNESS`.
   - מחברים לתיק העסקי מצעד 1.
2. **Add product** ← **Facebook Login for Business** ← **Settings**. תחת **Valid OAuth Redirect URIs**:
   ```
   https://beesness.ai/api/meta/callback
   https://www.beesness.ai/api/meta/callback
   https://aigenti.it/api/meta/callback
   https://www.aigenti.it/api/meta/callback
   ```
3. **App settings** ← **Basic**:
   - Privacy Policy: `https://beesness.ai/legal/privacy`
   - Terms: `https://beesness.ai/legal/terms`
   - User data deletion: אותה כתובת של מדיניות הפרטיות.
   - אייקון: 1024×1024.
   - Category: Business.
4. מעתיקים את **App ID** ואת **App Secret** ל-Railway, **בשני הפרויקטים**: `META_APP_ID`, `META_APP_SECRET` ← **Deploy**.
5. **בדיקה:** ב-beesness.ai ← "פרסום ברשתות" ← מתחברים עם הדף שלך ← מפרסמים פוסט אחד לבדיקה.

---

## חלק ג': ההקלטות, ישיבה אחת לשתי החברות (כ-30 דקות)

מקליטים את המסך עם הקלטת המסך של Windows: מקש **Win+Alt+R** מתחיל ועוצר. אין צורך לדבר. מעלים ל-YouTube כ-**Unlisted** (לא רשום).

**סרטון 1: Google, יומן ו-Gmail (2–3 דקות)**
1. כניסה ל-beesness.ai ← **הגדרות** ← כרטיס Google ← לסמן "גם Gmail" ← **התחבר**.
2. במסך של Google רואים את השם BEESNESS.ai ואת ההרשאות ← מאשרים.
3. חוזרים לאתר, וכתוב "מחובר".
4. בצ'אט כותבים כלקוח: "אפשר תור למחר בעשר?". העוזר קובע תור.
5. פותחים את Google Calendar ומראים שהתור נוצר.
6. בצ'אט של הצוות כותבים: "מה המיילים האחרונים שלי? תכין טיוטת תשובה לאחרון". הצוות מסכם ומכין טיוטה.
7. פותחים את Gmail ← **טיוטות**. הטיוטה שם, ולא נשלחה.
8. **הגדרות** ← **ניתוק**.

**סרטון 2: Meta (2–3 דקות)**
1. כניסה ל-beesness.ai ← "פרסום ברשתות" ← **חיבור לפייסבוק ואינסטגרם**.
2. במסך של פייסבוק: בוחרים את הדף ואת חשבון האינסטגרם ← מאשרים.
3. בסטודיו בוחרים תמונה ← כותבים כיתוב ← **פרסם** לפייסבוק ולאינסטגרם.
4. פותחים את הדף בפייסבוק ואת האינסטגרם, ומראים שהפוסט עלה.
5. מתזמנים פוסט נוסף לעוד שעה, ומראים אותו ברשימה כ"מתוזמן".
6. **ניתוק**.

---

## חלק ד': הגשה (כ-20 דקות)

### Google: ב-Google Auth Platform ← Verification Center ← Submit
בכל אחד מהפרויקטים (BEESNESS ו-AIGENTI). את ההסבר מדביקים באנגלית:

> **What the app does:** BEESNESS.ai (AIGENTI.it in Italy) gives small businesses an AI front desk and back office. Customers write over WhatsApp, phone or the website chat; the assistant answers, books appointments and keeps the owner informed.
>
> **calendar.freebusy:** read busy/free times only, so the assistant never offers a slot that is already taken. Event contents are never read.
> **calendar.events:** create, update or cancel only the appointments the assistant itself booked.
> **gmail.readonly:** at the owner's request, the team summarizes recent e-mails and finds a customer's message, so the owner sees what is waiting for an answer.
> **gmail.compose:** the team prepares a reply as a draft in the owner's Drafts folder. It never sends: the owner reviews and sends it.
>
> The owner connects Google explicitly in Settings and can disconnect at any time. Tokens are encrypted at rest. E-mail content is used only to answer the owner's request, and is never sold, shared, used for advertising or used to train AI models. We comply with the Google API Services User Data Policy, including the Limited Use requirements.

את Gmail Google תשלח לבדיקת CASA. נטפל בה עם מעבדה מוסמכת.

### Meta: App Review ← Permissions and features
מבקשים את ההרשאות, ובכל אחת מדביקים את ההסבר ואת הקישור לסרטון 2:

> **pages_show_list:** after the owner logs in, we list the Facebook Pages they manage so they can choose their business page.
> **pages_read_engagement:** we read basic details of the chosen Page (name, linked Instagram account) to show the connection and confirm that posts were published.
> **pages_manage_posts:** the owner (or their assistant, with the owner's approval) publishes and schedules posts to their own Page from our content studio.
> **instagram_basic:** we read the Instagram professional account linked to the Page (username, id), to show the connection and publish to it.
> **instagram_content_publish:** the owner publishes and schedules photos and short videos to their own Instagram professional account from our content studio.
> **business_management:** needed to list Pages and Instagram accounts that the owner manages through Meta Business Suite (business portfolios), not only through a personal profile.
>
> We only act on the Page and account the owner chose, only to publish content the owner approved. Tokens are encrypted at rest, and the owner can disconnect at any time.

---

## חלק ה': השם של מספר הוואטסאפ (5 דקות, ואז מחכים ל-Meta)

היום כתוב בראש השיחה "Noa · BEESNESS", אבל כל הצוות מדבר מהמספר הזה, ומאיה היא שמקבלת את פני הלקוח. לכן השם צריך להיות **BEESNESS** בלבד.

1. נכנסים ל-**console.twilio.com** ← Messaging ← Senders ← **WhatsApp senders** ← לוחצים על המספר.
2. ליד **Display name** לוחצים **Edit** וכותבים `BEESNESS`.
3. שומרים. Meta בודקת את השם, בדרך כלל תוך 1–3 ימים, ובינתיים נשאר השם הישן.
4. באותו מסך אפשר לעדכן גם את התיאור (About). אם רוצים, מדביקים:
   > BEESNESS נותנת לעסקים קטנים צוות AI שעובד בשבילם 24/7.

## אחרי ההגשה
- Google: בדרך כלל כמה ימי עבודה עד כמה שבועות. Gmail לוקח יותר זמן, כי הוא דורש CASA.
- Meta: בדרך כלל כמה ימים עד שבועיים. אם הם דוחים, הם כותבים למה, ואנחנו מתקנים ומגישים שוב.
- כשמגיע אישור, כותבים לי. אני מסיר את מסך האזהרה, מעביר את Meta ל-Live, ומדליק את התכונות לכל העסקים.
