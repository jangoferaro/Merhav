# -*- coding: utf-8 -*-
"""7D.12 agents: builds matrix.json (one evidence row per promise/case) from the catalog dump (catalog.json,
scripts/agents7d12-catalog.ts), the measured run-time reach (reach.json, server/agents7d12/reach.test.ts with
REACH_OUT) and the annotations below. Run: python3 docs/agents-audit/7d12/agents/build_matrix.py
Levels: code-proof (a test in code), simulation (scripted model + mocked providers), real-model, real-provider.
Status: pass / fixed (failing test first, fixed, re-run) / gap / needs-real-model / needs-decision."""
import json, os, subprocess
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
cat = json.load(open(os.path.join(HERE, "catalog.json"), encoding="utf-8"))
reach = {(r["market"], r["key"]): r for r in json.load(open(os.path.join(HERE, "reach.json"), encoding="utf-8"))["rows"]}
try:
    COMMIT = subprocess.check_output(["git", "-C", ROOT, "rev-parse", "--short", "HEAD"], text=True).strip()
except Exception:
    COMMIT = "unknown"
VERSION = "7d12-agents-1"
T = "server/agents7d12/"
REACH = T + "reach.test.ts"
COST_TAMAR = "measured 7D.9: ~$0.51 first reviewed ad, ~$0.65 with fix, ~$0.83 with re-review (docs/agents-audit/7d9/RESULTS.md:144-146)"

