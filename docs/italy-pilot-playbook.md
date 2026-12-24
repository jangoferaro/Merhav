# פלייבוק פיילוט: B&B בטוסקנה ב-30 דקות (AIGENTI.it)

עודכן: 6 בדצמבר 2026. למי שמצרף מבנה לפיילוט: איש מכירות או הצלחת לקוח, בשיחת וידאו עם הבעלים.
החלקים שאומרים לבעלים כתובים באיטלקית. פונים ב-"tu", אלא אם הבעלים פונה ב-"Lei".

**המטרה:** תוך 30 דקות מהשיחה יש למבנה:
- טופס בקשת הזמנה באוויר;
- צ'אט באתר שעונה מתוך המידע שלו;
- תזכורות לפני הגעה ובקשות ביקורת שמחכות לאישור;
- נקודת פתיחה מדודה, כדי שאחרי 60 יום נוכל להראות כמה עמלה נחסכה.

**כללי ברזל לאורך כל הפיילוט:**
- **לא שולחים הודעה אמיתית לאורח בלי שהבעלים אישר אותה.** כל הודעה יוצאת מחכה ב"Posta in uscita".
- לא מבטיחים תוצאה במספרים. מראים את המדידה.
- בקשות ביקורת: לכל האורחים, בלי תמריץ, ובתוך 30 יום מהעזיבה (חוק 34/2026). התבנית כבר בנויה כך, ולא משנים את זה לבקשת הבעלים.
- **WhatsApp, מה אפשר ומה עוד לא:**
  - שליחה ישירה מהמערכת דורשת חשבון Twilio ומספר שולח מאושר. בפיילוט זה מספר אחד של AIGENTI.it לכל המבנים.
  - הודעה חופשית נשלחת רק בתוך 24 שעות מההודעה האחרונה של האורח. תזכורת לפני הגעה ובקשת ביקורת יוצאות בדרך כלל מחוץ לחלון הזה, ולכן צריכות תבנית ש-Meta אישרה. עד שיהיו כאלה **לא מבטיחים תזכורות אוטומטיות בוואטסאפ**: הן נשלחות במייל, או שהבעלים פותחים את ההודעה המוכנה ב-"Apri in WhatsApp" ושולחים מהטלפון שלהם.
  - בפיילוט מחברים WhatsApp רק אם הבעלים רוצים, אחרי שבוע עם האתר והטופס.

---

## לפני השיחה (10 דקות הכנה)

- [ ] למצוא את המבנה ב-Booking.com, ב-Google Maps וב-Airbnb ולרשום:
  - מספר הביקורות והדירוג בכל פלטפורמה;
  - כמה ביקורות נוספו ב-3 החודשים האחרונים;
  - מה המחיר הממוצע ללילה.
- [ ] לבדוק אם יש אתר ועל מה הוא בנוי (WordPress, Wix, Squarespace, או "אין אתר"). אם אין אתר, המבנה מקבל בחינם דף עסק (`/p/<slug>`) שנבנה מהפרופיל: תיאור, מחירים, שעות, צ'אט ושאלות נפוצות. אפשר לחבר אליו בהמשך דומיין משלו (למשל bbilglicine.it) דרך רשומת CNAME.
- [ ] לבדוק אם יש בכרטיס Google כפתור "Prenota" או "Sito web", ולאן הוא מוביל.
- [ ] להכין את רשימת השאלות של שלב 3 (למטה).

## השיחה: 30 דקות

### 0–5 דק': פתיחה ונקודת פתיחה

> "Ciao [nome]! In mezz'ora mettiamo online il modulo di richiesta e l'assistente per il tuo sito. Prima ti faccio cinque domande veloci, così tra due mesi vediamo insieme cosa è cambiato."

לרשום בגיליון נקודת הפתיחה (ראו למטה):
1. "Quante prenotazioni al mese, più o meno, e quante arrivano dirette (telefono, email, WhatsApp, sito)?"
2. "Che commissione paghi a Booking/Airbnb? E il valore medio di una prenotazione?"
3. "Quanto tempo ci metti di solito a rispondere a una richiesta? E di notte?"
4. "Quanti no-show hai avuto negli ultimi tre mesi?"
5. "Chiedi le recensioni agli ospiti? Come?"

### 5–10 דק': חשבון ותבנית

- הבעלים נרשמים ב-aigenti.it/register עם השם של המבנה. ההרשמה בלי כרטיס אשראי, ונותנת 30 יום ניסיון עם המגבלות של Pro. **מבנה פיילוט מקבל 60 יום:** מנהל הפלטפורמה נכנס ל-Admin, ובשורה של המבנה לוחץ בעמודה "Prova fino al" על "Imposta" ומזין 60.
- במסך הראשי: "Inizia da un modello", ואז **B&B e affittacamere** או **Agriturismo**, ואז "Usa questo modello".
- מתקבלים: אפליקציית "Prenotazioni e ospiti", שלושה סוכנים (Concierge, Prenotazioni, Recensioni), 8 מסמכים לדוגמה, ו-3 משימות אוטומטיות **מושהות**.

### 10–20 דק': למלא את הפרטים

