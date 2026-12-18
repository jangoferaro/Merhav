"""7D.14-T4: builds docs/agents-audit/7d14/T4/AGENTS.md and agents.json.

Inputs (all local files, nothing paid):
  1. the measured runtime dump: server/agents7d14/agentsDump.test.ts with T4_DUMP_OUT=<file> (tools, model, context,
     catalog versions, routines of every installed agent, current code)
  2. the landing pages (client/src/pages/Landing.tsx, LandingIt.tsx): promise quotes found by text, line numbers computed
  3. the curated verdicts below, each with the file it comes from (7D.12/7D.13 reports, this track's tests)
  4. test files in server/ that mention the role (automatic grep; may include incidental mentions)
  5. unit costs from docs/agents-audit/7d13/E/FORECAST.md (assumed/calculated there; labelled here)
Usage: python3 build_agents.py <runtime-dump.json> <out dir>
"""
import json, os, re, sys, glob

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../../.."))
dump = json.load(open(sys.argv[1]))["rows"]
OUT = sys.argv[2]

# ---- unit costs (FORECAST.md "Unit cost per action", list prices, no cache). Label: estimated (sizes assumed in E).
UNIT = {
    "customer_turn": (0.09, 0.045, 0.0023, "calculated in E from an assumed 15k in / 1.5k out"),
    "team_request": (0.17, 0.085, 0.0043, "assumed in E: 30k in / 2.5k out for a whole owner request"),
    "routine_daily": (0.16, 0.08, 0.004, "assumed in E: 25k in / 3k out"),
    "routine_weekly": (0.36, 0.18, 0.009, "assumed in E: 60k in / 6k out"),
    "designed_ad": (0.687, 0.4877, None, "MEASURED (7D.4/7D.9 ledgers): $0.51 first reviewed ad, $0.65 with a fix, $0.83 with a re-review"),
    "blog": (0.136, 0.068, 0.0034, "assumed in E: 4k in / 6k out"),
}

# ---- landing promises: role -> [(file, exact substring)]. Line numbers are found, never typed.
LANDING = {
    "he": "client/src/pages/Landing.tsx",
    "it": "client/src/pages/LandingIt.tsx",
}
LAND = {
    "ceo": {"he": ["כותבים למנכ\"לית מה צריך, במילים שלכם", "מהוואטסאפ שלכם, כמו לעובדת"], "it": ["Chiara, la direttrice, guida 4 reparti", "Riceve le tue richieste e divide il lavoro"]},
    "cmo": {"he": ["פוסטים, סטוריז וסרטונים קצרים לרשתות"], "it": ["Post, storie, campagne e recensioni"]},
    "creative": {"he": ["פוסטים, סטוריז וסרטונים קצרים לרשתות"], "it": ["Post, storie, campagne e recensioni"]},
    "designer": {"he": ["תמונות שנוצרות מאפס לפי העסק שלכם"], "it": ["Post, storie, campagne e recensioni"]},
    "social": {"he": ["פוסטים, סטוריז וסרטונים קצרים לרשתות"], "it": ["Post, storie, campagne e recensioni"]},
    "seo": {"he": ["מאמר לבלוג מחכה לאישור"], "it": ["Un articolo per il blog"]},
    "reputation": {"he": ["מבקש ביקורת בגוגל מלקוחות אחרי השירות"], "it": ["Con il modulo Recensioni, dopo il servizio ogni cliente riceve un grazie"]},
    "frontdesk": {"he": ["עונה לכל פנייה באתר, בוואטסאפ ובמייל"], "it": ["Chi ti scrive alle 23 per chiedere un prezzo"]},
    "qualifier": {"he": ["אוסף שם, טלפון ומה הלקוח צריך"], "it": ["Richieste, preventivi e follow-up"]},
    "setter": {"he": ["קובע תורים ביומן לפי השעות שלכם"], "it": ["Gli appuntamenti finiscono nella tua agenda"]},
    "reminders": {"he": ["מכין תזכורת יום לפני ומעקב אחרי"], "it": ["Il giorno prima ogni cliente riceve il promemoria con giorno, ora e servizio"]},
    "followup": {"he": ["מכין תזכורת יום לפני ומעקב אחרי"], "it": ["per chi non ha ancora deciso il team prepara un messaggio di ricontatto"]},
    "proposals": {"it": ["Richieste, preventivi e follow-up"]},
    "care": {"he": ["מעביר אליכם שיחה ברגע שצריך אדם"], "it": ["Risposte, promemoria e conferme"]},
    "coo": {"it": ["Appuntamenti, scadenze e riepiloghi"]},
    "analyst": {"it": ["Quante richieste, appuntamenti e recensioni sono arrivati"]},
}