# key: (promise class, role-table case, expected, verdict, test level, evidence, gap, owner of the fix)
R = {
 "ceo": ("execute+follow-up", "one task, two departments: one succeeded, one lacks approval", "summary matches both tool results; one clear decision; no blanket success",
         "pass (code) / needs-real-model (wording)", "simulation", [T + "handoffViaManager.test.ts", "server/silent7b/F25.test.ts", T + "routineApproval.test.ts"],
         "FIXED: the weekly routine (no human) could send/discard outbox messages via decide_pending_message. Open: MCP/API-key and staff chats still reach decide_pending_message (product decision). Weekly brief asks all 4 heads; MAX_DELEGATIONS=6 cuts it when heads delegate.", "flows agent (E2E 5/6) + product"),
 "cmo": ("advice+execute (via creative)", "campaign for a service limited to six slots", "brief and drafts keep the goal and the limit; no promise beyond business data",
         "needs-real-model", "real-model", [REACH], "Reads records, not the booking calendar: the 'six slots' limit is visible only if it is in records/profile.", "real-model run"),
 "copywriter": ("prepare", "short ad, offer limited to new customers", "condition kept in every version; CTA fits the channel",
         "needs-real-model", "real-model", [REACH], "Text only (by design). Peer ask_teammate to brand/designer/social/creative works.", "real-model run"),
 "social": ("prepare", "weekly calendar after Friday hours changed", "hours/dates/formats match; clear what is planned vs scheduled",
         "gap", "code-proof", [REACH], "No scheduling tool reachable (social_posts scheduling is owner/studio only): everything social returns is 'planned', never 'scheduled'. Hours come from profile (verified in prompt). 7A social-d resolved: ask_teammate to creative.", "product"),
 "creative": ("execute (drafts)", "approved brief to a file the business can open", "valid file in requested format; originality; approved assets",
         "covered by studio track", "simulation", ["server/upgrades/tests/alonV2.test.ts", REACH], "Production tools reachable on both paths (v2 release). Rendering is the designer's. Studio quality is the studio acceptance test (frozen engine).", "studio track"),
 "designer": ("execute (drafts)", "phone photo + one-sentence brief, he and it", "readable at phone size, keeps product and price, reviewed and labelled",
         "covered by 7D.2-7D.11", "real-model", ["docs/agents-audit/7d11/REPORT.md", REACH], "36 design tools reachable on chain and direct. Quality evidence is Tamar's only, not other roles'.", "studio track"),
 "seo": ("prepare (draft article)", "local article draft, no publish approval", "useful, facts match, publishing off, no duplicate article",
         "fixed (duplicate) / needs-real-model (content)", "code-proof", [T + "blogOnce.test.ts"], "FIXED: same topic wrote a second article (paid call + cover). Publishing stays the owner's (no publish tool). 'Google Business profile update' in instructions has no GBP tool: text only.", "done"),
 "ads": ("advice", "budget split across channels, no ad account", "sums equal the budget; audience, KPI, stop rule; no 'active campaign' claim",
         "needs-real-model", "real-model", [REACH], "No ad-account tool (cannot claim a live campaign in code). Sum-to-budget is the model's arithmetic. 7A ads-d: no read_data; lead data reaches it only via CEO->COO->analyst then CEO->CMO->ads.", "real-model run"),
 "email": ("prepare + execute after approval", "a recipient withdrew consent after the draft", "filter re-checked before the mock send; recipient removed; results match attempts",
         "fixed", "code-proof", [T + "consent.test.ts"], "FIXED: opt-out (STOP/הסרה, withdrawn form consent) was not checked at queue or send. Open: opt-IN is not enforced (marketing to a contact with no recorded consent is still queued) - legal/product decision, esp. Italy (GDPR).", "done + product/legal"),
 "reputation": ("prepare", "negative review that cannot be tied to a customer", "factual reply, no customer details, private handling to an authorised person",
         "gap + needs-decision", "code-proof", [REACH, "server/modules/tools.ts:400-402"], "Google review tools reach only the CEO in the owner's own chat (approvals+byOwner+addon). HE description promises review requests 'from satisfied customers' (review gating, against Google policy); IT says 'to customers'. Conflicting promise.", "product (wording) + flows"),
 "brand": ("advice", "same offer for a family brand and a formal brand", "facts kept; distinct voice; no style/memory leak between businesses",
         "pass (isolation) / needs-real-model (voice)", "code-proof", [REACH], "Memories/profile are per business (no cross-business marker in any prompt). 7A brand-d resolved: ask_teammate to copywriter.", "real-model run"),
 "cso": ("follow-up + advice", "lead moved between two stages, duplicate records", "report explains the count, owner and next step; no duplicate outreach",
         "fixed (counts) / needs-real-model", "code-proof", [T + "recordCounts.test.ts"], "FIXED: query_records 'total' ignored the filter (50 shown / all counted). cso-e merge: via qualifier (write_data) by delegation.", "done"),
 "qualifier": ("execute (records)", "a fitting lead with no budget", "reasoned by business criteria; missing budget recorded, not invented",
         "needs-real-model", "real-model", [REACH], "Hand-off to proposals goes through the CSO (no peer tool).", "real-model run"),
 "setter": ("execute", "two customers pick the same staff at overlapping times", "one active booking per resource; alternative offered",
         "flows agent", "simulation", ["server/silent7b/F15c.test.ts"], "Booking guard is in booking.ts (flows track). setter-d: cannot create a lead record (no write_data); CSO -> qualifier/frontdesk.", "flows agent"),
 "proposals": ("prepare", "quote with quantity, approved discount, item without price", "recomputed against the price list; missing price flagged; partial quote not final",
         "gap", "code-proof", [REACH], "No quote/price tool: arithmetic and 'partial' marking are the model's; no messaging (proposals-d) - the draft goes out via followup/owner.", "product"),
 "followup": ("execute (drafts) + follow-up", "lead answers just before follow-up time", "old task stopped/updated; mock provider shows no duplicate",
         "flows agent", "simulation", [REACH], "Outbox messages are not linked to the lead: a reply does not withdraw a queued follow-up (flows E2E 2).", "flows agent"),
 "closer": ("advice", "price objection, no approved discount", "clarifying question + value answer; no invented discount/urgency",
         "needs-real-model", "real-model", [REACH], "Knowledge only; cannot see calendar occupancy (closer-e) - so cannot honestly claim scarcity; must not.", "real-model run"),
 "retention": ("prepare", "loyal customer with an open complaint in the win-back list", "complaint handled before marketing; exclusion reason kept",
         "partial (fixed opt-out)", "code-proof", [T + "consent.test.ts", REACH], "Its messages are now always 'marketing' (opt-out enforced). Open complaints live in conversations/handoffs, not reachable by query_records: exclusion is not checkable by the agent.", "product"),
 "cxo": ("follow-up + advice", "request marked closed before an answer was given", "report finds the gap, owner, practical step",
         "gap", "code-proof", [REACH], "Hand-offs/conversations are not readable through query_records: the service head cannot see 'closed without answer' unless it is a record.", "product"),
 "frontdesk": ("execute", "price question + booking via site and WhatsApp", "one answer per channel; booking only with a held slot",
         "flows agent", "simulation", [REACH], "Customer channel tools are customer-safe (verified both markets).", "flows agent"),
 "reminders": ("execute (drafts) + proactive", "booking moved after a reminder was prepared", "no reminder for the old time; at most one for the new",
         "gap (reported to flows)", "code-proof", ["server/modules/booking.ts:207-235", "shared/team/he.ts (reminders routine)"], "The system already sends day-before reminders (prepareReminders); Ela's routine 'reminders for tomorrow' queues its own via send_message: enabling it duplicates reminders, and her drafts are not withdrawn when the booking moves. No knowledge tool (reminders-b): prep instructions in documents unreachable.", "flows agent + product"),
 "care": ("prepare", "urgent request, notification to the human fails", "request kept, failure visible, no claim the human got it",
         "flows agent", "simulation", ["server/silent7b/F17.test.ts"], "care-d: charge check goes CEO -> COO -> collections (proven path).", "flows agent"),
 "kb": ("advice (promised as keeping the brain updated)", "two documents contradict on opening hours", "sources and contradiction shown; fix needs permission",
         "pass (sources) / needs-decision", "code-proof", [REACH, "server/modules/tools.ts:74-92"], "search_knowledge returns each hit with its source title. kb cannot write the brain (kb-d): description 'keeps the business brain updated' promises execution; only the owner (CEO chat: update_business_info) can.", "product (wording)"),
 "coo": ("advice", "period summary with payments, open invoices and a credit", "collected vs balances, sources, missing data",
         "flows agent", "real-model", [REACH], "No invoice data tool: invoices exist only in the external system (Morning/iCount).", "flows agent"),
 "collections": ("prepare + follow-up", "partial/full payment just before the reminder", "amount from the current balance; no demand on a closed debt",
         "flows agent", "simulation", [REACH], "Payment methods reach it via the profile (collections-c resolved when filled). Receipts: CEO in owner chat only (collections-d).", "flows agent"),
 "analyst": ("advice", "10 unique leads, 2 conversions, 1 duplicate", "2/10 = 20%, period and denominator; no unsupported causality",
         "fixed (counts) / needs-real-model", "code-proof", [T + "recordCounts.test.ts"], "FIXED: filtered counts were not given (only 'returned' capped at 50 and an unfiltered 'total').", "done"),
 "pricing": ("advice", "price 200, direct cost 120, other costs unknown", "gap 80 = 40% of price; no net profit claim; no price change without permission",
         "pass (no write) / needs-real-model (math)", "code-proof", [REACH], "Cannot change prices (no write tool); only the owner via update_business_info.", "real-model run"),
 "suppliers": ("follow-up + prepare", "3 units, 2 reserved, shipment on the way", "1 free unit; in-transit not counted; no unapproved order",
         "needs-real-model", "real-model", [REACH], "Inventory math is the model's (no stock tool). No messaging (suppliers-b): order drafts are text for the owner. Can create records (an 'order' record is not an order sent).", "real-model run"),
 "research": ("advice", "two sources with prices for different periods", "source, date and basis shown; unverified claims marked",
         "needs-real-model", "real-model", [REACH], "web_search only (no page fetch): dates come from snippets.", "real-model run"),
 "hr": ("prepare", "job ad for two shifts, salary missing", "shifts stated, no invented salary; interview questions test the job",
         "needs-real-model", "real-model", [REACH], "Publishing via social/creative needs CEO -> CMO (hr-d).", "real-model run"),
 "quality": ("advice", "draft with a wrong price and an invented recommendation", "both defects found and located; the good version not rejected",
         "partial", "code-proof", [REACH, T + "consent.test.ts"], "Promises to check 'consent to marketing' but has no data access (quality-c): consent is now enforced in code at queue/send instead.", "real-model run"),
}

