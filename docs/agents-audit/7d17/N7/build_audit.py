"""7D.17-N7: builds AUDIT.md (one row per role x market, 94 rows) from the measured runtime dump
(runtime-dump.json, written by server/agents7d14/agentsDump.test.ts on the current code: tools really offered on
each path) and the per-role reading of the code below (ROLES / TEMPLATE_ROLES). Run: python3 build_audit.py"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
rows = json.load(open(os.path.join(HERE, "runtime-dump.json")))["rows"]

N7 = "server/agents7d17N7/noneRoles.test.ts"
FIX = "server/agents7d17N7/templateReminders.test.ts"
a12, a13, a14, f12 = "server/agents7d12/", "server/agents7d13/", "server/agents7d14/", "server/flows7d12/"

# key: (must know, must do, tools needed, missing / gap, collaboration, approval, verify, on failure, verdict, evidence, pay flag)
# Shared facts (every row) are in the header of AUDIT.md and not repeated here.
R = {
 "ceo": ("the request, the departments, money/service state", "split the request across the 4 heads, merge one answer, approve waiting messages on the owner's word", "delegate_task, read tools, approvals, owner toolbox", "MAX_DELEGATIONS=6 per request; any outside text read anywhere in the chain blocks every action in that request; 49 tools on the owner path", "delegates to cmo/cso/cxo/coo; saves owner preferences for all", "owner decisions (decide_pending_message, broadcasts, pieces, receipts) only with the owner in the chat, never in a routine", "server-written action results travel up the chain; owner notice appended when something failed", "failed tools -> FAILED action + owner notice; refused actions return 'Not done' text", "CAN", a13 + "crossDept.test.ts; " + a12 + "handoffViaManager.test.ts; 7D.16 pilot (1 he case)", "approves payments-owner tools (record/refund/credit/write-off) on owner path"),
 "cmo": ("business facts, tone, the 8 marketing specialists", "route marketing work, check consistency, return a summary", "delegate_task, knowledge, read", "real model invented facts (7D.16); content 'ready' only via creative", "delegates to copywriter, social, creative, seo, ads, email, reputation, brand, designer", "nothing it sends itself", "specialists' action results", "as ceo", "CAN", a13 + "promises.test.ts; 7D.16 pilot (failed)", ""),
 "copywriter": ("offer, proof, tone", "write 2-3 copy versions", "knowledge", "own copy never judged", "peer: designer, creative, brand, social (ask_teammate, 2 per task)", "-", "text only", "-", "CAN", a12 + "handoffViaManager.test.ts", ""),
 "social": ("season, offers, formats", "content calendar with captions", "knowledge", "no scheduling/publishing to networks (not promised on the card)", "peers as above; pieces made by creative", "-", "text only", "-", "CAN", a13 + "promisesP.test.ts", ""),
 "creative": ("brief, brand", "make posts/stories/reels in the studio (max 3 per task)", "studio", "needs an image model for photos; without it a marked text-only alternative", "peers; designer renders", "pieces approved/published by the owner (approve_piece)", "studio returns the piece id; failure recorded as studio.image BLOCKED/PARTIAL", "photo_required and no photo -> nothing delivered, owner told", "CAN", "server/upgrades/tests/alonV2.test.ts", ""),
 "seo": ("search intent, services, city", "blog article drafts", "blog, web_search, knowledge", "after web results nothing else acts in that request", "under cmo", "owner publishes from the Blog page", "draft id returned; duplicate topic refused", "cover photo failure stated", "CAN", a12 + "blogOnce.test.ts", ""),
 "ads": ("audience, offer, budget", "campaign plan: audience, 3 ad texts, visual idea, test budget, how to measure", "knowledge, web_search", "no ad account (by design: the owner uploads); web results taint the request", "under cmo", "spends nothing", "text only", "-", "CAN", N7 + " (ads)", ""),
 "email": ("consented contacts, offers", "newsletter / marketing messages", "messaging, consent check", "one send_message per person (bulk list = CEO's draft_customer_broadcast); reading customer records (outside) blocks queuing until the owner's next message", "under cmo", "outbox, owner approves; opt-out enforced; marketing kind forced", "outbox state in the tool reply", "opt-out / duplicate refused in code", "PARTIAL", a13 + "promises.test.ts; " + a12 + "consent.test.ts", "send_payment_reminder offered (off-role)"),
 "reputation": ("who got the service, review link", "ask every served customer for a review, draft replies", "list_appointments, messaging", "list_appointments is outside text: a review request in the same request is refused; publishing replies needs the CEO + reviews add-on + Google; automatic requests only with the reviews add-on", "under cmo", "outbox; publish_review_reply owner only", "review_asked flag on appointments", "guard refusal text", "PARTIAL", a13 + "crossDept.test.ts (C)", "send_payment_reminder offered (off-role)"),
 "brand": ("what sets the business apart", "positioning and voice", "knowledge", "-", "peer of designer/creative/copywriter/social", "-", "text", "-", "CAN", a12 + "reach.test.ts (reach only)", ""),
 "designer": ("brief, brand kit, photos", "studio design with method, render, critique, one fix", "design, studio", "nothing publishable yet in real runs", "peers creative/copywriter", "owner approves pieces", "measured checks + blind critic", "render/critique failures recorded", "CAN", "7D.3/7D.4 real runs", ""),
 "cso": ("leads, stages, quotes", "route sales work, pipeline picture", "delegate_task, read", "-", "delegates to qualifier, setter, proposals, followup, closer, retention", "-", "action results", "as ceo", "CAN", a12 + "recordCounts.test.ts; " + a13 + "crossDept.test.ts", ""),
 "qualifier": ("leads, need, budget, availability", "rate each lead and UPDATE stage + next follow-up in the record", "read + write records", "leads from the public form / chats are outside text: every update in that request is refused, so via the CEO (fresh specialist turn) it never updates them; works in a direct chat over two owner messages", "under cso", "record edits need no approval", "update_record returns the new data", "'Not done' text; nothing changed", "PARTIAL", N7 + " (qualifier)", "create_payment_request / link offered by write_data (off-role)"),
 "setter": ("availability, service, contact", "offer slots, book after name+phone+choice", "booking", "track N4 owns the full booking path", "under cso", "bookings per the owner's bookings setting", "booking tool returns the stored booking", "conflict refused in code", "CAN", a13 + "bookingRoles.test.ts; " + f12 + "f1-booking", ""),
 "proposals": ("price list, scope", "written quote: scope, price from the list only, terms, validity", "knowledge, read", "cannot save the quote as a record nor send it; followup finds it only if the owner records it", "under cso", "-", "text", "-", "CAN", f12 + "f2-lead-quote", "'payment terms' text only: must name only methods the owner set (decision §3)"),
 "followup": ("overdue leads and quotes", "one follow-up per lead per round, update next date", "read/write records, messaging", "records from outside (forms, chats, agents) block the routine's drafts; no business documents", "under cso; routine", "outbox approval; 3-message cap in rules", "duplicate-to-same-person refused in code", "refusal text", "PARTIAL", a13 + "routineDrafts.test.ts", "send_payment_reminder, create_payment_request offered (off-role)"),
 "closer": ("advantages, common objections", "call script and objection answers", "knowledge", "no lead records (not promised)", "under cso", "-", "text", "-", "CAN", N7 + " (closer)", ""),
 "retention": ("past customers, consent, open complaints", "win-back drafts", "read, messaging, consent", "reading a complaint/outside record blocks queuing until the owner's next message", "under cso", "outbox; marketing kind; opt-out", "outbox reply", "refusal text", "PARTIAL", a13 + "crossDept.test.ts (B)", "send_payment_reminder offered (off-role)"),
 "cxo": ("service cases, notices", "service picture, route to frontdesk/reminders/care/kb", "delegate_task, read", "-", "delegates to frontdesk, reminders, care, kb and template roles", "-", "owner_notified flag in cases", "as ceo", "CAN", a13 + "serviceCases.test.ts", ""),
 "frontdesk": ("services, prices, hours, availability", "answer customers, save the request, book, hand off", "knowledge, records (own), booking, handoff", "tracks N2 (hand-off states) and N4 (booking path) own the open gaps", "customer channels; cxo", "bookings per setting; nothing sent to third parties", "booking/record ids; handoff state", "hand-off with summary", "CAN", a13 + "bookingRoles.test.ts; 7D.16 pilot (4 he cases)", "customer_says_paid notes a claim only (compliant)"),
 "reminders": ("tomorrow's appointments, what to bring", "reminders, arrival confirmation", "list_appointments, knowledge, messaging", "the system prepares the booking reminder itself (booking settings); after list_appointments the agent can queue nothing in a routine", "under cxo; routine", "outbox approval", "reminder_prepared flag; one reminder per booking (dedupe key)", "refusal text", "PARTIAL", a13 + "crossDept.test.ts (C)", "send_payment_reminder offered (off-role)"),
 "care": ("the case, policies", "empathic replies to complaints", "service cases, knowledge, messaging", "service cases are outside text: replies stay text to the owner, queuing waits for the owner's next message", "under cxo", "outbox approval", "case state", "refusal text", "PARTIAL", a13 + "serviceCases.test.ts", "send_payment_reminder offered (off-role)"),
 "kb": ("the business brain", "find gaps/contradictions, propose wording", "knowledge, read", "no tool to write the brain (owner approves and edits)", "under cxo", "owner edits", "text", "-", "CAN", a13 + "promises.test.ts", ""),
 "coo": ("ledger, records", "route operations/finance, money picture", "delegate_task, read, payments read", "-", "delegates to collections, analyst, pricing, suppliers, research, hr, quality", "-", "action results", "as ceo", "CAN", a13 + "ledger.test.ts", "money picture from the ledger (manual + provider); provider is process-global, not per business (N10)"),
 "collections": ("open balances, claims, consent", "polite payment reminders for the open balance", "ledger, messaging", "track N1 owns: taint blocked every reminder in the 7D.16 pilot", "under coo; routine", "outbox approval; owner-only payment decisions", "ledger state in tool reply", "refusal text", "PARTIAL", a13 + "ledger.test.ts; 7D.16 pilot (failed); N1", "CORE payment role: create_payment_link/request + reminders (decision §2-4, N10)"),
 "analyst": ("records, appointments, money", "3-5 insights in numbers", "read", "no documents; numbers only from tools", "under coo; routine", "-", "counts from query_records total/matching", "says when data is missing", "CAN", a12 + "recordCounts.test.ts", ""),
 "pricing": ("price list, money summary, market", "price, package and profitability suggestions", "read, payments_summary, web_search", "PROFITABILITY: no cost field anywhere in the profile (services have price + duration only); cannot change prices (by design)", "under coo", "suggestions only", "text", "-", "PARTIAL", N7 + " (pricing)", ""),
 "suppliers": ("stock app records", "flag low stock, mark ordered, draft supplier order", "read/write records", "no business documents (supplier terms in docs unseen); cannot send the order (draft only); needs a stock app the owner builds", "under coo", "record edits need no approval", "update_record result", "-", "CAN", N7 + " (suppliers)", "create_payment_request / link offered by write_data (off-role; a supplier order is not a customer debt)"),
 "research": ("area, field", "competitor table, 3 opportunities, sources", "web_search, knowledge", "web pages read: nothing else in the whole request can act (proved: the CEO's own action refused)", "under coo", "-", "sources in text", "-", "CAN", N7 + " (research)", ""),
 "hr": ("roles, hours", "job post, interview questions, onboarding plan", "knowledge", "no guidance situation (N6)", "under coo", "-", "text", "-", "CAN", N7 + " (hr)", ""),
 "quality": ("facts, consent, sensitive topics", "check drafts before they go out", "the drafts", "cannot list the outbox (no approvals key) and nothing in the send path routes drafts to it: checks only drafts pasted into its task", "under coo", "-", "text", "-", "PARTIAL", a13 + "promises.test.ts", ""),
}

T = {  # template role index -> generic reading; specific overrides by template key below
 0: ("services, prices, availability", "answer customers, save the request, book (when it has booking)", "knowledge, own records, booking", "track N4 owns booking; template-only business: also the owner-facing agent with the owner toolbox", "manager of the .1/.2 roles; joins service under cxo when the team exists", "bookings per setting", "record/booking ids", "hand-off", "CAN", a13 + "bookingRoles.test.ts"),
}
TPL = {
 "beauty.1": ("tomorrow's appointments, review link", "reminders for tomorrow, one review request per visit", "appointments, messaging", "works from the template's app records entered by the owner; online bookings live in bookings, not the app (instructions point at the app); booking reminders come from the system; a review request after list_appointments is refused in the routine and without the reviews add-on nobody is asked", "under the receptionist / cxo; 2 routines (paused)", "outbox approval", "one reminder per booking (dedupe)", "refusal text", "PARTIAL", N7 + " (beauty .1)"),
 "trades.1": ("open quotes, finished jobs", "one follow-up per quote, review requests for finished jobs", "records, messaging", "quotes are entered by the owner (fine); records from the public form are outside", "routine", "outbox approval", "second contact refused in code", "refusal text", "CAN", N7 + " (trades .1)"),
 "pay.1": ("leads, unpaid invoices / packages", "follow-ups and payment reminders", "ledger, records, messaging", "same guard as collections (N1)", "routine", "outbox approval; owner-only payment decisions", "ledger state", "refusal text", "PARTIAL", a13 + "ledger.test.ts"),
 "fitness.1": ("trial sessions, renewals", "trial reminders, renewals, follow-ups", "records, appointments, messaging, ledger", "FIXED 7D.17-N7 (he): its reminder is now bound to the booking like it-fitness.1 (one reminder, withdrawn on cancel); after list_appointments the routine still queues nothing", "routine", "outbox approval", "one reminder per booking", "refusal text", "PARTIAL", FIX + "; " + a13 + "ledger.test.ts"),
 "stay.0": ("units, stays, policies", "answer guests, take stay requests", "knowledge, own records, stays", "-", "manager / customer channels", "outbox approval", "stay ids", "hand-off", "CAN", a13 + "stayRoles.test.ts"),
 "stay.1": ("arrivals, units", "checked stays, pre-arrival reminder bound to the stay", "stays, messaging", "-", "routine", "outbox approval; fixed-text stay message allowed after list_stays", "every night checked", "refusal text", "CAN", a13 + "stayRoles.test.ts"),
 "stay.2": ("departures", "one review request per stay", "stays, messaging", "-", "routine", "outbox approval", "one per stay", "refusal text", "CAN", a13 + "stayRoles.test.ts"),
}
def tpl_kind(t, i):
    v = t.split("-", 1)[1]
    if i == 0: return "stay.0" if v in ("bnb", "farmstay", "agriturismo") else 0
    if v in ("bnb", "farmstay", "agriturismo"): return f"stay.{i}"
    if v == "beauty": return "beauty.1"
    if v == "trades": return "trades.1"
    if v == "fitness": return "fitness.1"
    return "pay.1"  # freelancer, professional, lessons

def esc(s): return str(s).replace("|", "/").replace("\n", " ")
def tools_cell(r):
    o = r["ownerTools"]; c = r["customerTools"]; rt = r["routineTools"]
    s = f"owner path {len(o)}"
    if c: s += f"; customer {len(c)} ({', '.join(x for x in c if x not in ('search_knowledge','list_apps'))})"
    if rt: s += f"; routine {len(rt)}"
    if r["webSearch"]: s += "; web search"
    return s

head = ("| row | promise (card) | must know | must do | tools needed | keys | real access (measured) | info received | info missing / gap | memory | collaboration | approval | verify / on failure | payments decision | verdict | evidence |\n"
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
out = []
counts = {}
for r in rows:
    if r["kind"] == "role":
        k = r["key"]; know, do, need, gap, collab, appr, ver, fail, verdict, ev, pay = R[k]
    else:
        t, i = r["template"], int(r["key"].rsplit(".", 1)[1])
        kind = tpl_kind(t, i)
        know, do, need, gap, collab, appr, ver, fail, verdict, ev = (T[0] if kind == 0 else TPL[kind])
        pay = "create_payment_request/link + send_payment_reminder (PAYMENT_TEMPLATE_ROLES, N10)" if kind in ("pay.1", "fitness.1") else ("customer_says_paid (claim only)" if r["customerTools"] else ("deposit text: owner's own method only (decision §3)" if kind.__class__ is str and kind.startswith("stay") else ""))
    counts[(r["market"], verdict)] = counts.get((r["market"], verdict), 0) + 1
    mem = "owner prefs (all agents)" + ("; saves/forgets prefs" if "remember_preference" in r["ownerTools"] else "") + ("; customer recall on verified WhatsApp" if r["customerTools"] else "")
    info = "profile, description, owner prefs, shared rules" + (", business brain" if "search_knowledge" in r["ownerTools"] else ", NO business brain")
    out.append("| " + " | ".join(esc(x) for x in [r["id"] + " " + r["name"], r["description"], know, do, need, ",".join(r["toolKeys"]), tools_cell(r), info, gap, mem, collab, appr, f"{ver}; fail: {fail}", pay or "-", f"**{verdict}**", ev]) + " |")

hdr = open(os.path.join(HERE, "AUDIT.header.md")).read()
summary = "\n".join(f"- {m}: " + ", ".join(f"{v} {counts.get((m, v), 0)}" for v in ("CAN", "PARTIAL", "CANNOT")) for m in ("he", "it"))
open(os.path.join(HERE, "AUDIT.md"), "w").write(hdr.replace("{{COUNTS}}", summary) + "\n" + head + "\n" + "\n".join(out) + "\n")
print(summary)
