# חיבורים לאתר האיטלקי (AIGENTI.it): דומיין, מייל, WhatsApp, טלפון ו-Google

זו הגרסה האיטלקית של `launch-connect-he.md`, אותם שלבים לאתר `aigenti.it` בלבד, עם מה שונה באיטליה.

| | |
|---|---|
| פרויקט ב-Railway | `aiuto-it` (אזור EU, europe-west4; השם הפנימי נשאר מהמותג הקודם) |
| שירות | `web` |
| דומיין | `aigenti.it` |

מפתחות לא מדביקים בצ'אט, רק ב-Railway ← השירות `web` ← Variables. אחרי כל שינוי לוחצים Deploy.

## 0. לפני שקונים את הדומיין: מי רשאי לרשום ‎.it

- רשם הדומיינים האיטלקי (Registro.it) מאשר ‎.it רק לאדם או לחברה עם אזרחות, מגורים או מושב עסקי במדינות האזור הכלכלי האירופי (EEA). מאושרים גם שוויץ, ותיקן וסן מרינו. לגבי בריטניה המקורות סותרים.
- **הוחלט: רושמים על שם בעל העסק, שיש לו אזרחות רומנית (רומניה חברה באיחוד האירופי).** ברישום ממלאים מדינת אזרחות: רומניה, ומספר דרכון או תעודה מזהה רומנית במקום קוד פיסקלי איטלקי. השם והכתובת חייבים להיות נכונים. אם תיפתח בהמשך חברה אירופית, אפשר להעביר אליה את הדומיין בהליך "שינוי בעלים" (cambio registrante).
- האזרחות פותרת רק את הדומיין. מספר טלפון איטלקי ב-Twilio (סעיף 3א) עדיין צריך כתובת באיטליה. הסליקה והחשבוניות (סעיף 5) תלויות במקום שבו העסק רשום, ולא באזרחות.
- לידיעה, מי שגר בישראל ואין לו אזרחות אירופית לא יכול לרשום על שמו. במקרה כזה יש שלוש דרכים:
  1. לרשום על שם אזרח אירופי, למשל דרכון אירופי, אם יש לך.
  2. לרשום על שם חברה אירופית או איטלקית, אם תיפתח.
  3. להשתמש בשירות "נאמן" (trustee) של הרשם, למשל GoDaddy. הנאמן רשום כבעלים, ולכן ההחזקה בדומיין פחות בטוחה. לבדוק עם עורך הדין.
- **הדומיין:** aiuto.it לא היה פנוי, ולכן המותג שונה ל-AIGENTI.it. הזמנת `aigenti.it` נמצאת בטיפול אצל Register.Domains, על שם בעל העסק כאדם פרטי עם אזרחות רומנית.
- הפרטים של בעל הדומיין חייבים להיות מלאים ונכונים (דרישת NIS2): קוד פיסקלי או מספר מע"מ. אם הפרטים לא מלאים, הרשם מסמן את הדומיין.

## 1. דומיין (כ-10 דקות, ועד שעה להתעדכנות)

1. **Railway:** `aiuto-it` ← `web` ← Settings ← Networking ← Custom Domain. מוסיפים את `aigenti.it` ואת `www.aigenti.it`.
2. מעתיקים לרשם הדומיין את רשומות ה-DNS ש-Railway מציג (CNAME, או ALIAS לדומיין הראשי).
3. ב-Variables מעדכנים את `PUBLIC_URL` ל-`https://www.aigenti.it`, בלי לוכסן בסוף.
   - **בוצע ב-9.12.2026.** הכתובת הראשית היא `www.aigenti.it`. ה-DNS מנוהל ב-Cloudflare (nameservers vida/clyde.ns.cloudflare.com), כי אצל Register.Domains אי אפשר לשים CNAME על הכתובת בלי www. כל ארבע הרשומות הן DNS only (ענן אפור), אחרת Railway לא מוציא תעודה.
4. **בדיקה:**
   - `https://www.aigenti.it/api/healthz` מחזיר `"ok":true`.
   - הדף נפתח באיטלקית, בלי בורר שפה, והכותרת היא AIGENTI.it.

## 2. מייל: Resend (כ-15 דקות)

1. ב-resend.com ← Domains ← Add Domain, מוסיפים את `mail.aigenti.it`. כדאי לבחור אזור אירופי (EU region), אם Resend מציע.
2. אצל רשם הדומיין מוסיפים את רשומות SPF ו-DKIM ש-Resend מציג, ורצוי גם DMARC. מחכים ל-Verified.
3. API Keys ← Create, עם הרשאת Sending בלבד.
4. ב-Variables:
   - `RESEND_API_KEY`
   - `MAIL_FROM` = `AIGENTI.it <ciao@mail.aigenti.it>`