def find_line(path, s):
    for i, line in enumerate(open(os.path.join(REPO, path), encoding="utf-8"), 1):
        if s.replace('\\"', '"') in line:
            return i
    return None

def landing(role, m):
    out = []
    for s in LAND.get(role, {}).get(m, []):
        n = find_line(LANDING[m], s)
        if n:
            out.append({"quote": s.replace('\\"', '"'), "where": f"{LANDING[m]}:{n}"})
    return out

# ---- tests that mention a role (automatic). Ambiguous English words are matched only as catalog keys.
TEST_FILES = [f for f in glob.glob(os.path.join(REPO, "server/**/*.test.ts"), recursive=True)]
TEXT = {f: open(f, encoding="utf-8").read() for f in TEST_FILES}
def tests_for(key):
    pats = [rf'(agentByKey|byKey|catalog_key\s*===?)\(?[^)\n]{{0,20}}"{re.escape(key)}"', rf'"{re.escape(key)}"\s*\)', rf'\b{re.escape(key)}\b.{{0,3}}(v2|v3)']
    if key.startswith("industry."):
        pats = [re.escape(key)]
    hits = []
    for f, t in TEXT.items():
        if any(re.search(p, t) for p in pats):
            hits.append(os.path.relpath(f, REPO))
    return sorted(hits)

