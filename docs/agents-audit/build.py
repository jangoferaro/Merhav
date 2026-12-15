# -*- coding: utf-8 -*-
"""Builds AUDIT.md and dashboard.html from raw/*.json and synthesis.py. Run: python3 docs/agents-audit/build.py"""
import json, os, html
HERE = os.path.dirname(os.path.abspath(__file__))
import sys; sys.path.insert(0, HERE)
from synthesis import CROSS, ROLES, DUPLICATES, AGENTS, PLAN, score

raw = lambda n: json.load(open(os.path.join(HERE, "raw", n), encoding="utf-8"))
org, rt, fails, exc = raw("org.json"), raw("runtime.json"), raw("failures.json"), raw("excellence.json")
tests_path = os.path.join(HERE, "raw", "tests.json")
tests = json.load(open(tests_path, encoding="utf-8"))["tests"] if os.path.exists(tests_path) else []

DEPT = {"ceo": "הנהלה", "marketing": "שיווק", "sales": "מכירות", "service": "שירות", "operations": "תפעול וכספים"}
TOOLS_HE = {"knowledge": "חיפוש במסמכי העסק", "read_data": "קריאת נתונים", "write_data": "כתיבת נתונים", "messaging": "טיוטות הודעות ללקוחות",
            "web_search": "חיפוש ברשת", "booking": "יומן ותורים", "approvals": "אישורים (וקבלות וביקורות כשבעל העסק מבקש)",
            "invoices": "קבלות וחשבוניות", "blog": "מאמרי בלוג", "studio": "סטודיו: פוסט, סטורי, רילס"}
TOOL_FNS = {t["key"]: t["functions"] for t in rt["tools"]}
TOOL_EV = {t["key"]: t["evidence"] for t in rt["tools"]}
STATUS_HE = {"tested": "הוכח בבדיקה", "wired": "מחובר בקוד", "defined": "מוגדר בלבד", "none": "חסר"}

he = [a for a in org["agents"] if a["market"] == "he"]
it = {a["key"]: a for a in org["agents"] if a["market"] == "it"}
reports = {a["key"]: [b["key"] for b in he if b["reportsTo"] == a["key"]] for a in he}
ex = {r["key"]: r for r in exc["roles"]}
fails_by_tool = {}
for f in fails["findings"]:
    for k in ["studio", "messaging", "approvals", "booking", "blog", "knowledge", "web_search", "invoices"]:
        if k in f["tool_key"]:
            fails_by_tool.setdefault(k, []).append(f)


