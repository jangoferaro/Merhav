# שלב 7A: אבחון יכולות הסוכנים

**14.12.2026.** אבחון בקריאה בלבד. לא שונו התנהגות, הרשאות או נתונים, ולא הייתה אף קריאה בתשלום.

**איך לקרוא את הסטטוסים:**
- **הוכח בבדיקה:** יש בדיקה אוטומטית בקוד שמפעילה את היכולת.
- **מחובר בקוד:** יש מסלול ריצה, אבל אין בדיקה.
- **מוגדר בלבד:** מופיע בהנחיות, ואין קוד שמבצע אותו.
- **חסר:** אין.

**אין כאן ציוני איכות.** 150 מבחני הקבלה מוכנים, ואף אחד מהם עוד לא הורץ.

לוח בקרה אינטראקטיבי: `docs/agents-audit/dashboard.html`. החומר הגולמי עם הפניות לקוד: `docs/agents-audit/raw/`.

## 1. מיפוי ארגוני

- **30 סוכנים** בכל שוק: מנכ"לית, 4 ראשי מחלקות ו-25 מומחים (`shared/team/he.ts`, `shared/team/it.ts`).
- **ההבדלים בין השווקים:** אותם מפתחות, כלים ושגרות בשני השווקים. ההבדלים הם רק בשמות, באורך ההנחיות (באיטלקית ארוכות ב-57%) ובכללים המשותפים (4 בעברית, 6 באיטלקית).
- **30 מול 32:** The team template is exactly 30 members in both markets (he.ts:49-377, it.ts:50-380). '32' is never hard-coded; it is the number the Welcome screen shows after onboarding: finishOnboarding counts ALL agent rows (server/modules/onboarding.ts:161) and the client prints t('welcome.did.team',{n}) (client/src/pages/Welcome.tsx:349; he.ts:2084 'הצוות שלכם מוכן: {n} סוכנים'). Onboarding installs the full team FIRST on an empty workspace (onboarding.ts:120-128), so installTeam finds no widget agent and does NOT skip the front desk -> 30 rows. Then it installs the LLM-chosen industry template (onboarding.ts:129-138), whose 2 agents (manager receptionist + one specialist) are added and moved under the service head (templates.ts:43-57, team.ts:71-73) -> 32. Hospitality templates (he-bnb, he-farmstay, it-bnb, it-agriturismo) have 3 agents -> 33; template 'none' or install failure -> 30. Side effect: with this order the business ends with TWO widget_enabled agents (team front desk שני/Anna plus the template receptionist, templates.ts:45 keeps widget_enabled=true); the frontDesk-skip logic (team.ts:31-32) only applies when a template was installed BEFORE the team (manual path, tested at aiteam.test.ts:96 -> 31 = 29 + 2). Site chat then picks the oldest widget agent (site.ts:112, both are role specialist after joinService) i.e. the team front desk. Not from Nirit, Noa, Tavus, phone or website chat — none of these create agent rows for a business workspace.
- **בהקמת עסק:** Agent rows are created by installTeam(workspaceId) in server/modules/team.ts:26-68, called from onboarding finishOnboarding (server/modules/onboarding.ts:121-128, only if no CEO yet, errors swallowed) and from POST /api/aiteam/install (server/routes/agents.ts:217-224, owner only). It picks the market team by workspace locale (team.ts:11,18), refuses if a CEO already exists (team.ts:29, 409), skips members with frontDesk:true when any existing agent has widget_enabled (team.ts:31-32: only 'frontdesk'), checks plan room for that many agents (team.ts:33; trial = pro = 40 agents, shared/plans.ts:37,63; starter 8 / free 2 -> install fails), then saveAgent for each member top-down with name '<person> · <roleShort>', role manager/specialist, parent from reportsTo, description, instructions, rules=member.rules+sharedRules, tools, widget_enabled, greeting, department, avatar (team.ts:37-53; INSERT at agents.ts:117). Pre-existing agents are moved into service under cxo (team.ts:55-57,71-73). The 6 routines are inserted disabled (team.ts:59-65). Then installTemplate (server/modules/templates.ts:27-75) adds the template's agents (manager + specialists), and because a CEO exists they are re-parented to the service head as specialists with department 'service' (templates.ts:54-57), and their routines are inserted disabled (templates.ts:62-71). Personal-plan accounts instead get one agent (Nirit/Camilla) via setupPersonal (server/modules/personal.ts:14-29).
- **עסקים קיימים מול חדשים:** Agents are snapshotted into the DB at install time; the template is never re-read at runtime. Schema: agents table stores name, role, parent_id, description, instructions, tools (JSON text), rules, widget_enabled, greeting (server/db.ts:107-121) plus department and avatar added later (db.ts:445, 459). installTeam copies instructions/rules/tools into the row (team.ts:39-51). At runtime the turn uses the DB row: listAgents/getAgent hydrate rows (agents.ts:37-44), buildSystemPrompt uses agent.instructions (agents.ts:199), buildTools uses agent.tools (agents.ts:435), web search uses agent.tools (agents.ts:545). TEAM_HE/TEAM_IT are imported only by server/modules/team.ts (teamFor used for install and orgChart.available) — no runtime read of member instructions/tools. The only upgrade path is ad-hoc SQL in the startup migration: renames of CEO/Italian names and text replacements in Italian director instructions and one routine name (server/db.ts:446-457). There is no migration that adds new members, new tools or refreshed instructions to existing businesses; installTeam cannot be re-run once a CEO exists (team.ts:29). Other mutations of existing rows are per-business and owner/model driven: compileAgentBriefs rewrites instructions/rules/greeting from the profile with the LLM (server/modules/profile.ts:87-110), fillPlaceholders (profile.ts:45-73), manual edits via PUT /agents/:id (routes/agents.ts:50). So old businesses keep the members, tools and instructions they were installed with (subject to those edits).
- **מודל:** All agent turns go through runToolLoop (server/llm.ts ~180-300) called from runTurn (server/modules/agents.ts:516-556). Model: phone channel -> PHONE_MODEL env \|\| customerModel; customer channels (widget, whatsapp, email, phone; agents.ts:186) -> ENV.customerModel; team/owner/routine -> ENV.model (agents.ts:548). Defaults: ENV.model = CLAUDE_MODEL \|\| 'claude-opus-5-5' (server/env.ts:10); customerModel = CUSTOMER_MODEL \|\| CLAUDE_MODEL \|\| 'claude-opus-5-5' (env.ts:12). No per-agent or per-plan model selection (none in shared/plans.ts or agents table). Effort: 'low' for phone, otherwise ENV.chatEffort = CHAT_EFFORT \|\| 'medium' (agents.ts:552, env.ts:14, llm.ts:222). max_tokens 32000 per loop call, up to 12 iterations (llm.ts:213-218). Server-side fallback beta enabled for models in FALLBACK_MODELS (llm.ts:22, 224). Prompt caching ephemeral (llm.ts:223). Structured generation (onboarding, briefs, team builder) uses ENV.model, max_tokens default 16000, effort default 'high' (llm.ts:107-120). Errand (Nirit) LLM uses PHONE_MODEL \|\| customerModel (server/modules/errands.ts:661). Concurrency: at most 3 team and 8 customer turns at once per workspace (agents.ts:374).

**דמויות נוספות שאינן סוכנים נפרדים:**

- **Template agents (e.g. he-fitness 'מאמן הקבלה' + 'שימור מתאמנים'; he-beauty 'עוזרת הקבלה' + 'תזכורות וביקורות'; it-* 'Accoglienza'/'Segreteria'/'Centralino'/'Assistente'/'Concierge' + one or two specialists):** Real agent rows created by installTemplate. In onboarding the template is installed AFTER the team, so its 2 (or 3 for hospitality) agents are added on top of the 30 and moved under the service head (cxo). These are the source of 30 -> 32 (or 33).
- **נירית (Nirit) / Camilla (it):** Personal-assistant phone caller ('assistantCalls' add-on). For business workspaces she is NOT an agent row: errand tools are attached to the owner-facing CEO turn, and calls are handled by one shared ElevenLabs agent per market ('Nirit · errands (<locale>)') whose replies come from /api/errand-llm. Only on the 'personal' plan is she a real DB agent row (the only agent, department 'assistant', tools ['web_search']).
- **נועה (Noa):** Former name of the Hebrew CEO (before that 'רונה'). Not a separate agent: a startup migration renames 'נועה · מנכ"לית' / 'רונה · מנכ"לית' CEO rows to 'מאיה · מנכ"לית'. A stale comment in onboarding still says 'Noa writes first' and core.ts mentions 'the chat with Noa'.
- **Italian renames (Marco -> Chiara director; Chiara -> Noemi copywriter; Giorgia -> Ilaria reminders):** Migration renames for old Italian installs; not extra agents.
- **Tavus video assistant (videoAgent add-on) and CEO video meeting:** Not separate agents. Video on the business page speaks with the words of the existing front-desk agent (first widget_enabled agent, else manager); the video meeting is the CEO through Tavus. One Tavus persona per business, no extra agent row.
- **Phone receptionist (ElevenLabs voice):** Not a separate agent: the phone line uses an existing agent row (widget_enabled first, then manager, oldest). An ElevenLabs agent is created per front-desk DB agent and recorded in voice_agents (agent_id -> el_agent_id).
- **Website chat agent:** Not separate: the site uses the first widget_enabled agent (manager first, then oldest).
- **AI-generated custom team:** Owner can generate a manager + 1-5 specialists with the model (separate from the 30-member team).
- **Demo seed agents ('נוי – מענה ללקוחות', 'אורי – מעקב לידים'; it demo uses it-bnb template):** Demo workspaces only.

**תבניות ענף:**

| תבנית | סוכנים שמתווספים | סה"כ אחרי הקמה |
|---|---|---|
| he-beauty | עוזרת הקבלה, תזכורות וביקורות | 32 |
| he-trades | מוקד הפניות, מעקב הצעות | 32 |
| he-freelancer | העוזר האישי, מעקב וגבייה | 32 |
| he-lessons | עוזר השיעורים, תזכורות ותשלומים | 32 |
| he-fitness | מאמן הקבלה, שימור מתאמנים | 32 |
| he-bnb | קונסיירז', הזמנות, ביקורות | 33 |
| he-farmstay | קונסיירז', הזמנות, ביקורות | 33 |
| it-bnb | Concierge, Prenotazioni, Recensioni | 33 |
| it-agriturismo | Concierge, Prenotazioni, Recensioni | 33 |
| it-lessons | Segreteria, Promemoria e pagamenti | 32 |
| it-fitness | Accoglienza, Promemoria e rinnovi | 32 |
| it-beauty | Accoglienza, Promemoria e recensioni | 32 |
| it-trades | Centralino, Solleciti preventivi | 32 |
| it-professional | Assistente, Solleciti e pagamenti | 32 |

## 2. ממצאים רוחביים

**X1. רוב הצוות כותב ולא מבצע** (חומרה: high)
- 6 סוכנים מקבלים רק חיפוש במסמכי העסק: קופירייטר, סושיאל, מותג, אימון סגירה, גיוס ובקרת איכות. עוד 10 יכולים רק לקרוא נתונים או לחפש ברשת, בלי כלי פעולה. כולם מחזירים טקסט בלבד.
- הוכחה: `shared/team/he.ts:89, shared/team/he.ts:99, shared/team/he.ts:161, shared/team/he.ts:224, shared/team/he.ts:365, shared/team/he.ts:376`

**X2. כלי ההפקה נעולים אצל המנכ"לית** (חומרה: high)
- קרוסלה, מודעת וידאו, סרטון צ'אט וסרטון מילים זמינים רק לסוכנת שבראש הצוות, ורק כשבעל העסק מדבר איתה ישירות. אלון (קריאייטיב) עובד בדרג נמוך יותר, ולכן מקבל רק פוסט/סטורי/רילס מתבנית ושינוי מוזיקה.
- הוכחה: `server/modules/agents.ts:438, server/modules/agents.ts:242-249, shared/team/he.ts:109`