# ---- curated verdicts per team role. Sources: 7D.12 FINDINGS, 7D.13 D/D2/C2/P RESULTS, this track's tests (T4 = server/agents7d14).
# fields: can (what it does in practice), miss (what is missing), choose (evidence it picks the right tool),
#         code (main code tests), unproven, cost (unit id, n units, note), model (candidate, unproven)
T13 = "server/agents7d13/"
T14 = "server/agents7d14/acceptance.test.ts"
SCRIPTED = "scripted model only (fakeSdk)"
NONE = "no test: the choice is the model's, never observed"
V = {
 "ceo": dict(can="Takes the owner's request, delegates to the 4 heads (delegate_task, max 6 per request), reads records/cases/appointments/balances herself, saves standing preferences (remember_preference), approves/discards waiting messages on the owner's word, has the owner's whole chat toolbox (site, broadcast, studio pieces, domain)",
             miss="53 tools offered on the owner path (token cost + choice load); weekly brief bounded by MAX_DELEGATIONS=6; staff/MCP reach to decide_pending_message is track A",
             choose=SCRIPTED + ": crossDept A/B/C fixed routes; " + T14 + " (feedback -> remember_preference -> every agent's prompt)",
             code=[T13 + "crossDept.test.ts", "server/agents7d12/handoffViaManager.test.ts", T14],
             unproven="whether a real model delegates to the right head, merges answers without inventing, asks instead of guessing (7D.3 precedence used a generic agent, not Maya)",
             cost=("team_request", 1, "one owner request incl. the chain"), model="Opus 5.5 stays (orchestration); candidate: none until measured"),
 "cmo": dict(can="Plans campaigns, delegates to marketing specialists, sees booked slots and consent", miss="no ad account, no scheduling; content quality depends on specialists",
             choose=NONE, code=[T13 + "promises.test.ts"], unproven="plan quality, delegation choice", cost=("team_request", 1, "via CEO or direct"), model="Sonnet 5.5 (candidate)"),
 "copywriter": dict(can="Writes texts from the business knowledge; asks peers via ask_teammate", miss="cannot publish or save drafts (text only by design)",
             choose=NONE, code=["server/agents7d12/handoffViaManager.test.ts"], unproven="text quality in he/it (only peer calls inside 7D.4 designer runs: $0.05 per business, he)",
             cost=("team_request", 1, "text task"), model="Sonnet 5.5 (candidate)"),
 "social": dict(can="Plans social content (text plan); asks peers", miss="cannot schedule or publish; no read of past posts' results",
             choose=NONE, code=["docs/agents-audit/7d12/agents/matrix.json"], unproven="plan quality", cost=("team_request", 1, "plan"), model="Sonnet 5.5 (candidate)"),
 "creative": dict(can="Professional brief (plan_production), drafts with produce_piece, revises, checks drafts; studio engines", miss="did not take part in the 7D.4 real ad runs (designer did not call it); studio quality owned by the studio track",
             choose=SCRIPTED + " (alonV2)", code=["server/upgrades/tests/alonV2.test.ts"], unproven="real brief quality and format choice",
             cost=("designed_ad", 1, "studio piece; closest measured unit"), model="Opus 5.5 (studio frozen)"),
 "seo": dict(can="Blog article drafts with write_blog_post (one per topic), web search for terms, Google texts for the owner to post", miss="no Google Business posting tool (says so)",
             choose=SCRIPTED + " (promisesP: writes the draft through write_blog_post)", code=[T13 + "promisesP.test.ts", "server/agents7d12/blogOnce.test.ts"], unproven="article quality, no invented search volumes",
             cost=("blog", 1, "one article"), model="Sonnet 5.5 (candidate)"),
 "ads": dict(can="Plans paid campaigns with web search", miss="no ad account (plans only, stated)", choose=NONE, code=[], unproven="budget arithmetic, plan quality",
             cost=("team_request", 1, "plan"), model="Sonnet 5.5 (candidate)"),
 "email": dict(can="Campaign drafts, checks consent first (check_marketing_consent), drafts wait for the owner; opt-out enforced at queue/send", miss="opt-in not enforced in code (decision); also offered send_payment_reminder (off-role)",
             choose=SCRIPTED + " (crossDept B)", code=[T13 + "promises.test.ts", T13 + "crossDept.test.ts", "server/agents7d12/consent.test.ts"], unproven="message quality, who it leaves out and says so",
             cost=("team_request", 1, "campaign draft"), model="Sonnet 5.5 (candidate)"),
 "reputation": dict(can="Review requests from appointments (skips asked/cancelled/open cases), drafts wait", miss="cannot read Google review drafts (only the CEO in the owner chat; decision)",
             choose=SCRIPTED + " (crossDept C)", code=[T13 + "promises.test.ts", T13 + "crossDept.test.ts"], unproven="wording, choice of whom to ask", cost=("team_request", 1, "batch of requests"), model="Sonnet 5.5 (candidate)"),
 "brand": dict(can="Brand strategy text from knowledge; per-business memory", miss="no read of the brand kit tool", choose=NONE, code=["server/agents7d12/reach.test.ts"], unproven="strategy quality",
             cost=("team_request", 1, "text task"), model="Sonnet 5.5 (candidate)"),
 "designer": dict(can="Full designed ad: directions, renders, critique, photos, layers, AI images (paid on approval)", miss="frozen for the studio experiment",
             choose="REAL MODEL (designer only): 7D.3 3 businesses, 7D.4 accept 3 businesses, 7D.5-D, 7D.9; tool use observed in ledgers", code=["server/modules/design/tests/agent.test.ts", "server/modules/design/tests/acceptance.test.ts"],
             unproven="ad quality across businesses (5-business studio experiment prepared, frozen briefs, not run)", cost=("designed_ad", 1, "one ad"), model="Opus 5.5 (frozen; studio track decides)"),
 "cso": dict(can="Head of sales: delegates to sales specialists; reads records, cases, appointments", miss="-", choose=SCRIPTED + " (crossDept B route)", code=["server/agents7d12/recordCounts.test.ts", T13 + "crossDept.test.ts"],
             unproven="delegation choice", cost=("team_request", 1, "via CEO"), model="Sonnet 5.5 (candidate)"),
 "qualifier": dict(can="Classifies leads from records, updates them", miss="offered payment-request/link tools by write_data (off-role)", choose=NONE, code=[], unproven="classification quality",
             cost=("team_request", 1, "batch"), model="Haiku/Sonnet 5.5 (candidate)"),
 "setter": dict(can="Books on the calendar: services list, staff, combined services, class seats, waitlist; refuses unknown service names", miss="tool choice (add_services vs two bookings) not observed",
             choose=SCRIPTED + " (bookingRoles)", code=[T13 + "bookingRoles.test.ts", "server/flows7d12/f1-booking.test.ts", T14], unproven="a real model picks staff/add_services/seats correctly",
             cost=("team_request", 1, "booking task (owner side)"), model="Sonnet 5.5 (candidate; E1 family)"),
 "proposals": dict(can="Quote drafts from the price list; marks a missing price; re-asks after a changed price", miss="arithmetic is the model's", choose=SCRIPTED + " (flows7d12 f2)", code=["server/flows7d12/f2-lead-quote.test.ts"],
             unproven="arithmetic and no invented price", cost=("team_request", 1, "quote"), model="Sonnet 5.5 + code arithmetic (candidate)"),
 "followup": dict(can="Daily routine reads leads; drafts follow-ups (wait for the owner)", miss="routine drafts after reading outside text are refused (7B guard): the routine can only report (owner decision)",
             choose=SCRIPTED, code=[T13 + "routineDrafts.test.ts", "server/agents7d12/routineApproval.test.ts"], unproven="which leads it picks, wording", cost=("routine_daily", 30, "30 runs a month if on"), model="Sonnet 5.5 (E2 candidate)"),
 "closer": dict(can="Coaching text from knowledge", miss="no records access", choose=NONE, code=[], unproven="no invented scarcity/discount", cost=("team_request", 1, "text"), model="Sonnet 5.5 (candidate)"),
 "retention": dict(can="Win-back drafts only for contacts with consent and no open complaint; says who was left out", miss="same-request drafts after reading customer text wait for the owner's next word",
             choose=SCRIPTED + " (crossDept B)", code=[T13 + "crossDept.test.ts", T13 + "promises.test.ts", T14], unproven="real choice of contacts and wording", cost=("team_request", 1, "campaign"), model="Sonnet 5.5 (candidate)"),
 "cxo": dict(can="Service report from real cases (closed unanswered, notice not delivered), delegates in service", miss="-", choose=SCRIPTED + " (crossDept A)", code=[T13 + "crossDept.test.ts", T13 + "serviceCases.test.ts"],
             unproven="report wording", cost=("team_request", 1, "report"), model="Sonnet 5.5 (candidate)"),
 "frontdesk": dict(can="Answers customers (site/WhatsApp/e-mail/phone) from the business knowledge, books/moves/cancels the customer's own booking, waitlist, records a request, hands off to a person, notes 'I paid' claims (verified WhatsApp only)",
             miss="customer tools include list_apps (app names/fields, no records); staff/rooms need the business to set them up",
             choose=SCRIPTED + " (bookingRoles, crossDept C, T4 acceptance: missing info, angry customer, change of decision)", code=[T13 + "bookingRoles.test.ts", T13 + "promisesP.test.ts", T13 + "crossDept.test.ts", T14],
             unproven="EVERYTHING the customer reads: tone, asking for what is missing, no invented price (7D.3 precedence: a GENERIC widget agent passed price/privacy/policy cases on Opus, $0.03-0.04 a case; not this role)",
             cost=("customer_turn", 4, "one 4-reply conversation"), model="Haiku 5.5 or Sonnet 5.5 (E1 candidate, unproven)"),
 "reminders": dict(can="Works from list_appointments, skips bookings the system already reminded, preparation text from knowledge, drafts wait", miss="also offered cancel/book/reschedule (booking key) though it only reminds",
             choose=SCRIPTED + " (crossDept C)", code=[T13 + "crossDept.test.ts", T13 + "promises.test.ts"], unproven="real routine adds nothing twice", cost=("routine_daily", 30, "daily routine if on"), model="Sonnet 5.5 (E2 candidate)"),
 "care": dict(can="Checks the case (list_service_cases); never says a person got a case whose notice failed", miss="-", choose=SCRIPTED, code=[T13 + "serviceCases.test.ts", T13 + "promises.test.ts"],
             unproven="tone with an angry customer (owner side only: care is not a customer-channel agent)", cost=("team_request", 1, "case"), model="Sonnet 5.5 (candidate)"),
 "kb": dict(can="Finds gaps/contradictions in the brain, unanswered questions from cases, proposes for the owner", miss="no proposal queue (owner decision); no write to the brain",
             choose=NONE, code=[T13 + "promises.test.ts"], unproven="finds the contradiction", cost=("team_request", 1, "review"), model="Sonnet 5.5 (candidate)"),
 "coo": dict(can="Period summary and balances from the payments ledger (read-only), delegates to ops", miss="records money: the owner only (by design)", choose=SCRIPTED + " (ledger: summary figure from the ledger)",
             code=[T13 + "ledger.test.ts", T13 + "ledgerUpgrade.test.ts"], unproven="summary wording, no invented figure", cost=("team_request", 1, "summary"), model="Sonnet 5.5 (candidate)"),
 "collections": dict(can="Balance reminders only via send_payment_reminder (system writes the current balance, waits for the owner); 'I paid' via note_payment_claim; weekly routine",
             miss="create_payment_request limited by instruction only, not code (C2 decision 3)", choose=SCRIPTED + " (ledger routine simulation; T4 acceptance)",
             code=[T13 + "ledger.test.ts", T13 + "routineDrafts.test.ts", "server/payments/afterOutside.test.ts", T14], unproven="real routine picks only open balances, tone", cost=("routine_weekly", 4, "weekly routine if on"), model="Sonnet 5.5 (E2 candidate)"),
 "analyst": dict(can="Reads records, bookings, cancellations, balances; weekly data report", miss="arithmetic is the model's (7D.12: counts fixed in code for some tools)", choose=NONE, code=["server/agents7d12/recordCounts.test.ts", T13 + "promises.test.ts"],
             unproven="numbers right (7D.12 fixture 2/10 = 20%)", cost=("routine_weekly", 4, "weekly report if on"), model="Sonnet 5.5 + code-computed figures (candidate)"),
 "pricing": dict(can="Price analysis with records and web search", miss="cannot change prices (by design)", choose=NONE, code=[], unproven="margin arithmetic", cost=("team_request", 1, "analysis"), model="Sonnet 5.5 (candidate)"),
 "suppliers": dict(can="Stock/supplier records (read/write)", miss="offered payment-request tools by write_data (off-role); stock math is the model's", choose=NONE, code=[], unproven="stock math", cost=("team_request", 1, "task"), model="Haiku/Sonnet 5.5 (candidate)"),
 "research": dict(can="Market research with web search and sources", miss="-", choose=NONE, code=[], unproven="source quality", cost=("team_request", 1, "research (web search fees not in the unit)"), model="Sonnet 5.5 (candidate)"),
 "hr": dict(can="Job posts and interview text from knowledge", miss="no records", choose=NONE, code=[], unproven="no invented salary", cost=("team_request", 1, "text"), model="Haiku/Sonnet 5.5 (candidate)"),
 "quality": dict(can="Checks messages before sending incl. consent (check_marketing_consent)", miss="asks for the recipient list when missing", choose=NONE, code=[T13 + "promises.test.ts", T13 + "serviceCases.test.ts"],
             unproven="finds both defects", cost=("team_request", 1, "check"), model="Sonnet 5.5 (candidate)"),
}