def caps(a):
    t, k = set(a["tools"]), a["key"]
    c = []
    add = lambda name, st, detail, ev: c.append({"name": name, "status": st, "detail": detail, "evidence": ev})
    add("מודל", "wired", "claude-opus-5-5 לצוות ולבעל העסק; מודל הלקוחות בערוצי לקוחות; מאמץ בינוני; עד 12 סבבי כלים", ["server/modules/agents.ts:548-552", "server/env.ts:10-14", "server/llm.ts:213-218"])
    add("מקור ההנחיות", "wired", "ההנחיות והכלים נשמרו בבסיס הנתונים בהתקנה. שינוי בקוד לא מגיע לעסקים קיימים", ["server/db.ts:107-121", "server/modules/agents.ts:199"])
    add("ידע העסק", "tested" if "knowledge" in t else "none", "חיפוש מילות מפתח במסמכים (6 תוצאות)" if "knowledge" in t else "אין חיפוש במסמכי העסק", ["server/modules/tools.ts:56-70"] if "knowledge" in t else [])
    add("זיכרון", "tested", "היסטוריית שיחה (120 הודעות לצוות) והעדפות בעל העסק. כשמשימה מואצלת, הסוכן מתחיל בלי היסטוריה", ["server/modules/agents.ts:566-605", "server/modules/memory.ts:17-56", "server/modules/agents.ts:244"])
    rd = bool(t & {"read_data", "write_data"})
    add("קריאת נתונים", "tested" if rd else "none", "רשומות באפליקציות העסק (לידים, תורים, משימות)" if rd else "אין גישה לנתונים", ["server/modules/tools.ts:79-130"] if rd else [])
    add("כתיבת נתונים", "tested" if "write_data" in t else "none", "יצירה ועדכון של רשומות" if "write_data" in t else "אין", ["server/modules/tools.ts:132-169"] if "write_data" in t else [])
    add("שליחת הודעות", "wired" if "messaging" in t else "none", "טיוטה לתיבת היוצא; יוצאת אחרי אישור בעל העסק, או מיד כשהוגדר שליחה אוטומטית" if "messaging" in t else "אין", TOOL_EV.get("messaging", []) if "messaging" in t else [])
    add("גישה לרשת", "wired" if "web_search" in t else "none", "חיפוש בלבד (עד 5 בכל קריאה), בלי קריאת דף שלם" if "web_search" in t else "אין", ["server/llm.ts:209", "server/modules/agents.ts:545"] if "web_search" in t else [])
    add("יומן ותורים", "wired" if "booking" in t else "none", "בדיקת זמינות, קביעה, איתור וביטול" if "booking" in t else "אין", TOOL_EV.get("booking", []) if "booking" in t else [])
    prod = []
    if "studio" in t: prod.append("פוסט, סטורי ורילס מתבנית; שינוי מוזיקה")
    if "blog" in t: prod.append("מאמר בלוג כטיוטה")
    if k == "ceo": prod.append("קרוסלה, מודעת וידאו, סרטון צ'אט, סרטון מילים, שידור ללקוחות, דומיין, ג'ימייל: רק כשבעל העסק מדבר איתה ישירות")
    add("יצירת קבצים ותוצרים", "tested" if prod else "none", "; ".join(prod) or "אין: התוצר הוא טקסט בתשובה", ["server/modules/tools.ts:205-288", "server/modules/ownerTools.ts:85-207", "server/modules/agents.ts:438-477"] if prod else [])
    front = k in ("ceo", "frontdesk")
    add("ניתוח תמונות, מסמכים והודעות קוליות", "tested" if front else "none",
        ("מקבלת תמונות, קבצי PDF והודעות קוליות מבעל העסק" if k == "ceo" else "מקבלת תמונות מלקוחות באתר ובוואטסאפ") if front else "מקבל רק טקסט ממי שהאציל לו",
        ["server/routes/public.ts:133-139", "server/routes/public.ts:396-415"] if front else [])
    add("ביצוע פעולות", "tested" if (t & {"write_data", "booking", "messaging", "approvals", "studio", "blog"}) else "none",
        "פעולות אמיתיות בתוך הכלים שלו" if (t & {"write_data", "booking", "messaging", "approvals", "studio", "blog"}) else "אין: רק מייעץ", ["server/security.test.ts:66-121"] if (t & {"write_data", "booking", "messaging", "approvals"}) else [])
    add("האצלת משימות", "wired" if reports[k] else "none", ("מאציל ל: " + ", ".join(reports[k]) + ". עד 6 העברות לבקשה, 3 דרגים") if reports[k] else "אין לו כפופים", ["server/modules/agents.ts:221-264"] if reports[k] else [])
    add("קבלת משימות", "wired" if a["reportsTo"] else "none", ("ממנהל (" + a["reportsTo"] + "), מצ'אט ישיר בלוח הבקרה, מ-MCP או משגרה") if a["reportsTo"] else "מקבלת ישירות מבעל העסק", ["server/modules/agents.ts:242-255", "server/mcp.ts:44-58"])
    add("ייזום", "wired" if a["routines"] else "none", ("שגרה: " + ", ".join(r["name"] for r in a["routines"]) + ". מותקנת כבויה") if a["routines"] else "אין שגרה, פועל רק כשמבקשים ממנו", ["server/modules/team.ts:59-65"] if a["routines"] else [])
    rev = bool(t & {"studio", "blog"}) or k == "ceo"
    add("ביקורת ותיקון", "tested" if rev else "none", "בודק כתיבה וסבב עריכה על תוכן; קיצור הודעות לבעל העסק" if rev else "אין בדיקה של התוצר לפני מסירה", ["server/writing.ts:11-33", "server/modules/tighten.ts:14-29"] if rev else [])
    add("למידה ממשוב", "wired", "רק העדפות שבעל העסק אומר במפורש. אין למידה מאישורים, מדחיות או מתוצאות", ["server/modules/memory.ts:37-56"])
    add("מדידת תוצאות", "tested" if k == "ceo" else "none", "תמונת מצב של העסק: פניות, תורים, זמן שנחסך" if k == "ceo" else "אין מדידה של מה שהסוכן עשה או השיג", ["server/modules/ownerTools.ts:14-42"] if k == "ceo" else [])
    add("ערוץ לקוחות", "tested" if a.get("frontDesk") else "none", "עונה בצ'אט באתר, בוואטסאפ, במייל ובטלפון, עם כלים מוגבלים ללקוחות" if a.get("frontDesk") else "לא מדבר עם לקוחות", ["server/modules/tools.ts:44", "server/security.test.ts:23-36"] if a.get("frontDesk") else [])
    return c


