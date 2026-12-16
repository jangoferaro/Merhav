"""7D.13-D: builds matrix.json from the catalog dump (scripts: see RESULTS.md) and the per-role verdicts below.
Usage: python3 build_matrix.py <catalog.json from the dump> > matrix.json"""
import json, sys

COMMITS = "750d231 e619e18 4210699 f7c8fec b925d0e"
T = "server/agents7d13/"
# state: upgraded | promise changed | ok as is | waits for track X | decision
V = {
 "ceo": ("ok as is", "Gets list_service_cases + list_appointments with its read_data (weekly brief can use them instead of asking 4 heads). Open: MCP/staff reach decide_pending_message (track A / decision); weekly brief vs MAX_DELEGATIONS=6 (routine ceo#0 not versioned here: its v2 slot is a test fixture).", "code-proof", T+"crossDept.test.ts (A, B, C)", "track A (permissions); needs-real-model (brief quality)"),
 "cmo": ("ok as is", "Can now see booked slots (list_appointments via read_data) for 'only six slots' campaigns. Free slots: booking tools only.", "code-proof", T+"promises.test.ts (tool wiring)", "needs-real-model"),
 "copywriter": ("ok as is", "Text only by design; peers via ask_teammate. No catalog release possible without moving the copywriter demo v2 test fixture.", "code-proof (7D.12)", "server/agents7d12/handoffViaManager.test.ts", "needs-real-model"),
 "social": ("ok as is", "Promise is 'plans' (true); cannot schedule, says planned not scheduled is the model's wording. Demo v2 fixture blocks a release here.", "code-proof (7D.12)", "docs/agents-audit/7d12/agents/matrix.json", "needs-real-model; decision if scheduling is wanted"),
 "creative": ("ok as is", "v2 (7D.1) already professional; studio track owns quality.", "code-proof", "server/upgrades/tests/alonV2.test.ts", "studio track"),
 "seo": ("ok as is", "Duplicate article fixed in 7D.12; 'updates for Google' are drafts (no GBP tool). Demo v2 fixture blocks a release.", "code-proof", "server/agents7d12/blogOnce.test.ts", "needs-real-model"),
 "ads": ("ok as is", "Plans only, no ad account (stated). Lead data via CEO->COO->analyst.", "code-proof (7D.12)", "-", "needs-real-model"),
 "email": ("upgraded", "v2: checks consent on record (check_marketing_consent) before a campaign and reports who was left out; opt-out enforced at queue/send (7D.12). Opt-in not enforced in code (decision).", "code-proof + simulation", T+"promises, serviceCases, crossDept B", "decision: opt-in"),
 "reputation": ("upgraded + promise changed", "HE promise no longer 'from satisfied customers' (gating); landing fixed. v2: works from list_appointments, skips review_asked, cancelled visits and open cases; no customer details in public replies. Google review replies still reach only the CEO in the owner chat.", "code-proof + simulation", T+"promises, upgrade, crossDept C", "decision: give reputation read access to Google review drafts; system review requests skip opt-out/open cases? -> track A"),
 "brand": ("ok as is", "Per-business memory, no leak (7D.12).", "code-proof (7D.12)", "server/agents7d12/reach.test.ts", "needs-real-model"),
 "designer": ("ok as is (frozen)", "Not touched: prompt and tools frozen for the pending experiment. The new read tools come only with read_data, which the designer does not have.", "code-proof", T+"upgrade.test.ts (designer stays v1)", "studio track"),
 "cso": ("ok as is", "Counts fixed in 7D.12; now also sees service cases and appointments (read_data).", "code-proof", "server/agents7d12/recordCounts.test.ts", "needs-real-model"),
 "qualifier": ("ok as is", "Classifies from records; hand-off to proposals via CSO.", "code-proof (7D.12)", "-", "needs-real-model"),
 "setter": ("waits for track B", "Two customers, same staff: one calendar per business, no staff/rooms.", "code-proof (7D.12 flows f1 1c it.fails)", "server/flows7d12/f1-booking.test.ts", "track B (staff/rooms booking)"),
 "proposals": ("ok as is", "Missing price is marked by instruction; changed price after approval re-asks (7D.12). Arithmetic is the model's.", "code-proof (7D.12)", "server/flows7d12/f2-lead-quote.test.ts", "needs-real-model"),
 "followup": ("decision", "Daily routine reads records, then every draft is refused by the 7B outside-text guard: the routine can only report. Lead reply withdrawing a queued follow-up: track A.", "code-proof", T+"routineDrafts.test.ts", "decision (guard) + track A"),
 "closer": ("ok as is", "Knowledge only; must not invent scarcity/discounts (shared rules).", "-", "-", "needs-real-model"),
 "retention": ("upgraded", "v2: no invitation over an open complaint (list_service_cases) or without consent on record; says who was left out. Same-request drafts after reading customer text wait for the owner's go (7B guard).", "code-proof + simulation", T+"promises, upgrade, crossDept B", "decision (guard)"),
 "cxo": ("upgraded", "v2: service report from list_service_cases: waiting for a person, closed without an answer, notice not delivered.", "code-proof + simulation", T+"promises, serviceCases, crossDept A", "needs-real-model (report wording)"),
 "frontdesk": ("ok as is", "Customer-safe tools only; new read tools never in customer chats. Demo v2 fixture blocks a release.", "code-proof", T+"promises.test.ts (customer chat)", "track B (staff), needs-real-model"),
 "reminders": ("upgraded", "v2: +knowledge (preparation instructions), works from list_appointments and skips reminder_prepared. Routine duplicates and drafts after reading: track A / decision.", "code-proof + simulation", T+"promises, upgrade, crossDept C", "track A (duplicate reminders)"),
 "care": ("upgraded", "v2: checks the case (list_service_cases); never says a person got it when owner_notified is false.", "code-proof", T+"promises, serviceCases", "needs-real-model"),
 "kb": ("upgraded + promise changed", "Promise was 'keeps the brain updated' with no write tool: now 'finds gaps and contradictions, proposes for the owner'. v2: both sources shown on a contradiction; unanswered questions from service cases.", "code-proof", T+"promises.test.ts", "decision: a proposal queue the owner approves in one tap"),
 "coo": ("waits for track C", "Period summary with payments/balances needs the payments ledger.", "-", "-", "track C (payments ledger)"),
 "collections": ("upgraded", "v2: +knowledge (payment method from documents), balance only, unverified payment to the owner. Partial-payment ledger: track C. Routine drafts: decision (guard).", "code-proof", T+"promises, upgrade, routineDrafts", "track C"),
 "analyst": ("ok as is", "Now reads bookings and cancellations (list_appointments via read_data), which its promise named. Counts fixed in 7D.12.", "code-proof", T+"promises.test.ts", "needs-real-model"),
 "pricing": ("ok as is", "Cannot change prices (no write).", "-", "-", "needs-real-model"),
 "suppliers": ("ok as is", "Stock math is the model's; order drafts are text.", "-", "-", "needs-real-model"),
 "research": ("ok as is", "web_search with sources.", "-", "-", "needs-real-model"),
 "hr": ("ok as is", "No invented salary (shared rule).", "-", "-", "needs-real-model"),
 "quality": ("upgraded", "Promised a consent check with no data: v2 +read_data, check_marketing_consent; asks for the recipient list when missing.", "code-proof", T+"promises, serviceCases, upgrade", "needs-real-model (finds both defects)"),
}
TEMPLATE_NOTE = {
 "booking": ("waits for track B", "capacity/staff/units/overlap (group lessons, full classes, combined duration, B&B units)"),
 "payments": ("waits for track C", "deposit/balance/renewal status"),
}
def tpl_state(t, name):
    n = name.lower()
    if any(x in n for x in ["הזמנות", "prenotazioni", "קבלה", "accoglienza", "segreteria", "שיעורים", "assistente", "העוזר", "מאמן"]): return TEMPLATE_NOTE["booking"]
    if any(x in n for x in ["גבייה", "תשלומים", "pagamenti", "rinnovi", "שימור"]): return TEMPLATE_NOTE["payments"]
    return ("ok as is", "reads appointments/cases/consent now (read_data); review requests only for visits that happened (record status)")