פותחים את "Profilo attività". בחלק "Dettagli ancora mancanti" ממלאים כל שדה בסוגריים מרובעים פעם אחת, ולוחצים "Sostituisci ovunque". הערך מתעדכן בכל המסמכים ובכל הסוכנים. הבעלים עונים, ואנחנו מקלידים. אחר כך ממלאים בפרופיל גם את השעות, אמצעי התשלום, הטון ("Caldo e cordiale" או "Raffinato", ואם הבעלים מעדיפים "dare del Lei") ומתי להעביר שיחה לבעלים.

| שדה בתבנית | השאלה לבעלים |
|---|---|
| [nome struttura], [indirizzo], [località] | "Come si chiama esattamente la struttura e qual è l'indirizzo?" |
| [numero] camere, [descrivi ogni camera] | "Quante camere hai? Per ognuna: letti, bagno, vista, aria condizionata?" |
| [orario check-in], [orario check-out] | "Da che ora a che ora fai il check-in? E il check-out entro che ora? Come funziona se arrivano tardi?" |
| [prezzi] | "Che prezzi indicativi posso dire agli ospiti? Bassa e alta stagione." (מדגישים: האסיסטנט אומר "a partire da", והאישור תמיד מהבעלים) |
| [caparra], [IBAN o link di pagamento] | "Chiedi una caparra? Quanto, e come la pagano?" |
| [condizioni di cancellazione] | "Fino a quando si può cancellare gratis?" |
| [tassa di soggiorno] | "Quanto è la tassa di soggiorno del tuo Comune, e chi è esente?" |
| [parcheggio] e come arrivare | "Dove parcheggiano? C'è ZTL? Dalla stazione come arrivano?" |
| [tempo di risposta] | "In quanto tempo riesci di solito a confermare una richiesta?" |
| [link recensioni Google] | פותחים יחד את Google Business Profile, ואז "Chiedi recensioni", ומעתיקים את הקישור |
| Consigli sulla zona | "Tre ristoranti e tre cose da vedere che consigli sempre?" |

בסוף: בפרופיל, בחלק "L'attività", בודקים שהתיאור מדויק במשפט-שניים. "Completo al …%" צריך להגיע לפחות ל-80%.

### 20–25 דק': להדליק ערוצים

0. **דף העסק (בלי אתר, או בנוסף לאתר):** "Profilo attività", ואז הכרטיס "Pagina dell'attività" בראש הדף (מיד אחרי "Dettagli ancora mancanti"), ואז "Pagina attiva". בוחרים כתובת קצרה, ושמים את הקישור בכרטיס Google ובאינסטגרם. דומיין משלו מחברים רק אחרי הפיילוט.
1. **טופס בקשת הזמנה:** App, ואז "Prenotazioni e ospiti", ואז "Pubblica il modulo". מעתיקים את הקישור (/a/...) ושמים אותו:
   - בכרטיס Google Business Profile, בשדה "Link per prenotazioni" או "Sito web" אם אין אתר;
   - בביו של אינסטגרם;
   - בחתימת המייל.
2. **צ'אט באתר:** Team di agenti, ואז Concierge, ואז הלשונית "Canali", ואז "Chat per il sito". מעתיקים את שורת הקוד.
   - WordPress: תוסף WPCode, ואז "Header & Footer", ומדביקים ב-Footer.
   - Wix: Impostazioni, ואז "Codice personalizzato", ואז "Corpo – fine".
   - Squarespace: Impostazioni, ואז "Code Injection", ואז Footer.
3. **WhatsApp:** לא בשיחה הראשונה. קובעים שיחה אחרי שבוע אם הבעלים רוצים, ומסבירים את מגבלת 24 השעות (ראו כללי ברזל).

### 25–30 דק': פרטיות, בדיקה וציפיות

- Impostazioni, ואז "Privacy e consenso": ragione sociale, Partita IVA, sede, email privacy. אם רוצים לבנות רשימת דיוור, מדליקים את תיבת ההסכמה לשיווק.
- **בדיקה כאורח:** הבעלים פותחים את האתר בטלפון ושואלים את הצ'אט שאלה באנגלית ("Is breakfast included?"), ואחר כך שולחים בקשה דרך הטופס. רואים אותה מופיעה ב-"Richieste di prenotazione".
- **מדליקים את המשימות האוטומטיות** (בכל סוכן, בלשונית "Attività automatiche"): "Promemoria per gli arrivi di domani", "Richieste di recensione" ו-"Richieste senza risposta". ההודעות לא נשלחות לבד: הן מחכות לאישור ב-"Posta in uscita".
- **ציפיות:**
  > "Ogni mattina apri AIGENTI.it, guardi le richieste nuove e approvi i messaggi pronti: cinque minuti. Ci sentiamo tra una settimana."

---

## גיליון נקודת הפתיחה (לכל מבנה)