def tool_rows(a):
    out = []
    for key in a["tools"]:
        out.append({"key": key, "he": TOOLS_HE.get(key, key), "functions": TOOL_FNS.get(key, []), "evidence": TOOL_EV.get(key, [])[:3],
                    "failures": [f["id"] for f in fails_by_tool.get(key, [])]})
    if a["key"] == "ceo":
        out.append({"key": "owner", "he": "כלי בעל העסק (רק בשיחה ישירה איתו)", "functions": [o["name"] for o in rt["owner_tools"]], "evidence": ["server/modules/agents.ts:438-477"],
                    "failures": ["F01", "F02", "F03", "F11", "F12", "F18"]})
    return out


agents = []
for a in he:
    k = a["key"]
    e = ex.get(k, {})
    agents.append({
        "key": k, "person": a["person"], "role": a["role"], "dept": a["department"], "deptHe": DEPT[a["department"]], "reportsTo": a["reportsTo"],
        "reports": reports[k], "description": a["description"], "instructionsRef": a["instructions_ref"], "instructionsChars": a["instructions_chars"],
        "itPerson": it.get(k, {}).get("person"), "itChars": it.get(k, {}).get("instructions_chars"), "toolKeys": a["tools"],
        "tools": tool_rows(a), "caps": caps(a), "gaps": AGENTS[k]["gaps"], "upgrades": AGENTS[k]["up"],
        "excellence": {f: e.get(f, []) for f in ["expertise", "knowledge", "methods", "tools", "deliverables", "sources_of_info", "quality_control", "initiative", "kpis", "authority_limits"]},
        "references": e.get("references", []), "verified": e.get("verified_sources", False),
        "tests": [x for x in tests if x["agent"] == k],
    })

plan = sorted([dict(p, score=score(p)) for p in PLAN], key=lambda p: -p["score"])
DATA = {
    "agents": agents, "cross": CROSS, "roles": ROLES, "missing": exc.get("missing_roles", []), "dups": DUPLICATES, "plan": plan,
    "failures": fails["findings"], "creativeTrace": fails["creative_image_failure"], "org": {k: org[k] for k in ["gap_30_32", "setup", "existing_vs_new", "model", "he_it_differences"]},
    "personas": org["extra_personas"], "templates": [{"id": t["id"], "agents": [x["name"] for x in t["agent_effects"].get("agents", [])], "total": t["agent_effects"].get("total_agents_if_installed_during_onboarding")} for t in org["templates"]],
    "mayaAlon": rt["maya_vs_alon"], "channels": rt["channels"], "testsCount": len(tests),
}

# ---------- phase 7B: the 27 fixes, with the real proof runs ----------
import re
sys.path.insert(0, os.path.join(HERE, "7b"))
from fixes import FIXES, EXAMPLES, WAS
ROOT = os.path.dirname(os.path.dirname(HERE))
he_src = open(os.path.join(ROOT, "shared", "i18n", "he.ts"), encoding="utf-8").read()
def he_text(key):
    m = re.search(r'^\s*"' + re.escape(key) + r'":\s*"((?:[^"\\]|\\.)*)"', he_src, re.M)
    return json.loads('"' + m.group(1) + '"') if m else ""
def proof(fid, phase):
    p = os.path.join(HERE, "7b", "proof", f"{fid}-{phase}.txt")
    if not os.path.exists(p): return ""
    t = open(p, encoding="utf-8").read()
    if phase == "before":
        lines = [l.strip() for l in t.splitlines() if "AssertionError" in l or re.search(r"\bError:", l)]
        return lines[0][:220] if lines else ""
    m = re.findall(r"Tests\s+(.*)", t)
    return m[-1].strip() if m else ""
SEV = {f["id"]: f for f in fails["findings"]}
fixes7b = []
for fid, (test, fix, limits, ext) in FIXES.items():
    src = test.split(" ")[0]
    fixes7b.append({"id": fid, "severity": SEV[fid]["severity"], "original": WAS[fid], "fix": fix, "test": f"server/silent7b/{src}.test.ts" + (f" (+{test.split('+',1)[1].strip()})" if "+" in test else ""),
                    "before": proof(src, "before"), "after": proof(src, "after"), "limits": limits, "external": ext, "deployed": False})
DATA_7B = {"fixes": fixes7b, "examples": [{"kind": k, "key": key, "text": he_text(key)} for k, key in EXAMPLES]}

# ---------- dashboard ----------
tpl = open(os.path.join(HERE, "dashboard.template.html"), encoding="utf-8").read()
DATA["phase7b"] = DATA_7B