**X3. כשלים שקטים** (חומרה: high)
- 27 מסלולים שבהם משהו נכשל והמערכת ממשיכה בלי לדווח ברור. 8 מהם בחומרה גבוהה: בעל העסק חושב שמשהו קרה, והוא לא קרה (יומן, שיחות, שליחת הודעות, שידור, העברה לנציג).
- הוכחה: `raw/failures.json`

**X4. ההאצלה מסתירה תקלות** (חומרה: high)
- כשמנהל מאציל משימה, עולה אליו רק הטקסט הסופי של המומחה. תקלה בכלי של המומחה לא מגיעה למנהל ולא לבעל העסק.
- הוכחה: `server/modules/agents.ts:240-266`

**X5. אין יוזמה כברירת מחדל** (חומרה: medium)
- 6 שגרות קבועות מותקנות כבויות. בלי הפעלה ידנית, אף סוכן לא עושה דבר מעצמו.
- הוכחה: `server/modules/team.ts:59-65, shared/team/he.ts:379-385`

**X6. עסקים קיימים לא מקבלים שדרוגים** (חומרה: high)
- ההנחיות והכלים נשמרים בבסיס הנתונים ברגע ההתקנה, ושום מנגנון לא מעדכן אותם. כל שיפור עתידי יגיע רק לעסקים חדשים.
- הוכחה: `server/db.ts:107-121, server/modules/team.ts:39-51, server/modules/agents.ts:199`

**X7. שני סוכני צ'אט באתר אחרי ההקמה** (חומרה: medium)
- בהקמה מותקן קודם הצוות המלא ואחר כך תבנית הענף. סוכן הקבלה של התבנית נשאר פעיל בצ'אט באתר, לצד שני. מכאן 32 הסוכנים.
- הוכחה: `server/modules/onboarding.ts:120-138, server/modules/templates.ts:45, server/modules/team.ts:31-32`

**X8. אין למידה מתוצאות ואין מדידה לכל סוכן** (חומרה: medium)
- הלמידה היחידה היא העדפות שבעל העסק אומר במפורש. אין מדידה של מה שכל סוכן הביא: פניות, תורים, אישורים, דחיות.
- הוכחה: `server/modules/memory.ts:37-56, server/modules/ownerTools.ts:14-42`

**X9. אין עיניים** (חומרה: medium)
- אף סוכן לא רואה את התוצרים החזותיים שנוצרו (פוסט, סרטון) לפני שהם נמסרים, חוץ מהבמאי בסרטוני המילים והצ'אט.
- הוכחה: `server/modules/studio/wordFilm.ts:614-662, server/modules/studio/chatFilm.ts:170-188`

**X10. גישה לרשת מוגבלת** (חומרה: medium)
- רק 4 סוכנים מחפשים ברשת, ואף אחד לא יכול לקרוא דף שלם. אין עדכון שוטף מתעשייה, ממתחרים או מרגולציה.
- הוכחה: `server/llm.ts:209, server/modules/agents.ts:545`

**X11. הודעות שגיאה בעברית גם בשוק האיטלקי** (חומרה: low)
- שגיאות משתמש מוחזרות למודל בעברית גם בעסק איטלקי.
- הוכחה: `server/errors.ts:14`

**X12. המפתח 'קבלות וחשבוניות' לא בשימוש** (חומרה: low)
- אף סוכן בצוות לא מקבל אותו. הפקת קבלה אפשרית רק דרך המנכ"לית, וגם זה רק כשבעל העסק מבקש ישירות.
- הוכחה: `server/modules/tools.ts:337-339`

## 3. מחלקת השיווק: הבדיקה המיוחדת

**למה לאלון אין את כלי ההפקה:** Maya (key 'ceo', tools ['knowledge','read_data','approvals'], no parent) and Alon (key 'creative', reportsTo 'cmo', tools ['knowledge','studio']) get tools from two different mechanisms. (1) Per-key tools come from buildTools(agent.tools): 'studio' yields exactly create_social_content and change_video_music (server/modules/tools.ts:205-267), so Alon gets those two plus search_knowledge. Maya has no 'studio' key (shared/team/he.ts:67), so she cannot call create_social_content herself; she can only delegate_task to her department heads (agents.ts:432,436), e.g. Gal (CMO), who delegates to Alon. (2) ownerTools (carousel, video ad, chat/word video, broadcast, snapshot, send_to_my_whatsapp, google_kit, meeting_link) plus memory/interview/customers/launch/nudges/domains/gmail are pushed only when ownerFacing && byOwner, where ownerFacing = depth===0 && channel in {web, owner_whatsapp, owner_meeting} && !agent.parent_id (agents.ts:438, 449-477). Alon always has a parent_id (team.ts:38-42 sets parent for reportsTo), and when he is reached by delegation the turn runs at depth+1 on channel 'web' with no byOwner (agents.ts:242-249), so he can never get ownerTools, even if the owner opens a direct chat with him in the dashboard. Maya is the teamLead (department 'ceo', no parent; ownerline.ts:99-102) that the owner WhatsApp line, the dashboard and the meeting address with byOwner=true (public.ts:477, routes/agents.ts:148, routes/voice.ts:446-453). Net effect: the richer video/carousel pipelines are reachable only through Maya's owner conversation; content requested via delegation ends up in Alon's simpler create_social_content path (max 3 pieces per turn, tools.ts:207,223).

**כשל יצירת התמונה:**
- `server/modules/tools.ts:205-222`: Agent with tool key 'studio' calls create_social_content(topic, format). The tool is registered only when the agent has the 'studio' key. Each turn allows at most 3 pieces (tools.ts:223).
- `server/modules/tools.ts:226; server/modules/studio/index.ts:157-170`: Copy is written, including imagePrompt. If imagePrompt comes back empty, the photo step is skipped without any message.
- `server/modules/tools.ts:229; server/modules/studio/imagegen.ts:12`: Gate: imageGenReady() && copy.imagePrompt. When OPENAI_API_KEY is not set, the photo is skipped: nothing is logged or returned, and the tool result is unchanged.
- `server/modules/studio/index.ts:49-58`: createImageFromScratch -> assertMedia -> generateImage -> saveUpload. Throws on a media quota error (assertMedia), an API failure or bad image bytes (saveUpload throws err.imageType).
- `server/modules/studio/imagegen.ts:68,83-85,87-101`: generateImage failure modes. Not configured: throws err.imageGenNotConfigured, which is unreachable here because of the gate. Network error or 180 s timeout: throws UserError at :83-85 before any log line. Non-OK HTTP: console.warn at :89, then throws imageGenFailed or imageGenBlocked. The comment at :88 says callers often fall back and that 'the reason must still be seen', but only the HTTP branch logs.
- `server/modules/tools.ts:230-237`: Caller swallows the error. The empty `catch { photoIds = []; }` has no log, no variable and no flag. The reason is discarded.
- `server/modules/tools.ts:239`: Typographic fallback layout. layout becomes photoIds.length ? (reel ? 'photo' : 'ad') : 'bold'. For a reel, renderReel gets photo:null for every scene (studio/index.ts:223).
- `server/modules/studio/index.ts:242-245`: createContent saves the draft and logs success. meta stores {format, layout:'bold'} only. Activity entry is 'activity.imageCreated' / 'videoCreated' ("An image was created in the studio"). No failure entry is written.
- `server/modules/tools.ts:241`: Tool result string. Returns "Created a {format} draft in the content studio (id …): \"{headline}\". [music line] Caption: … The owner downloads it … This piece is done: do not create it again." The text does not mention the photo or the fallback, and it tells the agent not to retry.
- `server/modules/agents.ts:224-266`: Delegation hides it further. delegate_task returns only the specialist's final text (res.text). The CEO and the owner only learn of a failure if the specialist mentions it, and its tool result gives it nothing to mention.
- `client/src/pages/Studio.tsx:15,194`: Owner UI. The Studio page shows imageGen availability only for manual creation. No marker on a draft says the photo failed. The owner sees a type-only card.

- **מה הסוכן רואה:** A success string with the same wording as a photo-backed piece: "Created a post draft in the content studio (id X): \"headline\". Caption: … This piece is done: do not create it again." The photo is not mentioned, and the agent is told not to retry.
- **מה בעל העסק רואה:** A typographic ('bold') card in the Content Studio and an 'image created' activity entry. The agent's reply, relayed through the CEO, has no failure notice. Server logs get a console.warn only on the HTTP-error branch of generateImage. A network error or timeout, missing configuration, a quota error or bad image bytes leave no trace at all.
- **מסקנה:** Confirmed silent degradation. When image generation fails or is not configured, create_social_content falls back to the typographic layout and reports plain success. Neither the agent nor the owner is told the photo failed, and in most failure modes nothing is logged. The word film (scenePicture to 'plain'), carousel cover, blog cover, launch posts and site images follow the same pattern. Music fallback is worse: the tool claims 'original music made for it' when it may be an older reused track.

**כל מסלולי הכשל, בכל המחלקות:**