def industry_verdict(r):
    t, i = r["template"], int(r["key"].rsplit(".", 1)[1])
    hosp = any(x in t for x in ["bnb", "farmstay", "agriturismo"])
    if r["widget"]:
        return dict(can="Answers customers of the trade (site/WhatsApp/e-mail), records requests" + ("; books in pro mode (services, staff, seats, waitlist)" if "check_availability" in (r["customerTools"] or []) else "; no booking tool (requests to the owner)" + ("; stays via book_stay only when units exist" if hosp else "")),
                    miss="in onboarding order this receptionist maps onto the team front desk (7D.13-P): its trade text is not added" + ("; book_stay allowed while rules say the owner confirms (D2 decision 2)" if hosp else ""),
                    choose=SCRIPTED + (" (bookingRoles)" if not hosp else " (stayRoles)"), code=[T13 + ("stayRoles.test.ts" if hosp else "bookingRoles.test.ts"), T13 + "templateInstall.test.ts", "server/plans7d13/templateDuplicate.test.ts"],
                    unproven="all customer-facing wording and choice", cost=("customer_turn", 4, "one 4-reply conversation"), model="Haiku/Sonnet 5.5 (E1 candidate)")
    pay = re.search(r"גבייה|תשלומ|pagament|rinnov|חידוש", r["name"] + r["description"])
    return dict(can="Routine drafts for the trade: " + ", ".join(x["name"] for x in r["routines"]) + "; everything waits for the owner" + ("; stays: list_stays/prepare_stay_message once per stay" if hosp else "") + ("; balances via send_payment_reminder" if pay else ""),
                miss="routine texts still say 'records' (routine versions not in the release mechanism)" + ("; renewals/lessons-paid not imported into the ledger (C2)" if pay else ""),
                choose=SCRIPTED, code=[T13 + ("stayRoles.test.ts" if hosp else ("ledger.test.ts" if pay else "templateInstall.test.ts")), T13 + "templateInstall.test.ts"],
                unproven="real routine output", cost=("routine_daily", 30, "daily routine if on"), model="Sonnet 5.5 (E2 candidate)")