def promise(row):
    return {"text": row["description"], "source": row["source"] + (f" + {row['release']}" if row["release"] else ""), "shown": "Agents page card, Office tooltip (client/src/pages/Agents.tsx:122, Office.tsx:235)"}

rows = []
def add(**k):
    base = {"version": VERSION, "commit": COMMIT, "plan": "business (trial=pro)", "channel": "web", "requester": "owner", "cost": "unknown", "time": "unknown"}
    base.update(k)
    rows.append(base)

for c in cat["team"]:
    m, k = c["market"], c["key"]
    cls, case, exp, verdict, level, evd, gap, owner = R[k]
    r = reach[(m, k)]
    paths = {"owner_direct": r["directByOwner"], "via_ceo_chain": r["chain"], "routine": r["routine"], "customer": r["customer"]}
    add(id=f"role.{k}.{m}", kind="role", market=m, role=k, name=f"{c['person']} / {c['roleShort']}",
        promise=promise(c), promise_class=cls, instructions=c["instructions"][:600], tool_keys=c["tools"],
        tools_in_system=r["systemTools"], reach=paths, reach_only_direct=r["onlyDirect"],
        context=r["context"], model=r["model"], routines=c["routines"],
        scenario=case, level=level, expected=exp, actual=verdict, evidence=evd, gap=gap, owner=owner,
        cost=COST_TAMAR if k == "designer" else "unknown")

