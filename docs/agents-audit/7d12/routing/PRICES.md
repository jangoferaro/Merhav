# 7D.12 – מחירים וכללי חיוב (נקראו מהעמודים הרשמיים, 15.12.2026)

**רשמי** = כתוב בעמוד. **נגזר** = חושב כאן מכללים רשמיים. הקוד: `scripts/studio-lab/phase7d12/routing/prices.ts`.

## מחירים (דולר למיליון טוקנים, שכבה רגילה)

| מודל | קלט | קלט ממטמון | כתיבה למטמון | פלט | הקשר / פלט מרבי | סוג | מקור |
|---|---|---|---|---|---|---|---|
| claude-opus-5-5 | 4 | 0.20 (פי 0.05) | 5 (5 דק'), 8 (שעה) | 20 | 1M / 128K | רשמי | [pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| claude-sonnet-5-5 | 2 | 0.10 (פי 0.05) | 2.50 / 4 | 10 | 1M / 128K | רשמי | שם |
| claude-haiku-5-5, עד 100K | 0.10 | 0.01 (פי 0.1) | 0.125 / 0.20 | 0.50 | 1M / 128K | רשמי | שם |
| claude-haiku-5-5, מעל 100K | 0.50 | 0.05 | 0.625 / 1 | 2.50 | | רשמי | שם |
| gpt-6-luna | 0.10 | 0.01 | אין | 0.50 | 1.05M (קלט 922K) / 128K | רשמי | [model](https://developers.openai.com/api/docs/models/gpt-6-luna), [pricing](https://developers.openai.com/api/docs/pricing) |
| gpt-6-luna, מעל 272K | 0.20 | 0.02 | | 0.75 | | רשמי | pricing |
| gpt-5.4-mini | 0.75 | 0.075 | אין | 4.50 | 400K (קלט 272K) / 128K | רשמי | [model](https://developers.openai.com/api/docs/models/gpt-5.4-mini), pricing |
| gpt-6-sol | 2 | 0.20 | אין | 10 | לא נקרא | רשמי (מחיר בלבד) | pricing |

- המחירים של Luna ו-mini שבעל העסק אימת **תואמים**.
- Batch: חצי מחיר בשני הספקים (רשמי). Flex ב-OpenAI: אותם מחירים כמו Batch (רשמי).
- תוספות: `inference_geo: "us"` ב-Claude פי 1.1. עיבוד אזורי ב-OpenAI +10% (רשמי). לא בשימוש.

## כללי מטמון

- **Claude (רשמי):** כתיבה פי 1.25 (5 דק') או פי 2 (שעה). קריאה פי 0.05 ב-Opus 5.5 וב-Sonnet 5.5, ופי 0.1 ב-Haiku 5.5. אורך מינימלי לשמירה: 512 טוקנים ב-Opus 5.5, Sonnet 5.5 ו-Haiku 5.5 (מדריך ה-API; [prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). בלולאת הסוכנים כבר יש `cache_control` (`server/llm.ts:439`).
- **OpenAI (רשמי):** אוטומטי, בלי מחיר כתיבה, הנחה של עד 95%. מינימום 1,024 טוקנים מ-GPT-5.6 והלאה. במודלים ישנים יותר תלוי בהגדרות. הטוקנים השמורים הם **חלק** מ-`prompt_tokens`, ומדווחים ב-`prompt_tokens_details.cached_tokens` ([prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)).

## תמונות בקלט

- **Claude (רשמי):** `ceil(w/28) × ceil(h/28)`, עד 2,576 פיקסלים בצלע הארוכה ועד 4,784 טוקנים ([vision](https://platform.claude.com/docs/en/build-with-claude/vision)). **נגזר:** מודעה 1080×1350 = 1,911 טוקנים. צילום 768 = 588.
- **OpenAI (רשמי):** חלוניות של 32 פיקסלים כפול 1.2. ב-`high`: עד 2,048 פיקסלים ו-2,500 חלוניות ([images-vision](https://developers.openai.com/api/docs/guides/images-vision)). gpt-5.4-mini מופיע שם. **gpt-6-luna לא מופיע**, ולכן נלקחה השורה של gpt-5.6-luna (נגזר). **נגזר:** 1080×1350 = 1,755 טוקנים. מקסימום 3,000.
- **מלכודת:** ב-gpt-5.6, `auto` פירושו `original`, כלומר עד 30,000 חלוניות. לכן הנתב החדש שולח `detail: "high"`.

## ממשקים (רשמי)

- **Opus 5.5 / Sonnet 5.5:** אין `tool_choice` מאולץ (‏400). אי אפשר לכבות חשיבה ב-Opus 5.5. ברירת המחדל של `effort` ב-Opus 5.5 היא `medium`. פלט מובנה: `output_config.format`, מוגבל לסכמה. אין `temperature` מגרסת ה-API ‏2026-10-21. נבדק: הקוד לא שולח אותו.
- **Luna:** Chat Completions ו-Responses. `reasoning_effort`: none עד max, ברירת מחדל medium. **ב-Chat Completions, קריאה לכלים רק עם `reasoning_effort: none`.**
- **mini:** אותם ממשקים. `reasoning_effort`: none עד xhigh, **ברירת מחדל none**.
- `json_schema` ו-`image_url`: נתמכים בשניהם ("structured outputs", "image input"). המילה `json_schema` לא מופיעה בעמודי המודלים.

## מה תוקן בחישוב (router12.ts; הנתב של 7D.11 קפוא ולא נגעתי בו)

| מה | 7D.11 | עכשיו |
|---|---|---|
| קריאה ממטמון ב-Opus/Sonnet | פי 0.1 | פי 0.05 |
| מטמון של OpenAI | כל `prompt_tokens` במחיר מלא | החלק השמור במחיר השמור |
| Haiku מעל 100K, OpenAI מעל 272K | מחיר רגיל | מחיר ארוך |
| תמונה | 1,600 קבוע | לפי הגודל האמיתי ולפי הנוסחה של כל ספק. `detail: "high"` |
| הערכת קלט לתקרה | 3.5 תווים לטוקן | 2.5, כמו המוצר (עברית) |
| **הוגנות כלפי OpenAI** | בלי `reasoning_effort`, כלומר mini רץ **בלי חשיבה**. `strict: false` | ה-effort של המוצר נשלח. `strict` כשהסכמה מאפשרת (בכל הקריאות בהרצה היבשה: true) |
| הרצה יבשה | התקרה לא נבדקת (הכול $0) | `--simulate-spend` סופר עלות מדומה, והתקרה נאכפת |

**ההשפעה על התחזית:** אפס. התחזית לא מניחה מטמון, והגדלים נמדדו על Claude. ההשפעה היא על חיוב אמיתי (נמוך יותר עם מטמון), על התקרה ועל הוגנות ההשוואה.