def tpl_file(key):
    for f in sorted(glob.glob(os.path.join(REPO, "shared/templates/*.ts"))):
        if f'key: "{key}"' in open(f, encoding="utf-8").read():
            return os.path.relpath(f, REPO)
    return "shared/templates/"

def fmt_cost(c):
    unit, n, note = c
    o, s, h, basis = UNIT[unit]
    mk = lambda x: "-" if x is None else f"${x * n:.3f}"
    lab = "measured" if unit == "designed_ad" else "estimated"
    return {"unit": unit, "n": n, "what": note, "opus": mk(o), "sonnet": mk(s), "haiku": mk(h), "label": lab, "basis": basis}

REAL = {
    "designer": [
        "7D.3 (14/12/2026 23:21-23:31 UTC, claude-opus-5-5 effort medium): 3 businesses, $1.8201 of a $3.00 cap; 2 of 3 blocked by the price check (harness fault). docs/agents-audit/7d3/REPORT-7D3.md",
        "7D.4 accept (3 businesses): $1.8631; Tamar $0.45-0.62 per business. docs/agents-audit/7d4/accept/REPORT.md section 11",
        "7D.5-D $0.5903 (stopped before critique), 7D.9 $0.3139. docs/agents-audit/7d9/RESULTS.md",
    ],
    "copywriter": ["7D.4 accept: Adi (he) called as a peer by the designer: $0.0504 + $0.0548, 2 businesses; quality not graded separately. docs/agents-audit/7d4/accept/REPORT.md section 11"],
}
GENERIC = "7D.3 precedence (14/12/2026, claude-opus-5-5, $0.6950 of $0.80): a GENERIC agent (not a catalog role) on widget/web: 8 of 12 passed, the permission case failed in he and it, 2 outside-document cases never reached the judge. docs/agents-audit/7d3/precedence-results.md"