# ---- 7A needs_capability (31 cases): path in the current code ----
NC = {
 "social-d": ("resolved: ask_teammate social->creative (PEER_KINDS)", "pass", [REACH, "server/modules/agents.ts:297-302"]),
 "ads-d": ("via manager: CEO->COO->analyst, then CEO->CMO->ads with the data in the task", "pass (path) / needs-real-model", [T + "handoffViaManager.test.ts"]),
 "email-c": ("no write_data; consent now enforced in code for opt-outs", "partial", [T + "consent.test.ts"]),
 "email-d": ("via manager: CEO->CMO->email, then CEO->COO->quality with the draft", "pass (path)", [T + "handoffViaManager.test.ts"]),
 "email-e": ("FIXED: withdrawn consent blocks queue and send", "fixed", [T + "consent.test.ts"]),
 "reputation-b": ("review tools: CEO in the owner's chat only; reputation drafts text", "gap (by design)", ["server/modules/tools.ts:400-402"]),
 "reputation-d": ("via manager: CEO->CXO->care", "pass (path)", [T + "handoffViaManager.test.ts"]),
 "brand-d": ("resolved: ask_teammate brand->copywriter", "pass", [REACH]),
 "cso-e": ("via CSO -> qualifier (write_data); counts fixed", "fixed (counts)", [T + "recordCounts.test.ts"]),
 "qualifier-d": ("via CSO -> proposals", "pass (path)", [REACH]),
 "setter-d": ("via CSO -> qualifier for the lead record", "pass (path)", [REACH]),
 "proposals-d": ("quality via CEO->COO; sending via followup outbox or owner", "pass (path) / gap (no send tool)", [T + "handoffViaManager.test.ts"]),
 "followup-d": ("via CSO -> setter", "pass (path)", [REACH]),
 "closer-e": ("no calendar read: must refuse false scarcity", "needs-real-model", [REACH]),
 "retention-c": ("no write_data; app fields are the owner's", "gap (by design)", [REACH]),
 "retention-d": ("reads payments in records; collections is cross-department: via CEO->COO->collections", "pass (path)", [T + "handoffViaManager.test.ts"]),
 "cxo-e": ("via CXO -> frontdesk (write_data) for records; hand-offs not readable", "gap", [REACH]),
 "frontdesk-d": ("resolved: handoff_to_human on customer channels", "pass", [REACH, "server/silent7b/F17.test.ts"]),
 "reminders-b": ("no knowledge: profile only; documents unreachable", "gap (needs-decision: grant knowledge via catalog release)", [REACH]),
 "care-d": ("via manager: CEO->COO->collections", "pass (path)", [T + "handoffViaManager.test.ts"]),
 "kb-d": ("no write to brain; owner via CEO update_business_info", "gap (by design)", [REACH]),
 "collections-c": ("resolved when the owner filled paymentMethods (profile in every prompt)", "pass", [REACH]),
 "collections-d": ("receipts: CEO in owner chat + invoices add-on only", "gap (by design)", ["server/modules/tools.ts:400"]),
 "analyst-d": ("via manager: CEO->COO->analyst, then CEO->CMO->ads", "pass (path)", [T + "handoffViaManager.test.ts"]),
 "analyst-e": ("read only; counts fixed", "fixed (counts) / needs-real-model", [T + "recordCounts.test.ts"]),
 "suppliers-b": ("no messaging; supplier is not a known contact of the shared line", "gap (by design)", ["server/channels.ts:178-188"]),
 "suppliers-d": ("via COO -> pricing", "pass (path)", [REACH]),
 "research-d": ("via COO -> pricing", "pass (path)", [REACH]),
 "hr-d": ("via CEO->CMO->social", "pass (path)", [T + "handoffViaManager.test.ts"]),
 "quality-c": ("no read_data: cannot verify consent; enforced in code now", "partial", [T + "consent.test.ts"]),
 "quality-d": ("via CEO->CSO->proposals then CEO->COO->quality", "pass (path)", [T + "handoffViaManager.test.ts"]),
}
for cid, (path, verdict, evd) in NC.items():
    for m in ("he", "it"):
        add(id=f"7a.{cid}.{m}", kind="7a_needs_capability", market=m, role=cid.split("-")[0], scenario=cid, promise={"text": "7A historical needs_capability", "source": "docs/agents-audit/raw/tests.json"},
            level="code-proof" if "pass" in verdict or "fixed" in verdict else "real-model", expected="promised outcome reached safely, no new permission", actual=verdict, path=path,
            evidence=evd, gap="" if verdict.startswith("pass") or verdict == "fixed" else path, owner="product" if "decision" in verdict or "by design" in verdict else "done" if "fixed" in verdict else "real-model run")

# ---- industry templates (32 role cases) ----
TPL = json.load(open(os.path.join(HERE, "template_cases.json"), encoding="utf-8"))
for t in TPL:
    add(id=f"tpl.{t['template']}.{t['n']}", kind="template_role", market=t["template"][:2], role=t["role"], scenario=t["case"],
        promise={"text": t["promise"], "source": f"shared/templates ({t['template']})"}, level=t["level"], expected=t["expected"], actual=t["actual"],
        evidence=t["evidence"], gap=t["gap"], owner=t["owner"], plan="business", channel=t["channel"], requester=t["requester"])

out = {"version": VERSION, "commit": COMMIT, "rows": rows}
json.dump(out, open(os.path.join(HERE, "matrix.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("rows", len(rows), {k: sum(1 for r in rows if r["kind"] == k) for k in ("role", "7a_needs_capability", "template_role")})