# 7C: agent versions. Demo data from scripts/upgrade-demo.ts (demo businesses, demo v2), load and test results.
p7c = os.path.join(HERE, "7c")
if os.path.exists(os.path.join(p7c, "demo.json")):
    DATA["phase7c"] = {
        "demo": json.load(open(os.path.join(p7c, "demo.json"), encoding="utf-8")),
        "load": json.load(open(os.path.join(p7c, "load.json"), encoding="utf-8")),
        "tests": json.load(open(os.path.join(p7c, "tests.json"), encoding="utf-8")),
    }
p7d2 = os.path.join(HERE, "7d2", "data.json")
if os.path.exists(p7d2):
    DATA["phase7d2"] = json.load(open(p7d2, encoding="utf-8"))
p7d4 = os.path.join(HERE, "7d4", "data.json")
if os.path.exists(p7d4):
    DATA["phase7d4"] = json.load(open(p7d4, encoding="utf-8"))
# 7D.12: agents acceptance, one evidence row per promise and case (7d12/agents/build_matrix.py).
p7d12 = os.path.join(HERE, "7d12", "agents", "matrix.json")
if os.path.exists(p7d12):
    DATA["phase7d12agents"] = json.load(open(p7d12, encoding="utf-8"))
open(os.path.join(HERE, "dashboard.html"), "w", encoding="utf-8").write(tpl.replace("/*DATA*/null", json.dumps(DATA, ensure_ascii=False)))

# ---------- markdown ----------
L = []
w = L.append
cell = lambda s: str(s).replace("|", "\\|").replace("\n", " ")
w("# שלב 7A: אבחון יכולות הסוכנים\n")
w("**14.12.2026.** אבחון בקריאה בלבד. לא שונו התנהגות, הרשאות או נתונים, ולא הייתה אף קריאה בתשלום.\n")
w("**איך לקרוא את הסטטוסים:**")
w("- **הוכח בבדיקה:** יש בדיקה אוטומטית בקוד שמפעילה את היכולת.")
w("- **מחובר בקוד:** יש מסלול ריצה, אבל אין בדיקה.")
w("- **מוגדר בלבד:** מופיע בהנחיות, ואין קוד שמבצע אותו.")
w("- **חסר:** אין.")
w("\n**אין כאן ציוני איכות.** 150 מבחני הקבלה מוכנים, ואף אחד מהם עוד לא הורץ.\n")
w("לוח בקרה אינטראקטיבי: `docs/agents-audit/dashboard.html`. החומר הגולמי עם הפניות לקוד: `docs/agents-audit/raw/`.\n")
w("## 1. מיפוי ארגוני\n")
w("- **30 סוכנים** בכל שוק: מנכ\"לית, 4 ראשי מחלקות ו-25 מומחים (`shared/team/he.ts`, `shared/team/it.ts`).")
w("- **ההבדלים בין השווקים:** אותם מפתחות, כלים ושגרות בשני השווקים. ההבדלים הם רק בשמות, באורך ההנחיות (באיטלקית ארוכות ב-57%) ובכללים המשותפים (4 בעברית, 6 באיטלקית).")
w("- **30 מול 32:** " + cell(org["gap_30_32"]))
w("- **בהקמת עסק:** " + cell(org["setup"]))
w("- **עסקים קיימים מול חדשים:** " + cell(org["existing_vs_new"]))
w("- **מודל:** " + cell(org["model"]) + "\n")
w("**דמויות נוספות שאינן סוכנים נפרדים:**\n")
for p in org["extra_personas"]:
    w(f"- **{p['name']}:** {cell(p['what'])}")
w("\n**תבניות ענף:**\n")
w("| תבנית | סוכנים שמתווספים | סה\"כ אחרי הקמה |\n|---|---|---|")
for t in DATA["templates"]:
    w(f"| {t['id']} | {cell(', '.join(t['agents']))} | {t['total']} |")
w("\n## 2. ממצאים רוחביים\n")
for x in CROSS:
    w(f"**{x['id']}. {x['title']}** (חומרה: {x['severity']})")
    w(f"- {x['detail']}")
    w(f"- הוכחה: `{', '.join(x['evidence'])}`\n")
w("## 3. מחלקת השיווק: הבדיקה המיוחדת\n")
w("**למה לאלון אין את כלי ההפקה:** " + cell(rt["maya_vs_alon"]) + "\n")
w("**כשל יצירת התמונה:**")
for s in fails["creative_image_failure"]["trace"]:
    w(f"- `{s['evidence']}`: {cell(s['step'])}. {cell(s.get('note', ''))}")