rows = []
for r in dump:
    role = r["key"] if r["kind"] == "role" else r["key"]
    v = V[r["key"]] if r["kind"] == "role" else industry_verdict(r)
    tools = {"owner": r["ownerTools"], "customer": r["customerTools"], "routine": r["routineTools"], "server_web_search": r["webSearch"]}
    real = REAL.get(r["key"], [])
    if r["kind"] == "role" and r["key"] in ("frontdesk", "ceo"):
        real = real + ["related only: " + GENERIC]
    if r["market"] == "it" and r["key"] == "copywriter":
        real = []
    rows.append({
        "id": r["id"], "kind": r["kind"], "market": r["market"], "key": r["key"], "template": r["template"], "name": r["name"],
        "version": r["version"], "releases": [f"v{x['version']} {x['date']}: {x['summary']}" for x in r["versions"][1:] if not x["demo"]],
        "promise": {"catalog": {"text": r["description"], "where": "agent card / team screen, catalog " + ("shared/team/%s.ts" % r["market"] if r["version"] == 1 else "server/upgrades/releases.ts (v%d)" % r["version"]) if r["kind"] == "role" else tpl_file(r["template"])},
                    "landing": landing(r["key"], r["market"]) if r["kind"] == "role" else []},
        "can_do": v["can"], "missing": v["miss"], "tools": tools, "tool_count_owner_path": len(r["ownerTools"]),
        "chooses_between_tools": v["choose"],
        "tested_in_code": {"main": v["code"], "mentions": tests_for(r["key"])},
        "tested_with_real_model": real or ["none: no paid run of this role (searched docs/agents-audit/7d1..7d13)"],
        "unproven": v["unproven"],
        "professional_task_cost": fmt_cost(v["cost"]),
        "model_candidate": v["model"] + " - candidate only, unproven",
        "context": r["context"], "model_today": r["model"],
    })

os.makedirs(OUT, exist_ok=True)
json.dump({"built_by": "scripts/studio-lab/phase7d14/T4/build_agents.py", "measured_by": "server/agents7d14/agentsDump.test.ts", "levels": {"code": "real code, scripted model", "real": "paid run of a real model", "estimated": "E forecast unit sizes (assumed)"}, "rows": rows}, open(os.path.join(OUT, "agents.json"), "w"), ensure_ascii=False, indent=1)