5. **בדיקה:** "Password dimenticata?" במסך הכניסה, ולוודא שהמייל הגיע באיטלקית.

## 3. WhatsApp: Twilio

1. ב-twilio.com ← Messaging ← WhatsApp senders.
   - לבדיקה: Sandbox.
   - להפעלה אמיתית: מספר עסקי, ואימות עסק ב-Meta Business Manager (ימים עד שבועות).
2. ב-Variables:
   - `TWILIO_ACCOUNT_SID`
   - `TWILIO_AUTH_TOKEN`: חובה. בלעדיו השרת דוחה כל הודעה שמגיעה מ-WhatsApp ומהטלפון, כי הוא לא יכול לוודא שהיא באמת מ-Twilio.
   - `TWILIO_WHATSAPP_FROM`: מספר בפורמט `+39...`, או המספר שאושר.
3. בהגדרות המספר, תחת "When a message comes in": `https://www.aigenti.it/hooks/whatsapp/<הטוקן הציבורי של הסוכן>`.
4. **תבניות להודעות מחוץ ל-24 השעות:** WhatsApp מרשה לשלוח טקסט חופשי רק עד 24 שעות מההודעה האחרונה של האדם. אחרי זה אפשר לשלוח רק תבנית מאושרת. ההודעה של העסק עצמה נכנסת לתוך התבנית, כך שהאדם קורא אותה מיד ולא "יש לך הודעה חדשה". רק הודעה ארוכה במיוחד (מעל כ-900 תווים) או תמונה ממתינות עד שהוא משיב. אותו מבנה כמו בישראל (`launch-connect-he.md`, שלב 3ב).
   - **תבנית ללקוחות:** ב-Twilio ← Messaging ← Content Template Builder ← Create new. Name: `business_message_it`, Language: Italian, Type: Text, Category: **Utility**. Body:
     `Da {{1}} 💬` ← שורה ריקה ← `{{2}}` ← שורה ריקה ← `Puoi rispondere qui 🙂`
     דוגמאות: ל-{{1}} `Palestra Sole`, ל-{{2}} `Ciao Giulia, ti ricordiamo la lezione di prova di domani alle 19:00. Se devi spostarla, rispondi pure a questo messaggio.`
     אחרי האישור: `TWILIO_TEMPLATE_SID` ב-Railway (מתחיל ב-HX).
   - **תבנית לבעל העסק** (Chiara, המנהלת של הצוות: תדריך בוקר, התראות): `owner_message_it`, Italian, Text, Utility. Body:
     `Chiara di AIGENTI.it 🙂` ← שורה ריקה ← `{{1}}` ← שורה ריקה ← `Puoi rispondermi qui.`
     דוגמה ל-{{1}}: `Buongiorno Roberta. Ieri sono arrivate 3 richieste, due hanno già prenotato. Oggi hai 5 appuntamenti, il primo alle 9:30.`
     אחרי האישור: `TWILIO_OWNER_TEMPLATE_SID` ב-Railway.
   - רק הודעות שירות (תזכורות, אישורים, תשובות). פרסום יוצא בהודעות תפוצה, בתבנית שיווקית נפרדת שבעל העסק מאשר.
   - בלי התבניות, הודעות מחוץ לחלון לא יגיעו.
5. **בדיקה:** שולחים הודעה באיטלקית, ומקבלים תשובה באיטלקית. כששולחים הודעה קולית, חוזרות תשובה כתובה וגם הודעה קולית.

## 3א. מענה טלפוני: Twilio Voice

