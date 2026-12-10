# חיבורים לסוף השבוע: דומיינים, מייל ו-WhatsApp

המדריך עובר על חיבור הדומיינים, המייל (Resend) וה-WhatsApp (Twilio) לשני האתרים.

| | ישראל | איטליה |
|---|---|---|
| פרויקט ב-Railway | `business-ai-il` | `aiuto-it` |
| שירות | `web` | `web` |
| דומיין | `beesness.ai` | `aigenti.it` |

לא מדביקים מפתחות בצ'אט, רק ב-Railway ← השירות `web` ← Variables. אחרי כל שינוי לוחצים Deploy.

## 1. דומיין (כ-10 דקות לכל אתר, ועד שעה להתעדכנות)

1. **Railway:** הפרויקט ← השירות `web` ← Settings ← Networking ← Custom Domain. מוסיפים את הדומיין (`beesness.ai`), ומוסיפים גם את `www.beesness.ai`.
2. Railway מציג רשומת DNS (CNAME, או ALIAS לדומיין הראשי). מעתיקים אותה לרשם הדומיין, למשל Cloudflare, GoDaddy או Namecheap.
3. **משתנה:** ב-Variables מעדכנים את `PUBLIC_URL` ל-`https://beesness.ai`, בלי לוכסן בסוף. הכתובת הזו נכנסת לקישורים במיילים, לצ'אט שמוטמע באתרים של עסקים, ולכתובות ה-Webhook.
4. **בדיקה:** פותחים את `https://beesness.ai/api/healthz` ואמורים לקבל `"ok":true`.

באיטליה עושים אותו דבר עם `aigenti.it`.

## 2. מייל: Resend (כ-15 דקות)

1. נרשמים ב-resend.com ← Domains ← Add Domain. כדאי להשתמש בתת-דומיין למשלוח, למשל `mail.beesness.ai`.
2. מוסיפים אצל רשם הדומיין את רשומות ה-DNS ש-Resend מציג: SPF, DKIM, ורצוי גם DMARC. מחכים ל-Verified.
3. API Keys ← Create, עם הרשאת Sending בלבד.
4. **ב-Railway, Variables:**
   - `RESEND_API_KEY`: המפתח.
   - `MAIL_FROM`: `BEESNESS.ai <hello@mail.beesness.ai>`
5. **בדיקה:** במסך הכניסה לוחצים "שכחתי סיסמה" ומוודאים שהמייל הגיע.

באיטליה: `MAIL_FROM` = `AIGENTI.it <ciao@mail.aigenti.it>`.

## 3. WhatsApp: Twilio (פתיחת החשבון כ-20 דקות, אישור מטא בין ימים לשבועות)

1. נרשמים ב-twilio.com ← Messaging ← WhatsApp senders.
2. **לבדיקה מיידית:** WhatsApp Sandbox, עם מספר משותף של Twilio.
3. **להפעלה אמיתית:** רושמים מספר עסקי. מטא מבקשת אימות עסק דרך Meta Business Manager, וזה לוקח בין כמה ימים לכמה שבועות. כדאי להתחיל מיד.
4. **ב-Railway, Variables:**
   - `TWILIO_ACCOUNT_SID`
   - `TWILIO_AUTH_TOKEN`
   - `TWILIO_WHATSAPP_FROM`: מספר השולח בפורמט בינלאומי, למשל `+972...`
5. **הודעות נכנסות:** ב-Twilio, בהגדרות המספר, תחת "When a message comes in", מגדירים:
   `https://beesness.ai/hooks/whatsapp/<הטוקן הציבורי של הסוכן>`
   את הטוקן אפשר לראות בעמוד הסוכן, בלשונית הערוצים.
6. **בדיקה:** שולחים הודעה למספר, ואמורה לחזור תשובה מהסוכן.

### 3ב. תבנית וואטסאפ להודעות יזומות (10 דקות, אישור של מטא בדרך כלל תוך שעות)

וואטסאפ מאפשר לכתוב בחופשיות רק בתוך 24 שעות מההודעה האחרונה של האדם. כדי לפנות אליו אחרי זה (תדריך בוקר, התראות, השאלות לדף העסק, תזכורות ללקוחות), צריך תבנית מאושרת. ההודעה עצמה נכנסת לתוך התבנית, כך שהאדם קורא אותה מיד. רק הודעה ארוכה במיוחד או תמונה ממתינות עד שהוא משיב.