w(f"\n- **מה הסוכן רואה:** {cell(fails['creative_image_failure']['agent_sees'])}")
w(f"- **מה בעל העסק רואה:** {cell(fails['creative_image_failure']['owner_sees'])}")
w(f"- **מסקנה:** {cell(fails['creative_image_failure']['verdict'])}\n")
w("**כל מסלולי הכשל, בכל המחלקות:**\n")
w("| # | חומרה | כלי | מה נכשל | מה מדווח | הוכחה |\n|---|---|---|---|---|---|")
for f in fails["findings"]:
    w(f"| {f['id']} | {f['severity']} | {cell(f['tool_key'])} | {cell(f['what_fails'])} | {cell(f['what_is_reported'])} | `{cell(', '.join(f['evidence'][:3]))}` |")
w("\n## 4. כל סוכן: יכולות, פערים, מצוינות, מבחנים ושדרוג\n")
for g in agents:
    w(f"### {g['person']} · {g['role']} ({g['deptHe']})\n")
    w(f"- **תפקיד:** {g['description']}")
    w(f"- **הנחיות:** `{g['instructionsRef']}` ({g['instructionsChars']} תווים; באיטלקית: {g['itPerson']}, {g['itChars']} תווים)")
    w(f"- **כפוף ל:** {g['reportsTo'] or 'בעל העסק'}; **כפופים לו:** {', '.join(g['reports']) or 'אין'}\n")
    w("| יכולת | סטטוס | פירוט | הוכחה |\n|---|---|---|---|")
    for c in g["caps"]:
        w(f"| {c['name']} | {STATUS_HE[c['status']]} | {cell(c['detail'])} | `{cell(', '.join(c['evidence'][:2]))}` |")
    w("\n**פערים מול איש מקצוע מצטיין:** " + "; ".join(g["gaps"]))
    w("\n**שדרוג:** " + "; ".join(g["upgrades"]))
    e = g["excellence"]
    w("\n**מה עושה איש מקצוע מצטיין:** " + "; ".join(e["deliverables"][:4]) + ". **מדדים:** " + "; ".join(e["kpis"][:4]) + (" (מבוסס מקורות)" if g["verified"] else " (ידע מקצועי כללי, לא אומת מול מקור)"))
    if g["tests"]:
        w("\n| מבחן | סוג | תנאי הצלחה | סטטוס |\n|---|---|---|---|")
        for t in g["tests"]:
            w(f"| {cell(t['title'])} | {t['type']} | {cell(t['pass'])} | טרם הורץ |")
    w("")
w("## 5. תפקידים חסרים וכפילויות\n")
w("| תפקיד | איך לממש | למה |\n|---|---|---|")
for r in ROLES:
    w(f"| {r['title']} | {r['form']} | {cell(r['why'])} |")
w("\n**כפילויות:**\n")
for d in DUPLICATES:
    w(f"- **{' / '.join(d['agents'])}:** {d['note']}")
w("\n## 6. תוכנית שדרוג לפי סדר עדיפות\n")
w("הציון משקלל ערך, הכנסות, חומרה, עלות פיתוח, עלות הפעלה, סיכון ושימוש חוזר. **הציון מדרג את העבודה, לא את הסוכנים.**\n")
w("| # | מה | מחלקה | ציון | ערך | הכנסות | חומרה | פיתוח (5=זול) | הפעלה (5=זול) | סיכון (5=נמוך) | שימוש חוזר | אלפי עסקים |\n|---|---|---|---|---|---|---|---|---|---|---|---|")
for p in plan:
    w(f"| {p['id']} | **{p['title']}**: {cell(p['what'])} | {p['dept']} | {p['score']} | {p['value']} | {p['revenue']} | {p['severity']} | {p['dev']} | {p['run']} | {p['risk']} | {p['reuse']} | {cell(p['scale'])} |")
w("\n## 7. מה הוכח ומה טרם נבדק\n")
w("**הוכח בקוד:** כל קביעה עם הפניה לקובץ ולשורה. חלק מהקביעות נבדקו גם ידנית.\n")
w("**טרם נבדק:**")
w("- איכות התוצרים של כל סוכן: אף מבחן עוד לא הורץ.")
w("- התנהגות בפרודקשן, מעבר לשגיאות ביומנים.")
w("- המקורות המקצועיים: 16 מתוך 35 תפקידים מבוססים על מקורות שנמצאו בחיפוש. השאר על ידע מקצועי כללי.")
open(os.path.join(HERE, "AUDIT.md"), "w", encoding="utf-8").write("\n".join(L) + "\n")
print("agents", len(agents), "tests", len(tests), "plan", len(plan))