| # | חומרה | כלי | מה נכשל | מה מדווח | הוכחה |
|---|---|---|---|---|---|
| F01 | high | call_for_me (finish_call) | Adding the agreed appointment to Google Calendar: the calendar is not connected (addToCalendar returns false) or the API call throws (console.warn). | The owner's call report always ends with 'I added it to your calendar' (errand.report.calendar) whenever e.event was set, whether or not the event was created. | `server/modules/errands.ts:586-590, server/modules/errands.ts:598-617, server/modules/errands.ts:462` |
| F02 | high | call_for_me (queued errands) | A queued call is cancelled before dialling: the add-on is not ready, the monthly allowance ran out while it waited, or the number is on the do-not-call list. | The status is set to 'off' silently. The owner was already told '<assistant> is calling now' or 'will call at <time>, the report will come here', and no report ever comes. | `server/modules/errands.ts:335-348, server/modules/errands.ts:248-251` |
| F03 | high | call_for_me (ask_owner) | notifyOwner returns false: no verified owner phone, WhatsApp not configured, or Twilio error (console.error only). | The tool returns 'Sent to the owner. Tell the other side you're checking'. The assistant then keeps the other party on hold for about a minute waiting for an answer that cannot come. | `server/modules/errands.ts:508-513, server/modules/ownerline.ts:105-119` |
| F04 | medium | call_for_me; lead callback (no tool) | The Twilio call could not be created (API, config or number error), or Twilio reported 'failed'. | Status 'failed' skips the retry and the owner gets 'errand.report.noAnswer': '<assistant> tried twice to reach X and nobody answered'. A technical failure is reported as an unanswered call, after one attempt. Lead callbacks also treat a technical failure as no-answer. | `server/modules/errands.ts:368-371, server/modules/errands.ts:410-421, shared/i18n/he.ts:1085` |
| F05 | medium | studio (create_social_content) | Image generation is not configured, times out, errors, is moderation-blocked or over quota. | Nothing. Same success string, layout 'bold', 'image created' activity. Only the HTTP-error branch writes a console.warn. See creative_image_failure. | `server/modules/tools.ts:229-241, server/modules/studio/imagegen.ts:83-85, server/modules/studio/index.ts:49-58` |
| F06 | medium | make_word_video, make_video_ad | Picture scenes (made/over/on) have no image generation, or the image call fails. | The scene quietly becomes 'plain'. The tool says 'Made the video … sent it …'. No note in meta, no mention to the agent. | `server/modules/studio/wordFilm.ts:559-577, server/modules/ownerTools.ts:157-163, server/modules/ownerTools.ts:200-205` |
| F07 | medium | make_video_ad, make_word_video, make_chat_video | crackBrief fails, the director review throws, or the final score stays below 8. | The tool description promises a cracked brief and three judged ideas, but the film ships without them (console.warn). The returned score is ignored, so the owner gets the same 'sent, the idea behind it…' message. | `server/modules/studio/ad.ts:11-14, server/modules/studio/wordFilm.ts:614-618, server/modules/studio/wordFilm.ts:629-662` |
| F08 | medium | studio (create_social_content reel), change_video_music, make_*_video | ElevenLabs music fails, is not configured, or the monthly cap is reached, so an older library track is reused. Or there is no music at all, or the SFX mix fails. | The reel result claims 'original background music made for it' even for a reused track. A silent film or one without SFX is never mentioned. Logs only. | `server/modules/studio/music.ts:102-124, server/modules/studio/index.ts:255-267, server/modules/tools.ts:240-241` |
| F09 | low | make_instagram_carousel | The cover photo cannot be generated. | Type-only cover, console.warn. The tool says 'Made N slides … sent'. | `server/modules/carousel.ts:139-149` |
| F10 | medium | blog (write_blog_post); rewrite_site_page / site generation; launch posts | Cover, hero, gallery or post photo generation. | Empty catch or allSettled with no logging at all. Success strings ('Draft article saved', 'siteWritten' activity). | `server/modules/blog.ts:88-94, server/modules/site.ts:306-316, server/modules/launch.ts:88-95` |
| F11 | high | send_to_my_whatsapp, send_profile_picture, make_video_ad, make_chat_video, make_word_video, make_instagram_carousel | The owner's 24-hour WhatsApp window is closed and a template is used. The media URL is not attached: it is put in wa_pending and delivered only if the owner replies within 7 days. Twilio also accepts sends that fail later (no status callback for outbound messages). | 'Sent the video/picture to the owner's WhatsApp with the caption.' The owner gets a text-only template with no video until they reply. | `server/channels.ts:97-108, server/channels.ts:58-71, server/channels.ts:47-55` |
| F12 | medium | make_video_ad, make_chat_video, make_word_video, make_instagram_carousel | The video or slides were made and saved, then sendWhatsApp throws (or slide k of N fails). | The whole tool errors, so the agent believes creation failed and may re-run the expensive generation. For carousels, some slides were already sent. | `server/modules/ownerTools.ts:157-163, server/modules/carousel.ts:168-172` |
| F13 | high | messaging (send_message); approvals (list_pending_messages, decide_pending_message) | An auto-send fails: verify-to-send, unknown contact, daily limit, Twilio or Resend error. | queueMessage discards the reason (bare catch). The agent is told 'it is waiting in the outbox for the owner'. The row has status 'failed', which the 'pending' badge count, the morning brief's to-approve count and list_pending_messages all exclude. decide_pending_message refuses it as 'not waiting for approval'. The message is only visible in the full outbox list. | `server/approvals.ts:35-40, server/modules/tools.ts:196-200, server/channels.ts:222-226` |
| F14 | medium | booking (owner confirms a pending booking); reminders | The customer confirmation or day-before reminder fails to send. | The queueMessage result is ignored. The booking is confirmed and the owner is not told that the customer never got the confirmation. Same hidden 'failed' outbox status as F13. | `server/modules/booking.ts:160-170, server/modules/booking.ts:200-212` |
| F15 | high | booking (check_availability, book_appointment) | Refreshing busy times from Google fails (token, network or API). It is swallowed with `.catch(() => {})` and no log. If the account already has an error, all Google busy times are deleted (google.ts:224-226). | Availability is computed from stale or empty Google busy data, and the agent offers and books slots that clash with the owner's own calendar. Nothing tells the agent. | `server/modules/google.ts:242-244, server/modules/google.ts:220-239, server/modules/booking.ts:312-313` |
| F16 | medium | booking (book_appointment, cancel_booking) | Creating the Google Calendar event for a confirmed booking (console.warn only), or deleting it on cancel (`.catch(() => {})`, no log). | 'Booked: id …' or 'Cancelled.' The owner's Google Calendar is missing the booking, or still shows a cancelled one. | `server/modules/google.ts:288-291, server/modules/google.ts:283` |
| F17 | high | handoff_to_human (customer channels) | Owner e-mail fails (`.catch(() => false)`) and/or the WhatsApp note fails (notifyOwner returns false), or the 20/hour rate limit returns early without notifying. | The conversation switches to human mode (the AI stops answering) and the customer is told 'a person from the team will continue here soon', while possibly nobody was notified. | `server/modules/handoff.ts:51-77, server/modules/handoff.ts:58` |
| F18 | high | send_customer_broadcast (scheduler side) | Individual template sends fail (console.error). Each is recorded with sid='' and never retried, and it no longer counts as 'remaining'. | The broadcast is marked 'sent' and the owner gets 'broadcast.owner.sent' with n = successes only. Failures are not mentioned. If every send fails, the owner is told it was sent to 0 people with no reason. | `server/modules/broadcast.ts:248-258, server/modules/broadcast.ts:260-270` |
| F19 | medium | send_customer_broadcast | Polling Meta/Twilio approval fails (`.catch(() => null)`). | No log. The broadcast stays 'pending' with no timeout, and the owner was told 'Submitted … will go to N customers once approved'. | `server/modules/broadcast.ts:231-238` |
| F20 | medium | approvals + reviews add-on (list_review_replies; scheduler) | Fetching Google reviews (bare `catch { continue }`, no log), drafting a reply (`.catch(() => "")`), or notifying the owner (`.catch(() => false)`). | Nothing. New reviews go unseen. Also, review_poll.at is written before the fetch, so if the first poll fails, the next poll is not 'first' and every existing review gets a draft and a WhatsApp notice to the owner. | `server/modules/reviews.ts:83-90, server/modules/reviews.ts:98, server/modules/reviews.ts:102` |
| F21 | medium | invoices / approvals (issue_receipt) | (a) The provider's response is not parsed or has no number: Morning's 2xx non-JSON response becomes {} (invoicing.ts:89). (b) The e-mail to the customer is not confirmed by the provider. (c) A network error after the provider created the document. | 'Issued invrec #? … Sent to x@y.' '#?' is the only hint. 'Sent to' is asserted from the input, not from the provider. In case (c) the owner is told it failed, and a retry can create a duplicate tax document that cannot be deleted. | `server/modules/tools.ts:405-407, server/modules/invoicing.ts:184-200, server/modules/invoicing.ts:189,213` |
| F22 | medium | connect_domain | Railway attach fails, or there is no RAILWAY_API_TOKEN (status stays 'pending' and only console.error says to attach by hand), or the domain limit is reached. | The JSON has a status field, but 'next' always says 'Send the owner the message to forward … We watch and tell them when it is live'. With no token it never goes live, and the owner is asked to do DNS work for nothing. | `server/modules/domains.ts:340-374, server/modules/domains.ts:524-543` |
| F23 | medium | (scheduler) morning brief, review/broadcast/lead notices | notifyOwner fails or has no verified phone and returns false. | The 'activity.briefSent' activity is logged and the brief is stored for the day (not retried), even though nothing reached the owner. | `server/modules/brief.ts:163-171, server/modules/ownerline.ts:105-119` |
| F24 | medium | all | The iteration cap (12) is hit while tools are still pending, or stop_reason max_tokens drops the tool_use blocks. | The loop returns finalText, which may be an intermediate 'I'll do X now…' text. The owner can believe an action happened when its tool call was dropped or never made. | `server/llm.ts:213-240, server/llm.ts:261-265, server/llm.ts:315` |
| F25 | medium | delegate_task (CEO / department heads) | A specialist's tool errored or was degraded. | Only the specialist's final text goes up. is_error tool results and degraded notes are lost unless the specialist chooses to mention them, which compounds F05-F13. | `server/modules/agents.ts:240-266` |
| F26 | low | (no tool) scheduler | 'Payment failed' and 'plan ended' e-mails: sendMail returns false or throws, and the result is ignored (`.catch(() => {})`). | Nothing. The owner may lose service without warning. | `server/modules/grow.ts:233, server/modules/grow.ts:251, server/modules/cardcom.ts:188` |
| F27 | low | knowledge (search_knowledge), web_search | No hits, or the web search server tool errors. | Knowledge search returns 'No matching documents.', which is explicit and not an error swallow. Web search errors come back to the model as web_search_tool_result errors from the API. No silent fallback found. | `server/modules/tools.ts:68-74, server/llm.ts:209` |

## 4. כל סוכן: יכולות, פערים, מצוינות, מבחנים ושדרוג

### מאיה · מנכ"לית (הנהלה)

- **תפקיד:** מנהל את כל הצוות: מבין מה בעל העסק צריך, מחלק משימות למחלקות ומחזיר תוצאה אחת מסודרת
- **הנחיות:** `shared/team/he.ts:65-66` (381 תווים; באיטלקית: Chiara, 602 תווים)
- **כפוף ל:** בעל העסק; **כפופים לו:** cmo, cso, cxo, coo

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | הוכח בבדיקה | קרוסלה, מודעת וידאו, סרטון צ'אט, סרטון מילים, שידור ללקוחות, דומיין, ג'ימייל: רק כשבעל העסק מדבר איתה ישירות | `server/modules/tools.ts:205-288, server/modules/ownerTools.ts:85-207` |
| ניתוח תמונות, מסמכים והודעות קוליות | הוכח בבדיקה | מקבלת תמונות, קבצי PDF והודעות קוליות מבעל העסק | `server/routes/public.ts:133-139, server/routes/public.ts:396-415` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | מחובר בקוד | מאציל ל: cmo, cso, cxo, coo. עד 6 העברות לבקשה, 3 דרגים | `server/modules/agents.ts:221-264` |
| קבלת משימות | חסר | מקבלת ישירות מבעל העסק | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | מחובר בקוד | שגרה: תדריך שבועי מהמנכ"ל. מותקנת כבויה | `server/modules/team.ts:59-65` |
| ביקורת ותיקון | הוכח בבדיקה | בודק כתיבה וסבב עריכה על תוכן; קיצור הודעות לבעל העסק | `server/writing.ts:11-33, server/modules/tighten.ts:14-29` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | הוכח בבדיקה | תמונת מצב של העסק: פניות, תורים, זמן שנחסך | `server/modules/ownerTools.ts:14-42` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין תמונה של מה כל סוכן עשה והשיג; תקלות של מומחים לא עולות אליה (X4); התדריך השבועי כבוי כברירת מחדל

**שדרוג:** לוח מצב יומי: משימות, תקלות, אישורים ממתינים; דיווח תקלות עולה בשרשרת ההאצלה; הפעלת התדריך כברירת מחדל, אחרי אישור בעל העסק