cat = json.load(open(sys.argv[1]))
rows = []
for c in cat:
    if c["layer"] == "team":
        st, note, level, ev, owner = V[c["key"]]
        rows.append({"id": f"role.{c['key']}.{c['market']}", "kind": "role", "market": c["market"], "role": c["key"], "name": c["name"], "version": c["version"],
                     "promise": c["description"], "promise_before": c["description_v1"] if c["description_v1"] != c["description"] else None,
                     "tools": c["tools"], "tools_added": [t for t in c["tools"] if t not in c["tools_v1"]], "state": st, "note": note, "level": level, "evidence": ev, "open": owner,
                     "cost": "unknown", "time": "unknown", "commits": COMMITS})
    else:
        st, note = tpl_state(c["template"], c["name"])
        rows.append({"id": f"industry.{c['key']}", "kind": "industry", "market": c["market"], "role": c["key"], "template": c["template"], "name": c["name"], "version": c["version"],
                     "promise": c["description"], "tools": c["tools"], "state": st, "note": note,
                     "level": "code-proof (install path: templateInstall.test.ts; 7D.12 templates.test.ts)", "evidence": "server/agents7d13/templateInstall.test.ts", "open": "needs-real-model for the template cases", "cost": "unknown", "time": "unknown"})
print(json.dumps({"version": "7d13-D-1", "base": "aa2109d", "release": "7d13-agents (not rolled out: a person starts it)", "rows": rows}, ensure_ascii=False, indent=1))