| שדה | ערך |
|---|---|
| מבנה, עיר, מספר חדרים | |
| הזמנות בחודש (סה"כ / ישירות) | |
| עמלת OTA (%) וערך הזמנה ממוצע (€) | |
| זמן תגובה טיפוסי (יום / לילה) | |
| אי־הגעות ב-3 חודשים | |
| ביקורות ב-Google: סה"כ, דירוג, נוספו ב-3 חודשים | |
| ביקורות ב-Booking: סה"כ ודירוג | |
| יש אתר? על מה? | |

## השבוע הראשון

- [ ] **יום 1:** לוודא שהטופס מקושר מכרטיס Google ושהצ'אט מופיע באתר. לשלוח לבעלים הודעה עם קישור ל-"Posta in uscita".
- [ ] **יום 2:** לבדוק ב-"Team di agenti" את השיחות האמיתיות הראשונות. אם האסיסטנט לא ידע לענות, מוסיפים את המידע החסר ל-"Domande frequenti".
- [ ] **יום 3:** לוודא שהבעלים אישרו לפחות תזכורת לפני הגעה אחת. לשאול אם הניסוח מתאים להם (tu או Lei, חם או רשמי) ולעדכן את הנהלים של הסוכן.
- [ ] **יום 7:** שיחה של 15 דקות. עוברים יחד על דף "Risultati" ומחליטים אם לחבר WhatsApp.

## איך קוראים את דף "Risultati" עם הבעלים

| כרטיס | מה אומרים לבעלים | זהירות |
|---|---|---|
| Richieste gestite | "Le domande a cui l'assistente ha risposto, più le richieste dal modulo." | זו כמות פניות, לא כמות הזמנות |
| Fuori orario | "Quante sono arrivate quando eri chiuso: queste prima aspettavano fino al mattino." | שעות הפעילות הן ברירת מחדל של השוק. אם הבעלים עובדים בשעות אחרות, לומר זאת |
| Record creati in automatico | "Richieste e contatti registrati senza che tu scrivessi niente." | |
| Messaggi preparati | "Promemoria e richieste di recensione pronte: quante ne hai approvate." | |
| Tempo risparmiato (stima) | "Una stima: 4 minuti per conversazione, 3 per messaggio." | **זו הערכה.** לא להציג אותה כמדידה |

**החישוב שבאמת מעניין את הבעלים, ונעשה יחד:**

> commissione risparmiata = הזמנות ישירות חדשות שהגיעו מהטופס או מהצ'אט × ערך הזמנה ממוצע × שיעור העמלה ב-OTA

דוגמה: 4 הזמנות ישירות × 300 € × 18% = **216 € בחודש**, מול מנוי של 79 €.

ספירת ההזמנות הישירות היא לפי בקשות ב-"Richieste di prenotazione" שהבעלים סימנו כ-"Confermata". בשיחה של יום 60 משווים לגיליון נקודת הפתיחה גם:
- אי־הגעות;
- ביקורות חדשות ב-Google;
- זמן תגובה.

## הצלחה אחרי 60 יום (לכל מבנה)

- לפחות 3 הזמנות ישירות שמקורן בטופס או בצ'אט;
- ירידה באי־הגעות לעומת נקודת הפתיחה (או אפס אי־הגעות בלי תזכורת שהוחמצה);
- פי 2 ביקורות חדשות ב-Google לעומת אותה תקופה לפני הפיילוט;
- הבעלים משתמשים במערכת לפחות 4 ימים בשבוע (אישור הודעות או מענה לבקשות).

---

## One-pager per i proprietari (italiano)

**AIGENTI.it – l'assistente per B&B e agriturismi**
*Più prenotazioni dirette. Meno no-show. Più recensioni.*

**Quanto ti costa oggi una prenotazione?**
Su una prenotazione da 300 €, Booking.com o Airbnb trattengono 45–60 € di commissione. Ogni ospite che prenota direttamente da te è una commissione risparmiata.

**Cosa fa AIGENTI.it per te**
- **Risponde subito, anche di notte**, in italiano, inglese, tedesco e francese, con le informazioni della tua struttura: camere, prezzi indicativi, check-in, parcheggio, zona.
- **Raccoglie le richieste** dal tuo sito, da Google e da WhatsApp in un unico posto, con date, ospiti e contatti.
- **Prepara i messaggi giusti al momento giusto**: conferma, promemoria il giorno prima dell'arrivo (meno no-show), grazie e richiesta di recensione dopo la partenza.
- **Decidi sempre tu**: nessun messaggio parte senza il tuo ok. L'assistente non conferma prenotazioni e non promette prezzi.

**Il conto che facciamo insieme dopo 60 giorni**

| | |
|---|---|
| Prenotazioni dirette arrivate da AIGENTI.it | __ |
| × valore medio della prenotazione | __ € |
| × commissione del portale | __ % |
| **= commissione risparmiata** | **__ €** |

Esempio: 4 prenotazioni dirette × 300 € × 18% = **216 € al mese risparmiati**.

**Pronto in 30 minuti, con noi al telefono.** Scegli il modello, rispondi a qualche domanda sulla tua struttura, e il modulo e la chat sono online.
Rispetta le regole italiane: la chat dichiara di essere un assistente AI, le richieste di recensione vanno a tutti gli ospiti senza incentivi, e il consenso al marketing è separato e facoltativo.