1. ב-Twilio: Messaging ← Content Template Builder ← Create new.
2. Name: `business_message_he`, Language: Hebrew, Type: Text.
3. Body (ההודעה של העסק עצמה בתוך התבנית, כמו אצל מאיה, ולא "יש לך הודעה חדשה"):
   `מ{{1}} 💬` ← שורה ריקה ← `{{2}}` ← שורה ריקה ← `אפשר לענות כאן 🙂`
   דוגמאות: ל-{{1}} `סטודיו רון`, ל-{{2}} `היי דנה, תזכורת לתור שלך בסטודיו רון מחר בשעה 19:00 (אימון אישי). אם צריך לשנות, אפשר פשוט לענות להודעה הזו.`
4. Category: Utility ← שליחה לאישור. (רק הודעות שירות: תזכורות, אישורים, תשובות. פרסום יוצא בהודעות תפוצה, בתבנית שיווקית נפרדת.)
5. אחרי האישור: ב-Railway, `TWILIO_TEMPLATE_SID` = המזהה של התבנית (מתחיל ב-HX), ואז Deploy.
6. **התבנית של מאיה (לבעל העסק):** תבנית שנייה, `maya_message_he`, Hebrew, Text, Utility. Body:
   `מאיה כאן 🐝` ← שורה ריקה ← `{{1}}` ← שורה ריקה ← `אפשר לענות לי פה.`
   דוגמה ל-{{1}}: `בוקר טוב טל. אתמול נכנסו 3 פניות, שתיים כבר קבעו תור. היום יש 5 תורים, הראשון ב-9:30.`
   אחרי האישור: `TWILIO_OWNER_TEMPLATE_SID` ב-Railway. ההודעה של מאיה עצמה מגיעה בתוך התבנית.

## 3ג. פגישה עם מאיה: Tavus (כ-10 דקות)

תוסף הווידאו הוא פגישת וידאו של בעל העסק עם מאיה. היא נראית אותו דבר אצל כולם (הדמות שבחרנו), ומנהלת איתו פגישה קצרה: מה הלך טוב, מה מחכה לו ומה עושים השבוע. בסוף נשלח סיכום לוואטסאפ.