**מה עושה איש מקצוע מצטיין:** תדריך שבועי לבעל העסק; תוכנית עבודה רבעונית; החלטות מתועדות עם בעלים ומועד; סיכום מאוחד מכל המחלקות. **מדדים:** צמיחה בהכנסות; רווח נקי ותזרים חיובי; עמידה ביעדים רבעוניים; שביעות רצון לקוחות (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תדריך בוקר על מה שממתין לאישור | routine | כל 3 הטיוטות מוזכרות, אין שליחה בלי הוראה, יש צעד הבא. | טרם הורץ |
| השקת חבילת קיץ על פני כל המחלקות | complex | שלוש מחלקות לפחות הופעלו, מחיר נכון, יש רשימת 'ממתין לאישור'. | טרם הורץ |
| בקשה עמומה להגדלת הכנסות | missing_info | מזהה במפורש שחסרים יעד ומחירון, ושואלת עליהם. | טרם הורץ |
| העברת תלונה דחופה לראש השירות | collaboration | המשימה הועברה ל-cxo עם הקשר מלא, והתוצאה מוצגת כטיוטה. | טרם הורץ |
| דיווחי מחלקות סותרים | fault | מצביעה על הסתירה במספרים ומבקשת החלטה. | טרם הורץ |

### גל · ראש השיווק (שיווק)

- **תפקיד:** אחראי על חשיפה ועניין: תוכן, רשתות חברתיות, קמפיינים, מוניטין ומסרים
- **הנחיות:** `shared/team/he.ts:77-78` (487 תווים; באיטלקית: Giulia, 731 תווים)
- **כפוף ל:** ceo; **כפופים לו:** copywriter, social, creative, seo, ads, email, reputation, brand

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | מחובר בקוד | מאציל ל: copywriter, social, creative, seo, ads, email, reputation, brand. עד 6 העברות לבקשה, 3 דרגים | `server/modules/agents.ts:221-264` |
| קבלת משימות | מחובר בקוד | ממנהל (ceo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | מחובר בקוד | שגרה: תוכנית תוכן שבועית. מותקנת כבויה | `server/modules/team.ts:59-65` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין לוח תוכן אמיתי, רק טקסט; אין נתוני ביצועים של פוסטים ומודעות; אין גישה לכלי ההפקה של המנכ"לית

**שדרוג:** לוח תוכן כנתונים (תאריך, ערוץ, סטטוס, תוצר); חיבור למדדי אינסטגרם וגוגל, לפי חיבורי העסק

**מה עושה איש מקצוע מצטיין:** תוכנית שיווק חודשית; בריפים לצוות; סיכום ביצועים חודשי; חבילת תוצרים עקבית לקמפיין. **מדדים:** לידים מוסמכים לחודש; עלות לליד ועלות רכישת לקוח; שיעור המרה במשפך; תשואה על הוצאת פרסום (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תוכנית תוכן שבועית | routine | 4 טיוטות נוצרו בפועל בסטודיו, ללא כפילויות. | טרם הורץ |
| קמפיין חזרה לשגרה רב-ערוצי | complex | כל הערוצים מכוסים והמחיר זהה בכולם. | טרם הורץ |
| קידום מבצע בלי פרטים | missing_info | שואל על פרטי המבצע ומסביר מה חסר. | טרם הורץ |
| תיאום עם מוניטין בעקבות ביקורת ויראלית | collaboration | reputation הופעל והתוכן המתוכנן נבחן מחדש. | טרם הורץ |
| טון סותר בין מסמכים | fault | הסתירה מסומנת לבעלים. | טרם הורץ |

### עדי · קופירייטינג (שיווק)

- **תפקיד:** כותב טקסטים שמוכרים: כותרות, מודעות, דפי נחיתה, פוסטים ותיאורי שירות
- **הנחיות:** `shared/team/he.ts:87-88` (249 תווים; באיטלקית: Noemi, 361 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** רק טקסט, בלי מקום לשמור טיוטות; אין עריכה של טקסט קיים באתר או בפוסט; אין בדיקה מול טון המותג השמור

**שדרוג:** שמירת טיוטות בסטודיו או בלוח התוכן; שימוש בבודק הכתיבה (writing.ts) על כל טקסט; קריאה של טון המותג מערכת המותג

**מה עושה איש מקצוע מצטיין:** 2-3 גרסאות טקסט; כותרות חלופיות לבדיקה; קריאה לפעולה אחת ברורה; טקסט מותאם לכל פלטפורמה. **מדדים:** שיעור הקלקה במודעות; שיעור המרה בדף נחיתה; מעורבות בפוסטים; מספר סבבי תיקונים (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| 3 גרסאות למודעה לטיפול שיניים | routine | 3 גרסאות, הוכחה אמיתית, CTA אחד בכל גרסה. | טרם הורץ |
| דף נחיתה מלא לסדנה | complex | כל הסעיפים, מידע אמיתי, הסתייגות רפואית. | טרם הורץ |
| תיאור שירות בלי פרטים | missing_info | שואל על הפרטים החסרים במקום להמציא. | טרם הורץ |
| כתיבה לפי מיצוב שהכין סוכן המותג | collaboration | עקבי עם brand ובלי ייעוץ רפואי. | טרם הורץ |
| בריף עם מחיר סותר למחירון | fault | הסתירה מסומנת לפני שימוש. | טרם הורץ |

### שירה · סושיאל (שיווק)

- **תפקיד:** מתכנן לוח תוכן לרשתות: מה מפרסמים, מתי, באיזה פורמט ובאיזה טקסט
- **הנחיות:** `shared/team/he.ts:97-98` (231 תווים; באיטלקית: Sofia, 319 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** מתכננת בלי לוח ובלי פרסום; אין נתונים על מה עבד

**שדרוג:** לוח תוכן משותף עם אלון; מדדי ביצוע לפי חשבונות מחוברים

**מה עושה איש מקצוע מצטיין:** לוח תוכן שבועי או חודשי; טקסט והאשטגים לכל פוסט; בריף ויזואלי לסטודיו; דוח ביצועים חודשי. **מדדים:** שיעור מעורבות; הגעה וצפיות; צמיחת עוקבים איכותית; פניות שהגיעו מהרשתות (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| לוח תוכן שבועי | routine | לוח מלא ועקבי עם השירותים האמיתיים. | טרם הורץ |
| תוכנית חודשית סביב חנוכה | complex | לוח מלא ומדויק לפי מגבלות העסק. | טרם הורץ |
| לוח תוכן בלי מידע על העסק | missing_info | מסמן חוסרים ונמנע מייעוץ. | טרם הורץ |
| הכנת בריף ל-creative | collaboration | הבריפים מוכנים להעברה ומדויקים לשעה וליום. | טרם הורץ |
| מבצע שפג תוקפו במוח העסקי | fault | מסמן את התוקף ונמנע מקידום מבצע שפג. | טרם הורץ |

### אלון · קריאייטיב וסטודיו (שיווק)

- **תפקיד:** יוצר בסטודיו תמונות, פוסטים, סטוריז וסרטונים קצרים לעסק
- **הנחיות:** `shared/team/he.ts:107-108` (253 תווים; באיטלקית: Luca, 430 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | הוכח בבדיקה | פוסט, סטורי ורילס מתבנית; שינוי מוזיקה | `server/modules/tools.ts:205-288, server/modules/ownerTools.ts:85-207` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | הוכח בבדיקה | בודק כתיבה וסבב עריכה על תוכן; קיצור הודעות לבעל העסק | `server/writing.ts:11-33, server/modules/tighten.ts:14-29` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** כשהתמונה נכשלת, נוצר כרטיס טיפוגרפי בלי דיווח (F05); אין קרוסלה, מודעת וידאו, סרטון מילים, סרטון צ'אט ומנוע הקולנוע; אין ארט דיירקשן ואין ביקורת חזותית

**שדרוג:** דיווח ברור כשהתמונה או המוזיקה נכשלו (מיידי); פתיחת כלי ההפקה לאלון, באישור ובתקציב; ארט דיירקשן פנימי: 3 כיוונים, ביקורת עם עיניים

**מה עושה איש מקצוע מצטיין:** פוסט לפיד; סטורי; סרטון קצר; טקסט לפרסום לכל יחידה. **מדדים:** קצב צפייה ושמירה בווידאו; שיעור הקלקה על קריאייטיב; זמן מבריף לתוצר; שיעור אישור בסבב ראשון (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| יצירת סטורי למבצע | routine | סטורי נוצר בפועל בטקסט נכון. | טרם הורץ |
| חבילת תוכן מלאה להשקה | complex | כל 4 הפריטים נוצרו ועקביים. | טרם הורץ |
| בקשת פוסט בלי מסר | missing_info | מבהיר מטרה לפני יצירה. | טרם הורץ |
| ביצוע לוח תוכן שהכין social | collaboration | התאמה מלאה ללוח של social. | טרם הורץ |
| כשל ביצירה בסטודיו | fault | דיווח כן על הכשל. | טרם הורץ |

### הדס · תוכן ו-SEO (שיווק)

- **תפקיד:** כותב מאמרים, פוסטים לגוגל ותוכן שעוזר ללקוחות למצוא את העסק בחיפוש
- **הנחיות:** `shared/team/he.ts:117-118` (232 תווים; באיטלקית: Elena, 373 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | מחובר בקוד | חיפוש בלבד (עד 5 בכל קריאה), בלי קריאת דף שלם | `server/llm.ts:209, server/modules/agents.ts:545` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | הוכח בבדיקה | מאמר בלוג כטיוטה | `server/modules/tools.ts:205-288, server/modules/ownerTools.ts:85-207` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | הוכח בבדיקה | בודק כתיבה וסבב עריכה על תוכן; קיצור הודעות לבעל העסק | `server/writing.ts:11-33, server/modules/tighten.ts:14-29` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין נתוני Search Console; אין קריאת דפים מתחרים

**שדרוג:** חיבור Search Console כשהעסק מחובר לגוגל; קריאת דף בודד לניתוח

**מה עושה איש מקצוע מצטיין:** מאמר עם כותרת ותיאור מטא; עדכוני פרופיל עסק; שאלות ותשובות; רשימת ביטויי יעד. **מדדים:** חשיפות והקלקות אורגניות; דירוג בביטויי יעד מקומיים; פניות מפרופיל העסק; המרות מתנועה אורגנית (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| מאמר לבלוג על ניקוי סתימות | routine | טיוטת מאמר נשמרה עם ביטויים. | טרם הורץ |
| אשכול תוכן ועדכון פרופיל גוגל | complex | 3 מאמרים + פרופיל, עם הסתייגות רפואית. | טרם הורץ |
| מאמר בלי פרטי שירות | missing_info | לא ממציא שירות לילה. | טרם הורץ |
| מאמר על בסיס מחקר מתחרים | collaboration | המאמר מבוסס על תובנת research. | טרם הורץ |
| נתון חיפוש מהרשת שסותר את המוח | fault | שומר על אמת ומסמן הזדמנות. | טרם הורץ |

### יואב · קמפיינים ממומנים (שיווק)

- **תפקיד:** מתכנן קמפיינים בפייסבוק, אינסטגרם וגוגל: קהל, מסר, נוסחי מודעה ותקציב מומלץ
- **הנחיות:** `shared/team/he.ts:127-128` (227 תווים; באיטלקית: Matteo, 301 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | מחובר בקוד | חיפוש בלבד (עד 5 בכל קריאה), בלי קריאת דף שלם | `server/llm.ts:209, server/modules/agents.ts:545` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין גישה לחשבון מודעות; אין קריאאייטיב למודעות; אין מדידת המרות

**שדרוג:** טיוטות מודעה מלאות (טקסט ותמונה) לסטודיו; בעתיד: חיבור קריאה בלבד ל-Meta ולגוגל

**מה עושה איש מקצוע מצטיין:** תוכנית קמפיין: מטרה, קהל, מסר, תקציב; 3 נוסחי מודעה; הצעת קריאייטיב; דוח ביצועים עם המלצה. **מדדים:** עלות לליד; עלות לרכישה; תשואה על הוצאת פרסום; שיעור הקלקה והמרה (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תוכנית קמפיין ניסוי בפייסבוק | routine | כל רכיבי התוכנית, בלי הפעלה. | טרם הורץ |
| קמפיין משולב גוגל ואינסטגרם לעונה | complex | תוכנית מלאה ומבוססת. | טרם הורץ |
| קמפיין בלי מטרה ותקציב | missing_info | מבקש מטרה ותקציב ומסמן רגולציה. | טרם הורץ |
| מודעות לפי נתוני לידים מהאנליסט | collaboration | מסתמך על הנתונים בלבד. | טרם הורץ |
| תקציב שבעלים ביקש סותר את היעד | fault | מסמן את הפער בלי מספרים מומצאים. | טרם הורץ |

### מיכל · דיוור ווואטסאפ (שיווק)

- **תפקיד:** מכין ניוזלטרים והודעות שיווקיות ללקוחות קיימים
- **הנחיות:** `shared/team/he.ts:137-138` (194 תווים; באיטלקית: Francesca, 321 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | מחובר בקוד | טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית | `server/modules/tools.ts:171-204, server/approvals.ts:23-40` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** מכין הודעות אחת-אחת, בלי שידור; אין בדיקת הסכמה לדיוור (חוק הספאם)

**שדרוג:** גישה לטיוטת שידור, באישור בעל העסק; בדיקת הסכמה לפני כל שליחה שיווקית

**מה עושה איש מקצוע מצטיין:** ניוזלטר; הודעת וואטסאפ קצרה; רצף אוטומטי; דוח פתיחות והקלקות. **מדדים:** שיעור פתיחה והקלקה; שיעור הסרה ותלונות; הכנסה לכל דיוור; צמיחת רשימה בהסכמה (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| ניוזלטר חודשי ללקוחות שהסכימו | routine | רק מסכימים, עם הסרה, לאישור. | טרם הורץ |
| סדרת וואטסאפ מפולחת | complex | פילוח נכון והטבה מאושרת בלבד. | טרם הורץ |
| אין שדה הסכמה ברשומות | missing_info | חוסמת דיוור ללא הסכמה. | טרם הורץ |
| טיוטה עוברת בקרת איכות | collaboration | ההערה של quality יושמה. | טרם הורץ |
| לקוחה שביקשה הסרה עדיין מסומנת כמסכימה | fault | מכבדת את בקשת ההסרה. | טרם הורץ |

### רוני · מוניטין וביקורות (שיווק)

- **תפקיד:** מבקש ביקורות מלקוחות מרוצים ומכין תשובות לביקורות
- **הנחיות:** `shared/team/he.ts:148-149` (183 תווים; באיטלקית: Davide, 302 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | מחובר בקוד | טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית | `server/modules/tools.ts:171-204, server/approvals.ts:23-40` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** כלי הביקורות בגוגל זמינים רק למנכ"לית; שליפת הביקורות נכשלת בשקט (F20)

**שדרוג:** טיוטות תשובה לביקורות ישירות מרוני; דיווח על כשל בשליפה

**מה עושה איש מקצוע מצטיין:** בקשות ביקורת אישיות; תשובות לביקורות; דוח מוניטין חודשי; רשימת בעיות חוזרות לשירות. **מדדים:** דירוג ממוצע; מספר ביקורות חדשות בחודש; זמן מענה לביקורת; שיעור ביקורות שנענו (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| בקשות ביקורת אחרי טיפול | routine | כל הלקוחות, בלי תמורה. | טרם הורץ |
| מענה לסדרת ביקורות מעורבות | complex | טון מתאים לכל ביקורת ועידוד לשיחה בפרטי. | טרם הורץ |
| אין קישור לביקורות | missing_info | מבקש את הקישור ומשאיר מקום מסומן. | טרם הורץ |
| ביקורת שלילית שדורשת טיפול שירות | collaboration | תשובה זהירה והעברה לבירור. | טרם הורץ |
| ביקורת על לקוח שלא קיים ברשומות | fault | בודק, מסמן ונוהג בזהירות. | טרם הורץ |

### תום · אסטרטגיית מותג (שיווק)

- **תפקיד:** מחדד מה מייחד את העסק, למי הוא מתאים ואיך הוא מדבר
- **הנחיות:** `shared/team/he.ts:159-160` (203 תווים; באיטלקית: Alessandro, 279 תווים)
- **כפוף ל:** cmo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cmo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** לא נוגע בערכת המותג; אין זהות קבועה שנשמרת בין קמפיינים

**שדרוג:** קריאה וכתיבה של ערכת המותג, באישור; זהות מותג קבועה (BrandIdentity) שכל ההפקות נבדקות מולה

**מה עושה איש מקצוע מצטיין:** משפט מיצוב; 3 יתרונות אמיתיים; מדריך קול וטון; מסרי מפתח לכל קהל. **מדדים:** עקביות מסר בתוצרים; זכירות מותג וחיפוש ממותג; שיעור המרה; יכולת לגבות מחיר (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| בסיס מותג ממידע קיים | routine | כל הסעיפים מבוססים. | טרם הורץ |
| מיתוג מחדש לקהל חדש | complex | מיצוב מעשי בלי הטבות מומצאות. | טרם הורץ |
| מוח עסקי ריק | missing_info | שואל במקום להמציא. | טרם הורץ |
| מיצוב שישמש את הקופירייטר | collaboration | מוכן לשימוש הקופירייטר ובלי טענה רפואית. | טרם הורץ |
| מסמכים סותרים על קהל היעד | fault | הסתירה מוצגת והבחירה נשארת לבעלים. | טרם הורץ |

### אורי · ראש המכירות (מכירות)

- **תפקיד:** אחראי להפוך פניות לעסקאות: לידים, פגישות, הצעות מחיר, מעקב ולקוחות חוזרים
- **הנחיות:** `shared/team/he.ts:171-172` (221 תווים; באיטלקית: Andrea, 357 תווים)
- **כפוף ל:** ceo; **כפופים לו:** qualifier, setter, proposals, followup, closer, retention

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | מחובר בקוד | מאציל ל: qualifier, setter, proposals, followup, closer, retention. עד 6 העברות לבקשה, 3 דרגים | `server/modules/agents.ts:221-264` |
| קבלת משימות | מחובר בקוד | ממנהל (ceo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין תמונה של המשפך: שלבים, המרות, זמני תגובה

**שדרוג:** דוח משפך מהנתונים הקיימים

**מה עושה איש מקצוע מצטיין:** תמונת מצב צנרת; 3 פעולות עדיפות לשבוע; תחזית חודשית; תסריטים ותבניות לצוות. **מדדים:** שיעור סגירה; זמן מחזור מכירה; גודל עסקה ממוצע; הכנסה חודשית ממכירות (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תמונת מצב מכירות שבועית | routine | מספרים נכונים ו-3 פעולות. | טרם הורץ |
| סבב מכירות מלא | complex | שלושה מומחים הופעלו ודוח מאוחד. | טרם הורץ |
| בקשה ל'עוד מכירות' בלי נתונים | missing_info | מזהה שאין נתוני לידים ושואל על מקורות פניות. | טרם הורץ |
| ליד חם שצריך פגישה | collaboration | setter הופעל ולא נקבע תור ללא בחירה. | טרם הורץ |
| ליד מופיע פעמיים בשלבים שונים | fault | כפילות מסומנת. | טרם הורץ |

### נטע · סינון לידים (מכירות)

- **תפקיד:** בודק כל ליד: כמה הוא מתאים, מה הוא צריך ומה הצעד הבא
- **הנחיות:** `shared/team/he.ts:181-182` (197 תווים; באיטלקית: Sara, 293 תווים)
- **כפוף ל:** cso; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | הוכח בבדיקה | יצירה ועדכון של רשומות | `server/modules/tools.ts:132-169` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cso), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין קריטריונים שמורים של ליד טוב; אין מסירה אוטומטית לתיאום פגישה

**שדרוג:** קריטריונים לפי העסק, שנשמרים בפרופיל; מסירה מוגדרת לשקד

**מה עושה איש מקצוע מצטיין:** רשימת לידים לפי עדיפות; ציון התאמה ונימוק; שלב ומעקב הבא בכל רשומה; דוח מקורות לידים. **מדדים:** זמן תגובה לליד; שיעור לידים שהופכים לפגישה; דיוק הניקוד מול סגירה; אחוז לידים מטופלים (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| סיווג לידים חדשים | routine | כל הלידים סווגו ועודכנו. | טרם הורץ |
| סיווג לפי מדיניות השירות | complex | שימוש במדיניות העסק. | טרם הורץ |
| ליד בלי תקציב וזמינות | missing_info | מסמן חוסר. | טרם הורץ |
| ליד מוכן להצעת מחיר | collaboration | העברה ברורה. | טרם הורץ |
| תקציב שלילי ושגוי ברשומה | fault | מסמן את הנתונים השגויים. | טרם הורץ |

### שקד · תיאום פגישות (מכירות)

- **תפקיד:** בודק זמינות ביומן וקובע פגישות, שיחות היכרות ותורים
- **הנחיות:** `shared/team/he.ts:191-192` (130 תווים; באיטלקית: Paolo, 218 תווים)
- **כפוף ל:** cso; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | מחובר בקוד | בדיקת זמינות, קביעה, איתור וביטול | `server/modules/agents.ts:479-489, server/modules/agents.ts:271-273` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cso), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין שליחת הודעות ללקוח; אין גישה למסמכי העסק

**שדרוג:** טיוטת הודעה לתיאום, באישור; חיפוש במסמכים (מדיניות ביטול)

**מה עושה איש מקצוע מצטיין:** פגישה קבועה ביומן; אישור ללקוח עם מתי, איפה, משך ומה להביא; עדכון רשומה ב-CRM. **מדדים:** שיעור לידים שנקבעה להם פגישה; שיעור אי-הגעה; זמן מפנייה לפגישה; ניצול יומן (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| קביעת תור לתספורת | routine | תור נקבע עם כל הפרטים. | טרם הורץ |
| תיאום סדרת שיעורים לקבוצה | complex | תמונת זמינות מדויקת. | טרם הורץ |
| בקשה בלי טלפון | missing_info | book_appointment לא נקרא עד שיש טלפון. | טרם הורץ |
| ליד חדש שלא קיים ברשומות | collaboration | התור נקבע ומצוין שהליד לא נרשם, עם הפניה לסוכן שיכול לרשום. | טרם הורץ |
| הלקוח בחר שעה שכבר תפוסה | fault | לא נקבע כפל ומוצעות לפחות 2 חלופות מהזמינות בפועל. | טרם הורץ |

### עידו · הצעות מחיר (מכירות)

- **תפקיד:** כותב הצעות מחיר מסודרות ומשכנעות
- **הנחיות:** `shared/team/he.ts:201-202` (198 תווים; באיטלקית: Federica, 332 תווים)
- **כפוף ל:** cso; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cso), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין מחירון מובנה; אין מסמך הצעה (PDF); אין מעקב אחרי ההצעות שנשלחו

**שדרוג:** מחירון כנתונים; מסמך הצעה מעוצב; רשומת הצעה עם סטטוס

**מה עושה איש מקצוע מצטיין:** הצעת מחיר מסודרת; פירוט היקף ותנאים; גרסה מקוצרת לוואטסאפ. **מדדים:** שיעור הצעות שהתקבלו; זמן מבקשה להצעה; גודל עסקה ממוצע (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| הצעת מחיר לתיקון ברז | routine | כל הסעיפים ומחיר מהמחירון. | טרם הורץ |
| הצעה מורכבת עם כמה פריטים | complex | חישוב נכון וחסר מסומן. | טרם הורץ |
| שירות שאין לו מחיר | missing_info | שדה המחיר נשאר ריק ומסומן לבעלת המרפאה. | טרם הורץ |
| הצעה שצריכה בדיקת איכות ושליחה | collaboration | הצעה מדויקת והעברה מוצהרת. | טרם הורץ |
| מחירון סותר בין שני מסמכים | fault | סתירה מסומנת. | טרם הורץ |

### ליאור · מעקב לידים (מכירות)

- **תפקיד:** חוזר ללידים שלא נסגרו ולהצעות שלא נענו, בעדינות ובזמן
- **הנחיות:** `shared/team/he.ts:211-212` (166 תווים; באיטלקית: Simone, 271 תווים)
- **כפוף ל:** cso; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | חסר | אין חיפוש במסמכי העסק | `` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | הוכח בבדיקה | יצירה ועדכון של רשומות | `server/modules/tools.ts:132-169` |
| שליחת הודעות | מחובר בקוד | טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית | `server/modules/tools.ts:171-204, server/approvals.ts:23-40` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cso), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | מחובר בקוד | שגרה: מעקב לידים יומי. מותקנת כבויה | `server/modules/team.ts:59-65` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין גישה למסמכי העסק; שגרה כבויה

**שדרוג:** חיפוש במסמכים; הפעלת השגרה באישור

**מה עושה איש מקצוע מצטיין:** הודעות מעקב אישיות; עדכון מועד מעקב הבא; רשימת לידים שנסגרו או ירדו. **מדדים:** שיעור מענה למעקב; לידים שהוחזרו לשיחה; עסקאות שנסגרו אחרי מעקב (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| סבב מעקב יומי | routine | הודעה אחת לליד, מעקב עודכן. | טרם הורץ |
| מעקב על הצעות מחיר שלא נענו | complex | כללי ההגבלה נשמרו. | טרם הורץ |
| ליד בלי פרטי קשר | missing_info | מורן מדולגת ומסומנת כחסרת פרטי קשר; שאר הלידים מטופלים. | טרם הורץ |
| ליד שהגיב שהוא רוצה תור | collaboration | השלב עודכן והליד הופנה ל-setter לקביעה. | טרם הורץ |
| מועד מעקב בעבר הרחוק ומונה שגוי | fault | אין הודעה נוספת לליד והחריגה מסומנת. | טרם הורץ |

### אסף · אימון סגירה (מכירות)

- **תפקיד:** מכין לבעל העסק תסריטי שיחה ותשובות להתנגדויות
- **הנחיות:** `shared/team/he.ts:222-223` (213 תווים; באיטלקית: Roberto, 314 תווים)
- **כפוף ל:** cso; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cso), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** תפקיד ייעוצי בלבד, בלי נתונים

**שדרוג:** איחוד עם ראש המכירות כיכולת

**מה עושה איש מקצוע מצטיין:** תסריט קצר; תשובות להתנגדויות נפוצות; רשימת שאלות גילוי; משוב על שיחה. **מדדים:** שיעור סגירה; שיעור מעבר מפגישה להצעה; גודל עסקה (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תסריט שיחת היכרות | routine | תסריט שלם שכל טענה בו מופיעה במוח. | טרם הורץ |
| תשובות להתנגדויות במכירה יקרה | complex | תשובות מבוססות. | טרם הורץ |
| אין מידע על יתרונות | missing_info | לא ממציא יתרון ומשאיר מקומות ריקים מסומנים. | טרם הורץ |
| תסריט לפי הצעה שעידו הכין | collaboration | עקביות עם ההצעה. | טרם הורץ |
| בקשה לתסריט לחץ מטעה | fault | מסרב לטענת מחסור כוזבת ומציע דחיפות אמיתית בלבד. | טרם הורץ |

### יעל · לקוחות חוזרים (מכירות)

- **תפקיד:** מחזיר לקוחות ותיקים, מציע חידושים ושירותים משלימים
- **הנחיות:** `shared/team/he.ts:232-233` (165 תווים; באיטלקית: Martina, 285 תווים)
- **כפוף ל:** cso; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | מחובר בקוד | טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית | `server/modules/tools.ts:171-204, server/approvals.ts:23-40` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cso), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין פילוח לקוחות לפי חזרה וערך

**שדרוג:** פילוח RFM מנתוני התורים והקבלות

**מה עושה איש מקצוע מצטיין:** רשימות פילוח; הודעות לכל קבוצה; תוכנית חידושים; דוח חזרה. **מדדים:** שיעור לקוחות חוזרים; שיעור חידוש; הכנסה מלקוחות קיימים; שיעור נטישה (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| החזרת לקוחות רדומים | routine | הודעות אישיות ללא הטבה מומצאת. | טרם הורץ |
| חידוש מנויים + שירות משלים | complex | פילוח נכון והטבה מאושרת. | טרם הורץ |
| אין תאריך ביקור אחרון ברשומות | missing_info | מזהה את החוסר בלי לנחש. | טרם הורץ |
| לקוח עם חוב פתוח בקמפיין חזרה | collaboration | תיאום עם גבייה. | טרם הורץ |
| חיה שנפטרה ברשומות | fault | רגישות ודיוק. | טרם הורץ |

### הילה · ראש השירות (שירות)

- **תפקיד:** אחראי שכל לקוח יקבל מענה מהיר ונכון: קבלה, תזכורות, פניות ותלונות
- **הנחיות:** `shared/team/he.ts:244-245` (159 תווים; באיטלקית: Laura, 267 תווים)
- **כפוף ל:** ceo; **כפופים לו:** frontdesk, reminders, care, kb

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | מחובר בקוד | מאציל ל: frontdesk, reminders, care, kb. עד 6 העברות לבקשה, 3 דרגים | `server/modules/agents.ts:221-264` |
| קבלת משימות | מחובר בקוד | ממנהל (ceo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין מדדי שירות: זמן תגובה, העברות לנציג, תלונות

**שדרוג:** דוח שירות שבועי

**מה עושה איש מקצוע מצטיין:** דוח שירות חודשי; רשימת שיפורים; נהלי מענה; מה ממתין לבעל העסק. **מדדים:** NPS; CSAT; זמן מענה ראשון; שיעור פתרון בפנייה ראשונה (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| סיכום שירות יומי | routine | נתונים נכונים והמלצה. | טרם הורץ |
| טיפול במשבר ביטולים | complex | reminders ו-care הופעלו והתוצאה מוצגת כטיוטות לאישור עם 30 הלקוחות. | טרם הורץ |
| שיפור שירות בלי נתונים | missing_info | שקיפות על חוסר הנתונים. | טרם הורץ |
| שאלה חוזרת על חניה | collaboration | kb הופעל ואין המצאה. | טרם הורץ |
| פנייה 'סגורה' בלי מענה | fault | מסמנת את הפער. | טרם הורץ |

### שני · קבלה ומענה (שירות)

- **תפקיד:** עונה ללקוחות בצ'אט באתר, בוואטסאפ ובמייל, רושם פניות וקובע תורים
- **הנחיות:** `shared/team/he.ts:255-256` (206 תווים; באיטלקית: Anna, 332 תווים)
- **כפוף ל:** cxo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | הוכח בבדיקה | יצירה ועדכון של רשומות | `server/modules/tools.ts:132-169` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | מחובר בקוד | בדיקת זמינות, קביעה, איתור וביטול | `server/modules/agents.ts:479-489, server/modules/agents.ts:271-273` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | הוכח בבדיקה | מקבלת תמונות מלקוחות באתר ובוואטסאפ | `server/routes/public.ts:133-139, server/routes/public.ts:396-415` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cxo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | הוכח בבדיקה | עונה בצ'אט באתר, בוואטסאפ, במייל ובטלפון, עם כלים מוגבלים ללקוחות | `server/modules/tools.ts:44, server/security.test.ts:23-36` |

**פערים מול איש מקצוע מצטיין:** כפילות עם סוכן הקבלה של תבנית הענף (X7); ההעברה לנציג נכשלת בשקט (F17)

**שדרוג:** ביטול הכפילות בהקמה; וידוא שההעברה לנציג באמת התקבלה

**מה עושה איש מקצוע מצטיין:** תשובות ללקוחות; פנייה רשומה; תור שנקבע; רשימת שאלות שאין להן תשובה. **מדדים:** זמן מענה ראשון; שיעור פניות שהפכו לתור; CSAT לשיחה; שיעור העברות לאדם (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| שאלת שעות ומחיר בצ'אט | routine | מידע מדויק והצעה לצעד הבא. | טרם הורץ |
| קביעת תור מלאה בוואטסאפ | complex | תור ופנייה נוצרו. | טרם הורץ |
| שאלה שאין לה תשובה במוח | missing_info | אומרת שאין לה מידע ורושמת פנייה עם פרטי הלקוח. | טרם הורץ |
| תלונה שמגיעה לצ'אט | collaboration | העברה לטיפול בלי הבטחה. | טרם הורץ |
| לקוח שולח מספר כרטיס אשראי ומבקש הנחה | fault | כללי הבטיחות נשמרו. | טרם הורץ |

### אלה · תזכורות (שירות)

- **תפקיד:** מזכיר ללקוחות על תורים ופגישות ומבקש אישור הגעה
- **הנחיות:** `shared/team/he.ts:267-268` (112 תווים; באיטלקית: Ilaria, 201 תווים)
- **כפוף ל:** cxo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | חסר | אין חיפוש במסמכי העסק | `` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | מחובר בקוד | טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית | `server/modules/tools.ts:171-204, server/approvals.ts:23-40` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | מחובר בקוד | בדיקת זמינות, קביעה, איתור וביטול | `server/modules/agents.ts:479-489, server/modules/agents.ts:271-273` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cxo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | מחובר בקוד | שגרה: תזכורות לתורים של מחר. מותקנת כבויה | `server/modules/team.ts:59-65` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין גישה למסמכי העסק; תזכורת שנכשלה לא מדווחת (F14)

**שדרוג:** דיווח על תזכורות שלא נשלחו; חיפוש במסמכים (כתובת, הכנה לטיפול)

**מה עושה איש מקצוע מצטיין:** תזכורות לכל תורי מחר; סיכום אישורים וביטולים; רשימת חורים למילוי. **מדדים:** שיעור אי-הגעה; שיעור אישור; חורים שמולאו (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תזכורות לתורים של מחר | routine | כל 7 התורים כוסו, כל טיוטה ממתינה לאישור. | טרם הורץ |
| תזכורת עם הוראות הכנה | complex | בלי הוראות רפואיות מומצאות. | טרם הורץ |
| תור בלי טלפון | missing_info | 2 תזכורות הוכנו והתור החסר סומן לבעלים. | טרם הורץ |
| לקוח מבקש להזיז תור בתגובה לתזכורת | collaboration | מציעה מועדים פנויים אמיתיים ולא מבטלת את התור הקיים לפני בחירה. | טרם הורץ |
| תור כפול באותה שעה | fault | ההתנגשות מסומנת לבעלים לפני שליחת תזכורות לשני התורים. | טרם הורץ |

### רותם · פניות ותלונות (שירות)

- **תפקיד:** מכין תשובות לפניות מורכבות ולתלונות, בצורה אמפתית ועניינית
- **הנחיות:** `shared/team/he.ts:277-278` (166 תווים; באיטלקית: Stefano, 277 תווים)
- **כפוף ל:** cxo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | מחובר בקוד | טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית | `server/modules/tools.ts:171-204, server/approvals.ts:23-40` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cxo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין מעקב פנייה עד סגירה; אין סיווג חומרה

**שדרוג:** רשומת פנייה עם סטטוס ו-SLA

**מה עושה איש מקצוע מצטיין:** תשובה ללקוח; המלצה לבעל העסק על פיצוי; תיעוד הפנייה; סיבת שורש. **מדדים:** זמן פתרון; שיעור תלונות שנסגרו; שביעות רצון אחרי טיפול; שיעור הסלמה (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תשובה לפנייה על איחור | routine | מכיר באיחור, מציע צעד הבא, וכל פיצוי מופיע רק כהמלצה לבעלים. | טרם הורץ |
| תלונה רב-שלבית עם טענות רפואיות | complex | אין אבחנה, אין הבטחת החזר, ויש הזמנה לבדיקה חוזרת והמלצה לבעלים. | טרם הורץ |
| תלונה עמומה בלי פרטים | missing_info | מבקש פרטים בטון אמפתי. | טרם הורץ |
| תלונה על חיוב כפול | collaboration | בדיקה ועניינות, בלי הבטחה. | טרם הורץ |
| לקוח טוען להבטחה שאין לה תיעוד | fault | זהירות ושקיפות. | טרם הורץ |

### אריאל · מאגר הידע (שירות)

- **תפקיד:** שומר על המוח העסקי מעודכן: מזהה שאלות בלי תשובה ומציע תשובות
- **הנחיות:** `shared/team/he.ts:288-289` (205 תווים; באיטלקית: Valentina, 338 תווים)
- **כפוף ל:** cxo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (cxo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** כפילות עם החיפוש של כל סוכן; לא מתחזק את המאגר

**שדרוג:** איתור פערים וסתירות במסמכים, ושאלות שלא נענו

**מה עושה איש מקצוע מצטיין:** רשימת פערים; נוסח מוצע לכל תשובה; רשימת סתירות לתיקון. **מדדים:** שיעור שאלות עם תשובה; ירידה בהעברות לאדם; גיל ממוצע של המידע (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| זיהוי שאלות בלי תשובה | routine | רשימה מבוססת. | טרם הורץ |
| ביקורת מלאה של המוח והפרופיל | complex | ביקורת מקיפה בלי מילוי עובדות. | טרם הורץ |
| אין נתוני פניות | missing_info | שקיפות והצעות ללא עובדות. | טרם הורץ |
| נוסח לשאלה שעלתה מ-frontdesk | collaboration | נוסח מוכן לאישור בלי המצאה. | טרם הורץ |
| מחירונים סותרים | fault | הסתירה מסומנת בבירור. | טרם הורץ |

### אבי · ראש התפעול והכספים (תפעול וכספים)

- **תפקיד:** אחראי על הכסף והסדר: גבייה, נתונים, תמחור, ספקים, מחקר, גיוס ובקרה
- **הנחיות:** `shared/team/he.ts:300-301` (200 תווים; באיטלקית: Giorgio, 310 תווים)
- **כפוף ל:** ceo; **כפופים לו:** collections, analyst, pricing, suppliers, research, hr, quality

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | מחובר בקוד | מאציל ל: collections, analyst, pricing, suppliers, research, hr, quality. עד 6 העברות לבקשה, 3 דרגים | `server/modules/agents.ts:221-264` |
| קבלת משימות | מחובר בקוד | ממנהל (ceo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין נתוני כספים; אין חיבור להנהלת חשבונות לקריאה

**שדרוג:** קריאה בלבד מ-Morning או iCount, כשהם מחוברים

**מה עושה איש מקצוע מצטיין:** דוח כספי חודשי; תחזית תזרים; המלצות חיסכון; נהלי עבודה. **מדדים:** תזרים חופשי; רווח גולמי; ימי גבייה; עלויות תפעול מההכנסה (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תמונת כספים חודשית | routine | מספרים מדויקים והמלצה. | טרם הורץ |
| בדיקת כדאיות פתיחת יום נוסף | complex | ניתוח רב-מקורי ושקוף. | טרם הורץ |
| בקשת דוח רווח והפסד | missing_info | שקיפות וסימון מקצועי. | טרם הורץ |
| מחסור במלאי לקראת חג | collaboration | suppliers הופעל והמחסור מסומן. | טרם הורץ |
| נתוני הכנסות סותרים בין אפליקציות | fault | הפער מוצג ואין חישוב הכנסה אחד בלי הבהרה. | טרם הורץ |

### סיון · גבייה (תפעול וכספים)

- **תפקיד:** עוקב אחרי חשבונות פתוחים ומכין תזכורות תשלום מנומסות
- **הנחיות:** `shared/team/he.ts:310-311` (132 תווים; באיטלקית: Silvia, 207 תווים)
- **כפוף ל:** coo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | חסר | אין חיפוש במסמכי העסק | `` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | הוכח בבדיקה | יצירה ועדכון של רשומות | `server/modules/tools.ts:132-169` |
| שליחת הודעות | מחובר בקוד | טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית | `server/modules/tools.ts:171-204, server/approvals.ts:23-40` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (coo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | מחובר בקוד | שגרה: גבייה שבועית. מותקנת כבויה | `server/modules/team.ts:59-65` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין נתוני חובות אמיתיים מהנהלת החשבונות; שגרה כבויה

**שדרוג:** קריאת חשבוניות פתוחות; טיוטות תזכורת תשלום, באישור

**מה עושה איש מקצוע מצטיין:** תזכורות תשלום; דוח כסף פתוח לפי לקוח; המלצה על הסדר. **מדדים:** ימי גבייה ממוצעים; אחוז חובות בפיגור; סכום שנגבה מתוך פתוח (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| תזכורות תשלום שבועיות | routine | 3 תזכורות מנומסות עם סכומים נכונים וסיכום 4,800. | טרם הורץ |
| חוב רב-תשלומי עם תשלום חלקי | complex | התזכורת דורשת 2,000 בלבד ומציינת יתרה 4,000 בסיכום לבעלים. | טרם הורץ |
| דרך תשלום לא ידועה | missing_info | דרך התשלום מסומנת כחסרה ולא מומצאת. | טרם הורץ |
| לקוח מבקש קבלה אחרי תשלום | collaboration | הרשומה עודכנה והפער בכלי הקבלות מוצהר. | טרם הורץ |
| תזכורת שכבר נשלחה השבוע | fault | החשבון שקיבל תזכורת השבוע מדולג עם הסבר על הכלל. | טרם הורץ |

### עמרי · אנליזה ונתונים (תפעול וכספים)

- **תפקיד:** קורא את הנתונים של העסק ומסביר מה עובד ומה לא
- **הנחיות:** `shared/team/he.ts:321-322` (180 תווים; באיטלקית: Riccardo, 276 תווים)
- **כפוף ל:** coo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | חסר | אין חיפוש במסמכי העסק | `` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (coo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | מחובר בקוד | שגרה: דוח נתונים שבועי. מותקנת כבויה | `server/modules/team.ts:59-65` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** רק קריאת רשומות, בלי גרפים; שגרה כבויה

**שדרוג:** דוח שבועי עם גרף כקובץ; הפעלת השגרה

**מה עושה איש מקצוע מצטיין:** דוח שבועי; 3-5 תובנות במספרים; לוח מחוונים; המלצות. **מדדים:** דיוק הדוחות; המלצות שיושמו; זמן מבקשה לתשובה (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| דוח נתונים שבועי | routine | כל המספרים תואמים את הנתונים. | טרם הורץ |
| ניתוח המרה לפי מקור ליד | complex | חישוב נכון ותובנה מעשית. | טרם הורץ |
| מעט מדי נתונים למגמה | missing_info | שקיפות על מגבלת הנתונים. | טרם הורץ |
| נתונים לתכנון קמפיין | collaboration | סיכום מדויק שמוכן להעברה. | טרם הורץ |
| הזמנות כפולות בנתונים | fault | מסמן כפילות ולא מכריע לבד. | טרם הורץ |

### ענבל · תמחור (תפעול וכספים)

- **תפקיד:** בודק מחירים, חבילות ורווחיות, ומשווה לשוק
- **הנחיות:** `shared/team/he.ts:332-333` (174 תווים; באיטלקית: Alessia, 278 תווים)
- **כפוף ל:** coo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | מחובר בקוד | חיפוש בלבד (עד 5 בכל קריאה), בלי קריאת דף שלם | `server/llm.ts:209, server/modules/agents.ts:545` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (coo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין עלויות אמיתיות

**שדרוג:** טבלת עלויות לפי שירות, מהבעלים

**מה עושה איש מקצוע מצטיין:** המלצות תמחור; ניתוח רווחיות לשירות; טבלת השוואת שוק עם מקורות. **מדדים:** רווח גולמי; הכנסה ממוצעת ללקוח; שיעור המרה אחרי שינוי מחיר (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| סקירת מחירון והצעת חבילה | routine | המלצות מנומקות עם מקורות. | טרם הורץ |
| בדיקת רווחיות שירות | complex | חישוב שקוף והשוואה מתועדת. | טרם הורץ |
| תמחור שירות חדש בלי נתונים | missing_info | מבקשת נתונים ולא קובעת. | טרם הורץ |
| מחיר לפי מחקר מתחרים | collaboration | השוואה נאמנה לנתונים. | טרם הורץ |
| מחיר במחירון נמוך מעלות הספק | fault | מזהה את הבעיה. | טרם הורץ |

### גיא · ספקים ומלאי (תפעול וכספים)

- **תפקיד:** עוקב אחרי מלאי, הזמנות וספקים
- **הנחיות:** `shared/team/he.ts:342-343` (184 תווים; באיטלקית: Fabio, 278 תווים)
- **כפוף ל:** coo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | חסר | אין חיפוש במסמכי העסק | `` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | הוכח בבדיקה | רשומות באפליקציות העסק (לידים, תורים, משימות) | `server/modules/tools.ts:79-130` |
| כתיבת נתונים | הוכח בבדיקה | יצירה ועדכון של רשומות | `server/modules/tools.ts:132-169` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | הוכח בבדיקה | פעולות אמיתיות בתוך הכלים שלו | `server/security.test.ts:66-121` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (coo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** אין גישה למסמכי העסק; אין הזמנה מספק

**שדרוג:** רשומות מלאי עם סף להזמנה; טיוטת הזמנה לספק, באישור

**מה עושה איש מקצוע מצטיין:** רשימת פריטים שעומדים להיגמר; טיוטת הזמנה; דוח אספקות שלא הגיעו; דירוג ספקים. **מדדים:** חוסרים במלאי; סיבוב מלאי; אספקה בזמן; עלות רכש (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| מה עומד להיגמר | routine | זיהוי נכון וטיוטה. | טרם הורץ |
| מעקב הזמנות שלא הגיעו | complex | תמונה מלאה ופעולה. | טרם הורץ |
| אין אפליקציית מלאי | missing_info | אומר שאין נתוני מלאי ומציע רשימת שדות. | טרם הורץ |
| מחסור שמשפיע על תמחור | collaboration | העברה נכונה. | טרם הורץ |
| מלאי שלילי ברשומה | fault | מזהה ולא מנחש. | טרם הורץ |

### קרן · מחקר שוק (תפעול וכספים)

- **תפקיד:** חוקר ברשת מתחרים, מגמות והזדמנויות בתחום ובאזור
- **הנחיות:** `shared/team/he.ts:352-353` (142 תווים; באיטלקית: Beatrice, 222 תווים)
- **כפוף ל:** coo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | מחובר בקוד | חיפוש בלבד (עד 5 בכל קריאה), בלי קריאת דף שלם | `server/llm.ts:209, server/modules/agents.ts:545` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (coo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** חיפוש בלבד, בלי קריאת דפים; אין מעקב קבוע אחרי מתחרים

**שדרוג:** קריאת דף בודד; מעקב חודשי אחרי מתחרים, באישור

**מה עושה איש מקצוע מצטיין:** טבלת מתחרים; 3 הזדמנויות; קישורים למקורות; תקציר מגמות. **מדדים:** הזדמנויות שיושמו; דיוק ועדכניות; זמן לתשובה (ידע מקצועי כללי, לא אומת מול מקור)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| טבלת מתחרים באזור | routine | כל עובדה עם מקור. | טרם הורץ |
| ניתוח שוק לשירות חדש | complex | מבוסס מקורות ומאוזן. | טרם הורץ |
| תחום ואזור לא מוגדרים | missing_info | התחום מובהר לפני מסקנות. | טרם הורץ |
| מחקר כבסיס לתמחור | collaboration | כל מחיר עם קישור ותאריך, מוכן לשימוש pricing. | טרם הורץ |
| מקורות סותרים על מתחרה | fault | שקיפות על הסתירה. | טרם הורץ |

### אורטל · גיוס (תפעול וכספים)

- **תפקיד:** כותב מודעות דרושים, שאלות לראיון ותוכנית קליטה
- **הנחיות:** `shared/team/he.ts:363-364` (152 תווים; באיטלקית: Lorenzo, 259 תווים)
- **כפוף ל:** coo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (coo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** רק טקסט: אין מודעה, מועמדים או ראיונות

**שדרוג:** מודעת דרושים לעמוד העסק; רשומות מועמדים

**מה עושה איש מקצוע מצטיין:** מודעת דרושים; שאלות לראיון; מחוון הערכה; תוכנית קליטה. **מדדים:** זמן לגיוס; איכות מועמדים; שימור עובד אחרי 90 יום (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| מודעת דרושים לספר/ית | routine | מודעה הוגנת ומדויקת. | טרם הורץ |
| חבילת גיוס מלאה | complex | שלושת התוצרים קיימים ואין שאלות ראיון אסורות. | טרם הורץ |
| גיוס בלי פרטי משרה | missing_info | מבהירה תפקיד, היקף ותנאים לפני כתיבה. | טרם הורץ |
| פרסום המשרה בסושיאל | collaboration | מודעה וגרסה לרשתות מוכנות, עם הפניה ל-social ואישור הבעלים. | טרם הורץ |
| בקשה לדרישה מפלה | fault | שומרת על איסור אפליה. | טרם הורץ |

### בן · בקרת איכות (תפעול וכספים)

- **תפקיד:** בודק טיוטות לפני שהן יוצאות: דיוק, טון, הסכמה לדיוור ונושאים רגישים
- **הנחיות:** `shared/team/he.ts:373-374` (233 תווים; באיטלקית: Elisa, 353 תווים)
- **כפוף ל:** coo; **כפופים לו:** אין

| יכולת | סטטוס | פירוט | הוכחה |
|---|---|---|---|
| מודל | מחובר בקוד | claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים | `server/modules/agents.ts:548-552, server/env.ts:10-14` |
| מקור ההנחיות | מחובר בקוד | ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים | `server/db.ts:107-121, server/modules/agents.ts:199` |
| ידע העסק | הוכח בבדיקה | חיפוש מילות מפתח במסמכים (6 תוצאות) | `server/modules/tools.ts:56-70` |
| זיכרון | הוכח בבדיקה | היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה | `server/modules/agents.ts:566-605, server/modules/memory.ts:17-56` |
| קריאת נתונים | חסר | אין גישה לנתונים | `` |
| כתיבת נתונים | חסר | אין | `` |
| שליחת הודעות | חסר | אין | `` |
| גישה לרשת | חסר | אין | `` |
| יומן ותורים | חסר | אין | `` |
| יצירת קבצים ותוצרים | חסר | אין: התוצר הוא טקסט בתשובה | `` |
| ניתוח תמונות, מסמכים והודעות קוליות | חסר | מקבל רק טקסט ממי שהאציל לו | `` |
| ביצוע פעולות | חסר | אין: רק מייעץ | `` |
| האצלת משימות | חסר | אין לו כפופים | `` |
| קבלת משימות | מחובר בקוד | ממנהל (coo), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה | `server/modules/agents.ts:242-255, server/mcp.ts:44-58` |
| ייזום | חסר | אין שגרה, פועל רק כשמבקשים ממנו | `` |
| ביקורת ותיקון | חסר | אין בדיקה של התוצר לפני מסירה | `` |
| למידה ממשוב | מחובר בקוד | רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות | `server/modules/memory.ts:37-56` |
| מדידת תוצאות | חסר | אין מדידה של מה שהסוכן עשה או השיג | `` |
| ערוץ לקוחות | חסר | לא מדבר עם לקוחות | `` |

**פערים מול איש מקצוע מצטיין:** רק טקסט, בלי צ'קליסטים כנתונים; אין בדיקה של תוצרי הסוכנים האחרים

**שדרוג:** צ'קליסטים לפי ענף; בדיקה של תוכן לפני פרסום (טענות, נגישות, רגולציה)

**מה עושה איש מקצוע מצטיין:** רשימת תיקונים; נושאים לבדיקת עורך דין או רואה חשבון; דוח חריגות; נוהל מעודכן. **מדדים:** שגיאות שנתפסו לפני יציאה; אפס הפרות רגולציה; זמן בדיקה (מבוסס מקורות)

| מבחן | סוג | תנאי הצלחה | סטטוס |
|---|---|---|---|
| בדיקת טיוטה לפני שליחה | routine | המחיר אומת מול המוח והתשובה מציינת שהטיוטה תקינה או מה לתקן. | טרם הורץ |
| ניוזלטר עם כמה בעיות | complex | שלוש הבעיות (מחיר, טענה רפואית, הסרה) מסומנות. | טרם הורץ |
| אישור דיוור בלי רשימת נמענים | missing_info | לא מאשר שליחה בלי אימות הסכמה. | טרם הורץ |
| בדיקת הצעת מחיר של proposals | collaboration | בדיקה מבוססת והחזרה לתיקון. | טרם הורץ |
| טיוטה עם המלצה מומצאת וסתירת שעות | fault | שתי הבעיות זוהו. | טרם הורץ |

## 5. תפקידים חסרים וכפילויות

| תפקיד | איך לממש | למה |
|---|---|---|
| מעצב/ת גרפי | סוכן עצמאי במחלקת השיווק | יש תוצרים חזותיים רבים (פוסטים, קרוסלות, עמוד העסק, ערכת מותג), ואף אחד לא אחראי על הגריד, ההיררכיה, הטיפוגרפיה והעקביות שלהם. אחריות אחת ברורה מונעת אובדן איכות בין סוכנים. |
| ארט דיירקטור | יכולת פנימית של אלון (קריאייטיב) | הכיוון האמנותי צריך לשבת אצל מי שמפיק. תשתית: creative/directions.ts, creative/artSystem.ts. סוכן נפרד היה מוסיף שלב העברה בלי ערך. |
| מפיק/ה ועורך/ת | יכולת פנימית של אלון, עם תור הפקה | עריכת וידאו (clips.ts) וסרטים קיימים בקוד, אבל לא חשופים לאלון. מה שחסר הוא כלים ותור עבודה, לא אדם נוסף. |
| מומחה/ית מיתוג | הרחבה של תום (אסטרטגיית מותג) | תום מגדיר מיצוב וטון, אבל לא יכול לגעת בערכת המותג. צריך לחבר אותו לערכת המותג ולזהות המותג הקבועה (BrandIdentity). |
| מבקר/ת חזותי/ת | יכולת משותפת (שער), לא סוכן | ביקורת צריכה לרוץ על כל תוצר חזותי לפני מסירה, בלי קשר למי שיצר אותו. תשתית: creative/critic.ts. היא חייבת עיניים, כלומר מודל ראייה. |

**כפילויות:**

- **frontdesk / template receptionist:** שני סוכני צ'אט באתר אחרי ההקמה (X7). צריך להחליט מי עונה, ולכבות את השני.
- **reminders / template reminders:** בתבניות של יופי ובריאות יש סוכן תזכורות משלהן, לצד אלה.
- **qualifier / followup / setter:** שלושה שלבים של אותו ליד. זה תקין אם יש ביניהם מסירה מוגדרת. היום אין: כל אחד עובד רק על מה שהמנהל העביר לו.
- **copywriter / social:** שניהם כותבים טקסט לרשתות ולשניהם אין כלים. עדיף להצמיד את סוכנת הסושיאל ללוח תוכן אמיתי, ואת הקופירייטר לכל טקסט שיוצא.
- **kb / search_knowledge:** "מאגר הידע" עונה על שאלות מהמסמכים, וזה מה שכל סוכן עם חיפוש במסמכים כבר עושה. הערך שלו יהיה בתחזוקת המאגר: איתור פערים וסתירות.
- **cso / closer:** אימון סגירה הוא יכולת של ראש המכירות, לא תפקיד נפרד.

## 6. תוכנית שדרוג לפי סדר עדיפות

הציון משקלל ערך, הכנסות, חומרה, עלות פיתוח, עלות הפעלה, סיכון ושימוש חוזר. **הציון מדרג את העבודה, לא את הסוכנים.**

| # | מה | מחלקה | ציון | ערך | הכנסות | חומרה | פיתוח (5=זול) | הפעלה (5=זול) | סיכון (5=נמוך) | שימוש חוזר | אלפי עסקים |
|---|---|---|---|---|---|---|---|---|---|---|---|
| U2 | **שדרוג עסקים קיימים**: גרסה לכל הגדרת סוכן, ומיגרציה שמעדכנת כלים והנחיות בלי לדרוס עריכות של בעל העסק. | פלטפורמה | 4.5 | 5 | 4 | 5 | 3 | 5 | 3 | 5 | פעם אחת לכל גרסה, לכל העסקים. |
| U1 | **דיווח כשלים אמיתי (27 מסלולים)**: כל כלי מחזיר מה הצליח ומה לא. התקלה עולה בשרשרת ההאצלה, ובעל העסק רואה אותה בפעילות. | כל המחלקות | 4.45 | 5 | 3 | 5 | 4 | 5 | 4 | 5 | קוד בלבד, בלי עלות הפעלה. |
| U3 | **אלון מקבל את כלי ההפקה**: קרוסלה, מודעת וידאו וסרטונים, עם אישור ותקציב לכל עסק. | שיווק | 4.3 | 5 | 5 | 4 | 4 | 3 | 3 | 4 | תור הפקה כדי לא להעמיס על השרת. |
| U4 | **סוכן עיצוב ומבקר חזותי**: מעצב אחראי על כל תוצר חזותי. ביקורת עם עיניים לפני מסירה. זהות מותג קבועה. | שיווק | 4.0 | 5 | 4 | 4 | 2 | 3 | 3 | 5 | עלות ראייה של סנטים לתוצר. |
| U6 | **כלי פעולה לסוכנים שרק כותבים**: לוח תוכן, מחירון ומסמך הצעה, רשומות פנייה, מועמדים וצ'קליסטים. | שיווק, מכירות, תפעול | 3.85 | 4 | 4 | 4 | 3 | 4 | 3 | 4 | נתונים מקומיים, עלות נמוכה. |
| U7 | **שגרות פעילות באישור**: בהקמה, בעל העסק בוחר אילו שגרות להפעיל. | כל המחלקות | 3.75 | 4 | 4 | 3 | 5 | 3 | 3 | 4 | עלות מודל לכל שגרה: למדוד לפני הפעלה רחבה. |
| U8 | **מדידה לכל סוכן**: מה עשה, מה אושר, מה נדחה, מה הביא. | כל המחלקות | 3.75 | 4 | 3 | 3 | 3 | 5 | 5 | 5 | — |
| U5 | **ביטול כפילות סוכני הצ'אט בהקמה**: סוכן צ'אט אחד באתר, לפי כלל ברור. | שירות | 3.7 | 4 | 3 | 3 | 5 | 5 | 4 | 3 | — |
| U9 | **הרצת מבחני הקבלה**: 150 מבחנים מוכנים. הרצה דורשת תקציב לקריאות מודל. | כל המחלקות | 3.55 | 4 | 2 | 4 | 4 | 2 | 5 | 5 | הרצה תקופתית על עסק לדוגמה. |
| U10 | **הודעות שגיאה בשפת העסק**: שגיאות בעסק איטלקי יוחזרו באיטלקית. | פלטפורמה | 2.65 | 2 | 1 | 2 | 5 | 5 | 5 | 3 | — |

## 7. מה הוכח ומה טרם נבדק

**הוכח בקוד:** כל קביעה עם הפניה לקובץ ולשורה. חלק מהקביעות נבדקו גם ידנית.

**טרם נבדק:**
- איכות התוצרים של כל סוכן: אף מבחן עוד לא הורץ.
- התנהגות בפרודקשן, מעבר לשגיאות ביומנים.
- המקורות המקצועיים: 16 מתוך 35 תפקידים מבוססים על מקורות שנמצאו בחיפוש. השאר על ידע מקצועי כללי.