1. **מספר ‎+39 אחד, בחשבון ה-Twilio של החברה (הוחלט):** אותו מספר משמש גם ל-WhatsApp של Chiara (שלב 3) וגם למענה הטלפוני. אין סים ואין טלפון: המספר יושב בחשבון שלנו ומחויב בכרטיס שלנו. Twilio דורשת אישור רגולטורי (Regulatory Bundle), ואת הכתובת האיטלקית נותנים השותפים באיטליה.
   - **מה מבקשים מהשותפים:**
     - כתובת אמיתית באיטליה (המשרד שלהם), שמקבלת דואר בשם העסק, ואישור בכתב שלהם לרשום אותה.
     - מסמך שמאמת את הכתובת: חשבון חשמל, מים או טלפון מהחודשים האחרונים, או תמצית רישום חברה (visura camerale).
     - אם Twilio מבקשת אדם: תעודה מזהה ו-codice fiscale של השותף (Giovanni).
   - **הצעדים ב-Twilio:** Phone Numbers ← Regulatory Compliance ← Bundles ← Create. מדינה: Italy. סוג מספר: Local, לפי העיר של הכתובת, כי למספר מקומי צריך כתובת באותו אזור חיוג. אם Twilio מציעה Mobile, עדיף: מספר נייד מתאים יותר ל-WhatsApp. רשימת המסמכים המדויקת מופיעה בטופס עצמו.
   - **על שם מי:** קודם מנסים על שם החברה (I.T. PRACTICE LTD.) עם הכתובת של השותפים. אם Twilio דורשת רישום חברה איטלקי, רושמים את Giovanni כאדם (End-User: Individual). אז המספר רשום על שמו, אבל עדיין יושב בחשבון שלנו ומחויב בכרטיס שלנו.
   - **פרטיות:** את הפרטים של Giovanni מזינים **ישירות בטופס של Twilio**. לא בצ'אט, לא בקוד ולא בגיט.
   - האישור לוקח בדרך כלל כמה ימי עבודה. אחרי האישור קונים את המספר, ושמים אותו ב-`TWILIO_WHATSAPP_FROM` (שלב 3) וב-webhook של השיחות (הסעיף הבא).
2. תחת "A call comes in", בוחרים Webhook (POST) לכתובת `https://www.aigenti.it/hooks/voice/<הטוקן הציבורי של סוכן הקבלה>`.
3. הקול של איטליה: Rossana מהספרייה של ElevenLabs ("Warm Italian Conversational"), במודל eleven_v3, עם יותר חיות. כבר מוגדר ב-Railway:
   - `VOICE_ENGINE=elevenlabs`
   - `ELEVENLABS_VOICE_ID=MuTiG4dbrEGYEy3XP4iP`
   - `ELEVENLABS_STABILITY=0.3`
   - `ELEVENLABS_SPEED=1.1`
   - `ELEVENLABS_TAG=[cheerful]`
   - `ELEVENLABS_API_KEY`
   - בישראל: ElevenLabs עם הקול Dalit. ההבדל בין המדינות הוא רק במשתנים, לא בקוד.
   - ElevenLabs מקבל רק את הטקסט ואת השפה. הנחיית הסגנון (`ACCENT.it`) משמשת רק את המנועים של OpenAI, שנשארים כגיבוי.
   - ElevenLabs כבר מופיע כספק בעמוד הפרטיות. ה-DPA שלהם (elevenlabs.io/dpa) חל אוטומטית כחלק מתנאי השימוש, ואין טופס לחתימה. מה שצריך: שהחשבון ב-ElevenLabs יהיה על שם החברה (I.T. PRACTICE LTD.), ולשמור PDF של ה-DPA בתיק. חתימה נגדית אפשר לבקש רק ישירות מ-ElevenLabs.
   - ההעברה לבעל העסק מחייגת למספר שהוגדר ב-"WhatsApp con il team".
   - המענה הטלפוני פעיל רק במסלולים שכוללים WhatsApp.
4. **לפני שמפעילים:** עוברים על הצ'קליסט המשפטי ב-`italy-market.md`, סעיף 3b:
   - הודעה בתחילת השיחה שמדובר ב-AI.
   - בלי הקלטת אודיו.
   - שיחות נכנסות בלבד.
   - 112 למקרי חירום.
5. **בדיקה:** מתקשרים, שואלים על מחיר ושעות, קובעים תור, ואז מבקשים "parlare con una persona".

## 3א-2. Camilla מתקשרת בשם בעל העסק (תוסף)

- ב-Railway ‏(aiuto-it): `ERRAND_FROM` = אותו מספר ‎+39 משלב 3א. כך הצד השני רואה מספר איטלקי.
- רשות: `ERRAND_VOICE_ID`, אם רוצים ל-Camilla קול אחר מזה של המענה הטלפוני. בוחרים אותו בהאזנה, מתוך 2–3 קולות.
- חלופה: `ERRAND_BUY_LINE=on` יחד עם `TWILIO_BUNDLE_SID` (מזהה האישור הרגולטורי האיטלקי, מתחיל ב-BU). במצב הזה המערכת קונה מספר בעצמה. לא צריך את זה אם משתמשים במספר משלב 3א.
- **שעות שיחה:** בימי חול 9–20, בלי 13:00–15:00. לא בראשון ולא בחגים.
- **בדיקה:** מבקשים מ-Chiara בוואטסאפ "chiama X e chiedi il prezzo di un taglio", לטלפון שלנו. מוודאים שבפתיחה נאמר שזו בינה מלאכותית ושהשיחה מתומללת. באמצע השיחה מגיעה שאלה בוואטסאפ, ובסוף מגיע סיכום.