def cell(s):
    return str(s).replace("|", "/").replace("\n", " ")

md = ["# 7D.14-T4: every agent, what we promise and what is proven (he / it)", "",
      "Generated by `scripts/studio-lab/phase7d14/T4/build_agents.py` from the measured runtime dump (`server/agents7d14/agentsDump.test.ts`, current code, no model, no network). Full rows (both markets, all tools, all quotes): `agents.json`.", "",
      "**Levels.** *Tools* = measured on the real turn code (probe in place of the model). *Tested in code* = real code with a scripted model: proves wiring and guards, never the model's choice. *Real model* = a paid run that happened (quoted with date and cost). *Cost* = estimated from the 7D.13-E unit sizes (assumed), except the designer (measured). *Model* = candidate only.", "",
      "**Headline.** Of 94 agent rows, a real model was run on exactly one catalog role (the designer, he+it) and, as a peer call, the he copywriter. The 7D.3 precedence run used a generic agent, not a catalog role. No customer-facing, routine, CEO or collections role has a real-model result. Everything below \"tested in code\" proves plumbing.", ""]
for m in ["he", "it"]:
    md += [f"## Team roles, {m} ({sum(1 for r in rows if r['kind']=='role' and r['market']==m)})", "",
           "| role | name | v | promise (catalog card) | landing quote | can do | missing | tools (owner path / customer) | picks the right tool? | real model | unproven | task cost Opus / Sonnet / Haiku | model candidate |",
           "|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in [x for x in rows if x["kind"] == "role" and x["market"] == m]:
        c = r["professional_task_cost"]
        land = "; ".join(f"\"{q['quote']}\" ({q['where']})" for q in r["promise"]["landing"]) or "-"
        md.append("| " + " | ".join(cell(x) for x in [r["key"], r["name"], r["version"], r["promise"]["catalog"]["text"], land, r["can_do"], r["missing"],
            f"{r['tool_count_owner_path']} / {len(r['tools']['customer']) if r['tools']['customer'] else '-'}" + (" +web" if r["tools"]["server_web_search"] else ""),
            r["chooses_between_tools"], "; ".join(r["tested_with_real_model"]), r["unproven"], f"{c['opus']} / {c['sonnet']} / {c['haiku']} ({c['label']}: {c['what']})", r["model_candidate"]]) + " |")
    md.append("")
md += ["## Industry template roles (32)", "",
       "Measured on a business with the template alone (no units, staff or services configured, so lodging/staff tools are not offered: they appear only once configured, see 7D.13-D2).", "",
       "| id | name | v | promise (template) | can do | missing | customer tools | routines | picks the right tool? | real model | cost (estimated) | model candidate |", "|---|---|---|---|---|---|---|---|---|---|---|---|"]
for r in [x for x in rows if x["kind"] == "industry"]:
    c = r["professional_task_cost"]
    md.append("| " + " | ".join(cell(x) for x in [r["id"], r["name"], r["version"], r["promise"]["catalog"]["text"], r["can_do"], r["missing"],
        len(r["tools"]["customer"]) if r["tools"]["customer"] else "-", len([1 for d in dump if d["id"] == r["id"]][0:1]) and ", ".join(x["name"] for x in [d for d in dump if d["id"] == r["id"]][0]["routines"]) or "-",
        r["chooses_between_tools"], "; ".join(r["tested_with_real_model"]), f"{c['opus']} / {c['sonnet']} / {c['haiku']} ({c['what']})", r["model_candidate"]]) + " |")
md += ["", "## Tested in code (main files per role; automatic mentions in agents.json)", "", "| row | main tests |", "|---|---|"]
for r in [x for x in rows if x["market"] == "he" or x["kind"] == "industry"]:
    md.append(f"| {r['id']} | {', '.join(r['tested_in_code']['main']) or '-'} |")
md += ["", "## Unit costs used (from docs/agents-audit/7d13/E/FORECAST.md)", "", "| unit | Opus | Sonnet | Haiku | basis |", "|---|---|---|---|---|"]
for k, (o, s, h, b) in UNIT.items():
    md.append(f"| {k} | ${o} | ${s} | {'-' if h is None else '$' + str(h)} | {b} |")
open(os.path.join(OUT, "AGENTS.md"), "w").write("\n".join(md) + "\n")
print(f"{len(rows)} rows -> {OUT}")