1. נרשמים ב-platform.tavus.io. לבדיקה מספיקה תוכנית Starter. כשיש לקוחות משלמים עוברים ל-Builder, שמאפשר 3 פגישות במקביל.
2. **API Keys** ← Create. ב-Railway מכניסים אותו כ-`TAVUS_API_KEY` (רק שם, לא בצ'אט).
3. הפנים של מאיה: ב-Tavus ← Faces בוחרים דמות (או יוצרים דמות משלנו), ואת המזהה שלה (מתחיל ב-r) מכניסים ב-`TAVUS_REPLICA_ID`.
4. הסכם עיבוד נתונים (DPA) חתום מול Tavus. Tavus כבר מופיעה במדיניות הפרטיות: היא מקבלת את הקול של בעל העסק, ואת המצלמה אם הוא משאיר אותה פתוחה, בזמן הפגישה. מה שנאמר נשמר אצלנו כטקסט, כמו כל שיחה עם הצוות. אנחנו לא מקליטים קול ולא וידאו.
5. **בדיקה:** בעסק עם התוסף נכנסים ל-/meeting, מתחילים פגישה ושואלים "מה קורה השבוע?". אחרי "לסיים פגישה" אמור להגיע סיכום לוואטסאפ.

## 3א. מענה טלפוני: Twilio Voice (כ-15 דקות, אחרי שלב 3)

1. ב-Twilio קונים מספר טלפון עם יכולת Voice. בישראל דרוש אישור רגולטורי (Regulatory Bundle: תעודת עוסק וכתובת), שמאושר תוך כמה ימים. באיטליה אותו דבר.
2. בהגדרות המספר, תחת "A call comes in", בוחרים Webhook (POST) לכתובת:
   `https://beesness.ai/hooks/voice/<הטוקן הציבורי של סוכן הקבלה>`
3. אין צורך במשתנים חדשים: אותם `TWILIO_ACCOUNT_SID` ו-`TWILIO_AUTH_TOKEN`. הקול הוא הקול של העסק (OpenAI, אותו מפתח), ואם הוא לא זמין, נכנס הקול המובנה של Twilio.
4. **העברה לבעל העסק:** כשהעוזרת מעבירה לאדם, השיחה מחויגת למספר שהוגדר ב"וואטסאפ עם הצוות" בהגדרות.
5. **בדיקה:** מתקשרים למספר, שואלים על מחיר ומבקשים לקבוע תור. אחר כך מבקשים "לדבר עם מישהו", והשיחה אמורה לעבור לטלפון שלכם.
6. עלות: כ-0.10 עד 0.20 דולר לדקה (Twilio, תמלול ו-AI), תלוי במדינה ובמודל.

## 4. התראה כשהאתר נופל (5 דקות)

אם השרת נופל, Railway כבר מפעיל אותו מחדש לבד. כדי לקבל גם התראה במייל, נרשמים בחינם ל-UptimeRobot ומוסיפים שני מוניטורים מסוג HTTP, כל 5 דקות:
- `https://beesness.ai/api/healthz`
- `https://aigenti.it/api/healthz`

## 4א. Google: יומן ו-Gmail (כ-20 דקות, פעם אחת לשני האתרים)

1. ב-console.cloud.google.com: פרויקט חדש → APIs & Services → להפעיל את Google Calendar API ואת Gmail API.
2. OAuth consent screen: סוג External, שם המוצר, לוגו, מייל תמיכה, וכתובות הדומיינים (beesness.ai, aigenti.it) תחת Authorized domains.
3. Credentials → Create OAuth client ID → Web application. תחת Authorized redirect URIs:
   - `https://beesness.ai/api/google/callback`
   - `https://aigenti.it/api/google/callback`
4. ב-Railway, בשני הפרויקטים: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, ו-`GOOGLE_TOKEN_KEY` (מחרוזת אקראית ארוכה, שונה בכל פרויקט; מצפינה את הטוקנים במסד).
5. בהגדרות של העסק יופיע הכרטיס "Google: יומן ו-Gmail".

חשוב לדעת: הרשאות היומן מאושרות אצל Google בבדיקה קצרה. הרשאות Gmail נחשבות "רגישות במיוחד": עד שהאפליקציה עוברת אימות של Google (כולל בדיקת אבטחה חיצונית, כמה שבועות), החיבור עובד רק ל-100 משתמשי בדיקה שתוסיף ידנית, ולמשתמשים יוצג מסך אזהרה. ההמלצה: להשיק עם היומן, ולהגיש את Gmail לאימות במקביל.

## 4ב. פייסבוק ואינסטגרם: פרסום ישר מהסטודיו (כ-30 דקות, ואישור של Meta בין ימים לשבועות)

1. ב-developers.facebook.com: **My Apps** ← **Create App** ← סוג **Business**. שם: BEESNESS.ai.
2. מוסיפים את המוצר **Facebook Login for Business**. תחת **Valid OAuth Redirect URIs** כותבים:
   `https://beesness.ai/api/meta/callback`
3. ב-**App settings → Basic**: Privacy Policy URL ‏`https://beesness.ai/legal/privacy`, ו-Terms ‏`https://beesness.ai/legal/terms`. שומרים.
4. ב-Railway (הפרויקט הישראלי): `META_APP_ID` ו-`META_APP_SECRET` (מ-App settings → Basic), ואז **Deploy**.
5. כל עוד האפליקציה במצב Development, רק מי שמוגדר בה כמנהל, מפתח או בודק יכול להתחבר. זה מספיק כדי לבדוק עם הדף שלך ועם הנסיינית: מוסיפים אותה ב-**App roles**.
6. כדי שכל עסק יוכל להתחבר: **App Review**, ומבקשים את ההרשאות `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish`, `business_management`. Meta מבקשים אימות עסק (מסמכי החברה) וסרטון קצר שמראה איך משתמשים בהן. אני אכין את הטקסטים ואת התסריט לסרטון.
7. בצד העסק: צריך דף פייסבוק עסקי, וחשבון אינסטגרם **עסקי או יוצר** שמקושר לדף (באפליקציית אינסטגרם: הגדרות ← סוג חשבון).

## 4ג. פרופיל העסק בגוגל: פוסטים וביקורות (כ-10 דקות, ואישור של גוגל בין ימים לשבועות)

1. ב-Google Cloud, באותו פרויקט: מפעילים את ה-APIs: **My Business Account Management API**, ‏**My Business Business Information API**, ו-**Google My Business API**.
2. גוגל נותנים גישה ל-APIs האלה רק אחרי בקשה: ממלאים את הטופס "Business Profile APIs access request" (מופיע בתיעוד של Business Profile APIs), עם מספר הפרויקט ושם החברה.
3. בעמוד ה-OAuth (Data Access) מוסיפים את ההרשאה `https://www.googleapis.com/auth/business.manage`.
4. אחרי האישור: בהגדרות העסק, בכרטיס Google, מסמנים "גם פרופיל העסק בגוגל" ומתחברים מחדש. בעמוד "פרסום ברשתות" בוחרים את פרופיל העסק, ומשם רואים ביקורות ומפרסמים.

## 5. סליקה (אחרי שתבחר חברה)

- **ישראל:** Cardcom או Grow. החיבור ייבנה אחרי פתיחת חשבון: צריך מסוף ומפתחות בדיקה.
- **איטליה:** Stripe כבר בנוי. ממלאים את המשתנים הבאים, ומוסיפים Webhook לכתובת `https://aigenti.it/hooks/stripe`:
  - `STRIPE_SECRET_KEY`
  - `STRIPE_WEBHOOK_SECRET`
  - `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_BUSINESS`