## 3ב. פגישת וידאו עם Chiara: Tavus (כ-10 דקות)

התוספת "Riunione video con Chiara" היא פגישת וידאו קצרה של בעל העסק עם המנהלת של הצוות. היא כבר בנויה, ונשאר רק לחבר אותה.
1. ב-tavus.io יוצרים מפתח API. ב-Railway, בפרויקט `aiuto-it`: `TAVUS_API_KEY`.
2. `TAVUS_REPLICA_ID`: דמות **של אישה** מהדמויות המוכנות של Tavus. זו הדמות הקבועה של Chiara לכל העסקים באיטליה, ואין בחירת דמות. השפה (איטלקית) נקבעת לבד לפי השוק.
3. **פרטיות:** Tavus (ארה"ב) מקבל בזמן הפגישה את הקול של בעל העסק, ואת המצלמה אם הוא משאיר אותה פתוחה. השיחה נשמרת כתמלול, והווידאו לא נשמר. זה כבר כתוב ב-/privacy-policy. לפני ההשקה צריך לחתום על ה-DPA של Tavus.
4. **בדיקה:** נכנסים לחשבון עם התוספת, פותחים את עמוד הפגישה ומדברים באיטלקית. בסוף מגיע סיכום בוואטסאפ.

## 4. התראה כשהאתר נופל

ב-UptimeRobot מוסיפים מוניטור HTTP כל 5 דקות לכתובת `https://www.aigenti.it/api/healthz`.

## 4א. Google: יומן ו-Gmail

פרויקט ה-Google Cloud ומזהה ה-OAuth משותפים לשני האתרים. ההגדרה המלאה נמצאת ב-`launch-connect-he.md`, סעיף 4א. לאתר האיטלקי:

1. ב-OAuth consent screen, תחת Authorized domains: `aigenti.it`.
2. תחת Authorized redirect URIs מוסיפים שתי כתובות:
   - `https://www.aigenti.it/api/google/callback`, לחיבור יומן ו-Gmail.
   - `https://www.aigenti.it/api/auth/google/callback`, לכפתור "Continua con Google" בכניסה ובהרשמה.
   - עד שהדומיין מחובר, מוסיפים את אותן שתי כתובות גם עם כתובת ה-Railway.
   - הכניסה עם Google מבקשת רק שם, מייל וזהות (openid email profile), ולכן לא צריך אימות מיוחד של Google. הכפתור מופיע רק כש-`GOOGLE_CLIENT_ID` ו-`GOOGLE_CLIENT_SECRET` מוגדרים.
   - **בדיקה:** ב-`/register` לוחצים "Continua con Google". נוצר עסק בשם "L'attività di …" עם תקופת הניסיון, והמשתמש מגיע לעמוד העסק.
3. ב-Railway, בפרויקט `aiuto-it`:
   - `GOOGLE_CLIENT_ID` ו-`GOOGLE_CLIENT_SECRET`, אותם ערכים כמו בישראל.
   - `GOOGLE_TOKEN_KEY`: מחרוזת אקראית ארוכה, **שונה** מזו של ישראל.
4. מסך ההסכמה של Google מוצג למשתמשים בשפת הדפדפן שלהם. את שם המוצר ואת קישור מדיניות הפרטיות מגדירים פעם אחת. לאיטליה כדאי לקשר ל-`https://www.aigenti.it/privacy-policy`.
5. Gmail:
   - כמו בישראל, להשיק קודם עם היומן, ולהגיש את Gmail לאימות של Google במקביל.
   - לפני שמפעילים, להוסיף את Google כספק (sub-processor) בעמוד הפרטיות. זה רלוונטי רק אם בעל העסק מחבר את החשבון שלו.

## 5. סליקה: Stripe (כבר בנוי)

1. חשבון Stripe על שם הישות שמוכרת באיטליה, עם מע"מ איטלקי (IVA) של 22% על המחירים.
2. ב-Variables:
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET`
   - `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_BUSINESS`
3. מגדירים Webhook לכתובת `https://www.aigenti.it/hooks/stripe`.
4. חשבוניות לעסקים באיטליה עוברות דרך מערכת החשבוניות האלקטרוניות SdI (Sistema di Interscambio). לבדוק עם רואה חשבון איטלקי אם Stripe Invoicing מספיק, או שצריך ספק חשבוניות אלקטרוניות.
