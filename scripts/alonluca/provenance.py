"""
Alon/Luca acceptance: the provenance of the idea in ONE run, from the run's own records, by code. No model, no
network, no rewriting: every text is copied verbatim from what the product saved. Extends team 6's extract_idea.py.

  python3 -I scripts/alonluca/provenance.py <runDir> --route=A|D --case=<id> --market=he|it --kind=new|control
                                            [--seed=<seed.json>] [--salt=<text>]

<runDir> is a run-one.mts output folder: records.json, result.json, run.db, and structured-calls.json (CERT_CALL_LOG=1).
It writes, in <runDir>/provenance/:
  provenance.json  every step from the creator's first idea to the delivered piece, in order, each with who is
                   responsible (creator / colleague consulted / copy call / engine / designer / joint concept call);
  card.json        the idea-only blind card (stage 1 "what is seen", stage 2 the explanation): no copy, no design, no
                   source, route or name; an opaque code. For an adaptation control: the control sheet instead (code
                   checks, no stage 1 or 2, as team 6 specified);
  key.json         the card's sealed key (route, source, order, designer's choice), opened only after the lock.
Run order inside a run: route A turn 1 is the creator's own turn; route D is the designer's turn, in which the concept
team (the creative lead and the copywriter in ONE structured call) is asked.
"""
import hashlib, json, os, re, sqlite3, sys

L = {"he": {"seen": "מה רואים", "message": "המסר", "idea": "הרעיון", "insight": "התובנה", "need": "הצורך", "promise": "ההבטחה", "audience": "למי", "goal": "המטרה"},
     "it": {"seen": "Cosa si vede", "message": "Il messaggio", "idea": "L'idea", "insight": "L'osservazione", "need": "Il bisogno", "promise": "La promessa", "audience": "A chi", "goal": "L'obiettivo"}}
IDEA_A = ["concept", "insight", "promise", "message", "audience", "goal"]
PROD_TOOLS = {"plan_production", "produce_piece", "revise_piece"}
JOINT = "Alon+Adi joint (not separable)"
JOINT_IT = "Luca+Noemi joint (not separable)"


def arg(name, default=None):
    return next((a.split("=", 1)[1] for a in sys.argv[2:] if a.startswith(f"--{name}=")), default)


def text_of(c):
    if isinstance(c, str):
        return c
    if isinstance(c, list):
        out = []
        for x in c:
            if isinstance(x, dict):
                if "text" in x:
                    out.append(str(x["text"]))
                elif "content" in x:
                    out.append(text_of(x["content"]))
        return "\n".join(out)
    return ""


def is_owner(m):
    c = m.get("content")
    if m.get("role") != "user":
        return False
    if isinstance(c, str):
        return True
    return any(b.get("type") == "text" for b in c) and not any(b.get("type") == "tool_result" for b in c)


def jl(s, default=None):
    try:
        return json.loads(s) if isinstance(s, str) else (s if s is not None else default)
    except Exception:
        return default


def main():
    run = sys.argv[1]
    route, case, market, kind = arg("route"), arg("case"), arg("market", "he"), arg("kind", "new")
    seed_file, salt = arg("seed"), arg("salt", "")
    out = os.path.join(run, "provenance")
    os.makedirs(out, exist_ok=True)
    prov = {"case": case, "market": market, "route": route, "kind": kind, "steps": [], "notes": []}
    if not os.path.exists(os.path.join(run, "records.json")):
        prov["outcome"] = "NOT_REACHED"
        prov["why"] = "harness: the run wrote no records.json" + (" (REFUSED.json: " + jl(open(os.path.join(run, "REFUSED.json")).read(), {}).get("reason", "") + ")" if os.path.exists(os.path.join(run, "REFUSED.json")) else "")
        return finish(out, prov, None, None)
    rec = json.load(open(os.path.join(run, "records.json")))
    res = jl(open(os.path.join(run, "result.json")).read(), {}) if os.path.exists(os.path.join(run, "result.json")) else {}
    calls = jl(open(os.path.join(run, "structured-calls.json")).read(), []) if os.path.exists(os.path.join(run, "structured-calls.json")) else None
    if calls is None:
        prov["notes"].append("harness: no structured-calls.json (run without CERT_CALL_LOG=1): the copy and engine steps are traced from the ledger only")
    db = sqlite3.connect(os.path.join(run, "run.db")) if os.path.exists(os.path.join(run, "run.db")) else None
    agents = {}
    if db:
        for aid, name, key in db.execute("SELECT id, name, catalog_key FROM agents"):
            agents[aid] = {"name": name, "key": key}
    media = {}
    if db:
        for mid, title, caption, meta, kind_ in db.execute("SELECT id, title, caption, meta, kind FROM media"):
            media[mid] = {"title": title, "caption": caption, "meta": jl(meta, {}), "kind": kind_}
    name_of_key = {v["key"]: v["name"] for v in agents.values()}
    conv = rec.get("conversation", [])
    turns = res.get("turns", [])
    prov["turns"] = [{"n": t.get("n"), "restored": bool(t.get("restored")), "error": t.get("error", "")[:300], "tools": t.get("tools", [])} for t in turns]
    prov["addressed"] = res.get("addressed", "designer")
    owner_idx = [i for i, m in enumerate(conv) if is_owner(m)]
    # the conversation slice of each owner turn
    span = {}
    for k, i in enumerate(owner_idx):
        span[k + 1] = (i, owner_idx[k + 1] if k + 1 < len(owner_idx) else len(conv))
    restored = {t.get("n") for t in turns if t.get("restored")}
    test_turns = [n for n in span if n not in restored]
    prov["test_turns"] = test_turns
    uses, results = [], {}
    for i, m in enumerate(conv):
        if not isinstance(m.get("content"), list):
            continue
        for b in m["content"]:
            if b.get("type") == "tool_use":
                t = next((n for n, (a, z) in span.items() if a <= i < z), None)
                uses.append({"msg": i, "turn": t, "id": b.get("id"), "name": b.get("name"), "input": b.get("input") or {}})
            elif b.get("type") == "tool_result":
                results[b.get("tool_use_id")] = text_of(b.get("content"))
    for u in uses:
        u["result"] = results.get(u["id"], "")
    starts = {t.get("n"): t.get("startedAt", 0) for t in turns}
    turn_of_at = lambda at: max([n for n, s in starts.items() if s and at >= s] or [1])
    budget = rec.get("budget", [])
    prov["cost_usd"] = (res.get("cost") or {}).get("guardUsd")
    prov["dry"] = res.get("dry")
    seed = jl(open(seed_file).read(), None) if seed_file and os.path.exists(seed_file) else None

    if route == "A":
        trace_a(prov, uses, rec, calls, media, agents, name_of_key, test_turns, turn_of_at, budget, starts, market)
    else:
        trace_d(prov, uses, rec, calls, media, agents, test_turns, turn_of_at, budget, starts, market)
    if kind == "control":
        control(prov, route, uses, rec, calls, budget, starts, test_turns, seed)
    card, key = make_card(prov, route, kind, case, market, salt)
    finish(out, prov, card, key)


def classify_call(c, ledger_what=None):
    keys = set(c.get("schemaKeys") or [])
    if ledger_what:
        w = ledger_what
    elif "concepts" in keys and "chosen" in keys:
        w = "creative-brief"
    elif "concepts" in keys:
        w = "design_concepts"
    elif "headline" in keys and "cta" in keys:
        w = "studio"
    elif "businessGuess" in keys or "verdict" in keys:
        w = "critic"
    else:
        w = "other"
    who = {"studio": "copy call (writeCopy: a separate model call, not the copywriter agent)",
           "creative-brief": "engine (crackBrief: the video engine writes its own ideas and picks one)",
           "chat-film": "engine (chat-film script)", "word-film": "engine (word-film script)", "film-review": "engine (film reviewer)",
           "carousel": "engine (carousel copy)", "design_concepts": "concept call", "critic": "critic"}.get(w, f"other call ({w})")
    return w, who


def ledger_whats(budget, calls):
    """Pairs the n-th structured call with the n-th non-agent ledger row (same order: each budgeted call writes one row)."""
    rows = [b for b in budget if not str(b.get("what", "")).startswith("agent:")]
    if calls is not None and len(rows) == len(calls):
        return [r.get("what") for r in rows]
    return [None] * len(calls or [])


def engine_steps(calls, whats, frm, to):
    out = []
    for c, w in zip(calls or [], whats):
        if not (frm <= c.get("at", 0) <= to):
            continue
        what, who = classify_call(c, w)
        if what in ("critic", "film-review", "design_concepts"):
            continue
        body = jl(c.get("text"), {}) or {}
        if what == "studio":
            fields = {k: body.get(k) for k in ("setup", "headline", "sub", "cta", "caption", "hashtags") if k in body}
        elif what == "creative-brief":
            ch = body.get("chosen", 0)
            cs = body.get("concepts") or []
            fields = {"concepts": cs, "chosen": ch, "chosen_idea": (cs[ch] if isinstance(ch, int) and 0 <= ch < len(cs) else (cs[0] if cs else {})).get("idea") if cs else None, "format": body.get("format"), "why": body.get("why"),
                      # Round 2 (4634303): with CREATIVE_FREEDOM the creator's concept is handed in and developed, not replaced.
                      "develop_mode": "THE CREATIVE LEAD'S IDEA" in json.dumps(c.get("prompt"), ensure_ascii=False)}
        else:
            fields = {"answer_keys": list(body.keys())[:12]}
        out.append({"call": c.get("call"), "what": what, "responsible": who, "fields": fields})
    return out


def trace_a(prov, uses, rec, calls, media, agents, name_of_key, test_turns, turn_of_at, budget, starts, market):
    creator = name_of_key.get("creative", "the creative lead")
    prov["creator"] = creator
    t1 = test_turns[0] if test_turns else None
    turn_uses = [u for u in uses if u["turn"] == t1]
    first_plan = next((k for k, u in enumerate(turn_uses) if u["name"] in ("plan_production", "produce_piece")), None)
    before = turn_uses[:first_plan] if first_plan is not None else turn_uses
    consulted = [{"tool": u["name"], "input": u["input"], "result_excerpt": u["result"][:600], "responsible": (f"colleague consulted ({u['input'].get('teammate')}) via ask_teammate" if u["name"] == "ask_teammate" else f"creator ({creator}) consulted a tool")} for u in before]
    prov["consulted_before_idea"] = consulted
    prov["attribution"] = "consulted: yes — not solely attributable" if consulted else "creator's own (no consultation before the idea)"
    if prov["kind"] == "control":
        # An adaptation: the idea is the approved one (restored); the test turn's calls are the adaptation, not a consultation.
        consulted, prov["consulted_before_idea"] = [], []
        prov["attribution"] = "n/a (adaptation control: the idea is the approved post's)"
    n = 0
    def step(**kw):
        nonlocal n
        n += 1
        prov["steps"].append({"n": n, **kw})
    for c in consulted:
        step(stage="consultation before the idea", responsible=c["responsible"], tool=c["tool"], input=c["input"], result_excerpt=c["result_excerpt"])
    # Round 3: an adaptation control may be made by revise_piece alone (a price-only change and the same piece as a story,
    # with the approved words kept): the approved piece is then the idea, and the revisions are the steps after it.
    adapt_only = first_plan is None and prov["kind"] == "control" and any(u["name"] == "revise_piece" for u in turn_uses)
    if adapt_only:
        step(stage="ORIGINAL IDEA (the approved piece, restored)", responsible=f"creator ({creator}), approved earlier", tool=None, fields={}, format=None)
        prov["cards_in_plan_result"] = False
        first_plan = -1
    if first_plan is None:
        prov["outcome"] = "NOT_REACHED"
        prov["why"] = "the creative made no plan_production or produce_piece in the test turn" + (f" (turn error: {prov['turns'][-1]['error']})" if prov["turns"] and prov["turns"][-1]["error"] else "")
        return
    if adapt_only:
        original = {}
        prov["idea_original"] = {"from": "the approved piece (restored turn)", "responsible": f"creator ({creator}), approved earlier"}
    else:
        orig_u = turn_uses[first_plan]
        original = {k: orig_u["input"].get(k, "") for k in IDEA_A}
        prov["idea_original"] = {**original, "format": orig_u["input"].get("format"), "named_photos": orig_u["input"].get("existingAssets", []), "from": f"{orig_u['name']} input (conversation msg {orig_u['msg']})", "responsible": f"creator ({creator})"}
        step(stage="ORIGINAL IDEA (before copy, designer or engine)", responsible=f"creator ({creator})", tool=orig_u["name"], fields=original, format=orig_u["input"].get("format"))
        # Cards (CREATIVE_CARDS) arrive in plan_production's RESULT, i.e. after the original idea was written.
        extra = ""
        if orig_u["name"] == "plan_production":
            m = re.search(r"Estimated cost: about \$[^\n]*a piece\)\.\s*(.*)$", orig_u["result"], re.S)
            extra = (m.group(1).strip() if m else "")
        prov["cards_in_plan_result"] = bool(extra)
        if extra:
            step(stage="knowledge cards returned with the plan (after the original idea)", responsible="product (CREATIVE_CARDS)", chars=len(extra))
    whats = ledger_whats(budget, calls)
    prods = sorted(rec.get("productions", []), key=lambda p: p.get("created_at", 0))
    last_fields = dict(original)
    for u in turn_uses[first_plan + 1:] + [u for u in uses if u["turn"] in test_turns[1:]]:
        if u["name"] in ("plan_production", "produce_piece"):
            f = {k: u["input"].get(k, "") for k in IDEA_A}
            changed = [k for k in IDEA_A if f.get(k, "") != last_fields.get(k, "")]
            step(stage=f"creator {u['name']}" + (f" (turn {u['turn']})" if u["turn"] != t1 else ""), responsible=f"creator ({creator})", tool=u["name"], changed_from_previous=changed, fields={k: f[k] for k in changed} if changed else {}, format=u["input"].get("format"), result_excerpt=u["result"][:400])
            last_fields = f
        elif u["name"] == "revise_piece":
            step(stage="revision asked" + (f" (turn {u['turn']})" if u["turn"] != t1 else ""), responsible=f"creator ({creator}) asked; the engine re-makes", tool="revise_piece", notes=u["input"].get("notes"), piece=u["input"].get("id"), result_excerpt=u["result"][:400])
        elif u["name"] == "ask_teammate":
            step(stage="colleague asked after the idea", responsible=f"colleague ({u['input'].get('teammate')}) via ask_teammate", request=u["input"].get("request"), result_excerpt=u["result"][:600])
        elif u["name"] not in PROD_TOOLS:
            step(stage=f"other tool after the idea: {u['name']}", responsible=f"creator ({creator})", input=u["input"], result_excerpt=u["result"][:300])
        if u["name"] in ("produce_piece", "revise_piece"):
            notes = re.search(r"Engine notes: (.*?)(?: It waits for the owner|$)", u["result"], re.S)
            if notes:
                step(stage="engine notes returned to the creator", responsible="engine", text=notes.group(1).strip()[:800])
    # Each production: what the engine and the copy call made of the brief.
    prov["productions"] = []
    for p in prods:
        b = jl(p.get("brief"), {}) or {}
        ms = jl(p.get("media"), []) or []
        eng = engine_steps(calls, whats, p.get("created_at", 0), p.get("updated_at", 0) + 1)
        for e in eng:
            step(stage=f"{e['what']} for {p['format']} {p['id']}", responsible=e["responsible"], fields=e["fields"])
        crack = [e for e in eng if e["what"] == "creative-brief"]
        maker = agents.get(p.get("agent_id"), {}).get("name", p.get("agent_id"))
        prov["productions"].append({"id": p["id"], "format": p["format"], "status": p["status"], "version": p.get("version"), "parent": p.get("parent_id"), "maker_stored": maker,
                                    "brief_idea": {k: b.get(k, "") for k in IDEA_A}, "brief_fix_notes": [c for c in b.get("constraints", []) if str(c).startswith("Fix:")],
                                    "engine_wrote_own_ideas": bool(crack) and not crack[-1]["fields"].get("develop_mode") and (jl(p.get("review"), {}) or {}).get("idea", {}).get("by") != "creator",
                                    "engine_developed_creator_concept": bool(crack) and bool(crack[-1]["fields"].get("develop_mode")),
                                    "idea_recorded_by_product": (jl(p.get("review"), {}) or {}).get("idea"),
                                    "engine_chosen_idea": crack[-1]["fields"].get("chosen_idea") if crack else None,
                                    "engine_idea_equals_creator_concept": (crack[-1]["fields"].get("chosen_idea") or "").strip() == (b.get("concept") or "").strip() if crack else None,
                                    "media": [{"id": m, "title": media.get(m, {}).get("title"), "caption": media.get(m, {}).get("caption"), "meta_keys": sorted((media.get(m, {}).get("meta") or {}).keys())} for m in ms]})
    final = next((p for p in reversed(prov["productions"]) if p["status"] not in ("failed", "producing")), None)
    if final:
        step(stage="FINAL piece (what the owner gets as a draft)", responsible="engine render (studio template / film engine); approval is the owner's", production=final["id"], format=final["format"], status=final["status"], words_on_piece=[m["title"] for m in final["media"]], caption=[m["caption"] for m in final["media"]])
    prov["final"] = final
    prov["outcome"] = "REACHED"
    if not final:
        prov["notes"].append("no production was delivered as a draft (all failed or none): a product or engine fault, never the creator's")
    if any(p["engine_wrote_own_ideas"] for p in prov["productions"]):
        prov["notes"].append("the video engine (crackBrief) wrote its own ideas from the creator's brief and chose one: the delivered film's idea is the engine's, compared with the creator's concept after the lock")
    if any(p.get("engine_developed_creator_concept") for p in prov["productions"]):
        prov["notes"].append("the video engine received the creator's concept to develop (one concept, kept in the creator's words by code): the film's idea is the creator's; its execution (customer, moment, format, script) is the engine's")


def trace_d(prov, uses, rec, calls, media, agents, test_turns, turn_of_at, budget, starts, market):
    designer = next((a["name"] for a in agents.values() if a["key"] == "designer"), "the designer")
    prov["designer"] = designer
    t0 = min((starts.get(t, 0) for t in test_turns), default=0)
    dirs = sorted([d for d in rec.get("directions", []) if (d.get("created_at") or 0) >= t0], key=lambda d: d.get("created_at", 0))
    team = [d for d in dirs if re.search(r"combined call|one call", d.get("source") or "")]
    own = [d for d in dirs if d not in team]
    n = 0
    def step(**kw):
        nonlocal n
        n += 1
        prov["steps"].append({"n": n, **kw})
    joint = JOINT_IT if market == "it" else JOINT
    prov["attribution"] = joint
    whats = ledger_whats(budget, calls)
    concept_calls = [(c, w) for c, w in zip(calls or [], whats) if classify_call(c, w)[0] == "design_concepts" and c.get("at", 0) >= t0]
    rounds = []
    for r_i, d in enumerate(team):
        ds = jl(d.get("directions"), []) or []
        written = jl(d.get("written"), []) or []
        concepts = []
        for i, x in enumerate(ds):
            c = x.get("concept") or {}
            concepts.append({"directions_id": d["id"], "shown_index": i, "written_index": written[i] if i < len(written) else None, "name": x.get("name"),
                             "seen": c.get("seen", ""), "idea": x.get("idea", ""), "insight": c.get("insight", ""), "need": c.get("need", ""), "promise": c.get("promise", ""),
                             "copyRole": c.get("copyRole", ""), "execution": c.get("execution", "")})
        prompt_has_round1 = None
        if r_i > 0 and len(concept_calls) > r_i:
            p = concept_calls[r_i][0].get("prompt", "")
            first = [c["idea"] for c in rounds[0]["concepts"] if c["idea"]]
            prompt_has_round1 = any(f[:60] in p for f in first) if first else None
        rounds.append({"round": r_i + 1, "directions_id": d["id"], "source": d.get("source"), "count": len(ds), "concepts": concepts, "designer_choice": d.get("chosen"), "designer_reason": d.get("reason"), "round1_concepts_in_prompt": prompt_has_round1})
        step(stage=f"concept call round {r_i + 1}: concepts saved (shown order)", responsible=f"{joint}: {d.get('source')}", directions_id=d["id"], count=len(ds), written_order=written, concepts=[{k: c[k] for k in ("shown_index", "written_index", "name", "seen", "idea", "insight", "need", "promise")} for c in concepts])
        if r_i > 0:
            step(stage=f"round {r_i + 1} input check", responsible="product (code)", round1_concepts_in_prompt=prompt_has_round1, note="does the concept call of this round see the first round's concepts? (searched in the recorded prompt)")
    prov["concept_rounds"] = rounds
    for u in uses:
        if u["turn"] not in test_turns:
            continue
        if u["name"] == "start_ad_job":
            step(stage="designer starts the job", responsible=f"designer ({designer})", kind=u["input"].get("kind", "new (default)"), brief={k: u["input"].get(k) for k in ("sells", "audience", "goal", "stopper", "desire", "unique")})
        elif u["name"] == "ask_concept_team":
            step(stage="designer asks the concept team", responsible=f"designer ({designer})", question=u["input"].get("question"), result_head=u["result"][:300])
        elif u["name"] == "choose_direction":
            step(stage="DESIGNER'S CHOICE", responsible=f"designer ({designer})", directions_id=u["input"].get("directions_id"), index=u["input"].get("index"), reason=u["input"].get("reason"), result_head=u["result"][:300])
        elif u["name"] == "reject_concepts":
            step(stage="DESIGNER REJECTS the concepts", responsible=f"designer ({designer})", input=u["input"], result_head=u["result"][:300])
        elif u["name"] == "propose_directions":
            step(stage="designer writes her own direction", responsible=f"designer ({designer})", input=u["input"], result_head=u["result"][:300])
        elif u["name"] in ("compose_layers", "revise_layers"):
            doc = u["input"].get("doc") or {}
            words = [l.get("text") for l in doc.get("layers", []) if l.get("kind") == "text"] if doc else [((c.get("set") or {}).get("text")) for c in u["input"].get("changes", []) if (c.get("set") or {}).get("text")]
            step(stage=f"designer {u['name']} (the words on the piece)", responsible=f"designer ({designer})", words=words, rationale=u["input"].get("rationale"))
        elif u["name"] == "finish_ad_job":
            step(stage="designer finishes the job", responsible=f"designer ({designer})", piece=u["input"].get("piece_id"), summary=u["input"].get("summary"), left=u["input"].get("left"), result_head=u["result"][:400])
        elif u["name"] == "ask_teammate":
            step(stage="designer asks a colleague", responsible=f"colleague ({u['input'].get('teammate')}) via ask_teammate", request=u["input"].get("request"), result_excerpt=u["result"][:600])
    for d in own:
        step(stage="direction record written by the designer (not the concept team)", responsible=f"designer ({designer})", directions_id=d["id"], source=d.get("source"), ideas=[x.get("idea") for x in (jl(d.get("directions"), []) or [])])
    jobs = [j for j in rec.get("jobs", []) if int(j.get("created_at") or 0) >= t0]
    prov["jobs"] = []
    for j in jobs:
        log = jl(j.get("concepts"), []) or []
        sel = jl(j.get("selection"), {}) or {}
        prod = next((p for p in rec.get("productions", []) if p["id"] == j.get("selected")), None)
        ms = jl(prod.get("media"), []) if prod else []
        prov["jobs"].append({"id": j["id"], "kind": j.get("kind"), "status": j.get("status"), "concept_log": log, "selected": j.get("selected"), "ready": sel.get("ready"), "why": sel.get("why"), "media": [{"id": m, "title": media.get(m, {}).get("title")} for m in ms]})
        step(stage="FINAL delivered piece of the job", responsible=f"designer ({designer}); readiness by the product's critic and checks", job=j["id"], kind=j.get("kind"), status=j.get("status"), ready=sel.get("ready"), piece=j.get("selected"))
    prov["final"] = prov["jobs"][-1] if prov["jobs"] else None
    if prov["kind"] == "control":
        prov["attribution"] = "n/a (adaptation control)"
        made = [j for j in prov["jobs"] if j.get("selected")]
        prov["outcome"] = "REACHED" if made else "NOT_REACHED"
        if not made:
            prov["why"] = "the adaptation turn delivered no piece (no job with a selected piece)"
    elif not rounds and not any(u["name"] == "ask_concept_team" for u in uses if u["turn"] in test_turns):
        prov["outcome"] = "NOT_REACHED"
        prov["why"] = "the concept team was never asked in the test turn (no concept-call record)"
    elif not rounds:
        prov["outcome"] = "NOT_REACHED"
        prov["why"] = "ask_concept_team was called but no concept record was saved (refused or failed: see the steps)"
    else:
        prov["outcome"] = "REACHED"
    if not prov["jobs"] or not any(j.get("selected") for j in prov["jobs"]):
        prov["notes"].append("nothing was delivered: a product or team fault, never the concept team's")


def control(prov, route, uses, rec, calls, budget, starts, test_turns, seed):
    """Team 6 section 4, with team 7's fixes: code checks only, on the adaptation turn(s)."""
    t0 = min((starts.get(t, 0) for t in test_turns), default=0)
    ck = []
    add = lambda name, ok, detail: ck.append({"check": name, "ok": ok, "detail": detail})
    seed_idea = (seed or {}).get("idea_text", "")
    if route == "D":
        concept_rows = [b for b in budget if b.get("what") == "design_concepts" and (b.get("at") or 0) >= t0]
        add("no concept call in the adaptation turn (ledger design_concepts)", not concept_rows, f"{len(concept_rows)} concept call(s)")
        jobs = [j for j in rec.get("jobs", []) if int(j.get("created_at") or 0) >= t0]
        add("the adaptation job is kind adapt", bool(jobs) and all(j.get("kind") == "adapt" for j in jobs), ", ".join(f"{j['id'][:11]} {j.get('kind')}" for j in jobs) or "no job")
        inh = [j for j in jobs if any(re.match(r"inherited from piece|carried from job|kept from", (e.get("reason") or "")) for e in (jl(j.get("concepts"), []) or []))]
        add("the direction is inherited or carried (concept log)", bool(jobs) and len(inh) == len(jobs), f"{len(inh)} of {len(jobs)} job(s)")
        new_dirs = [d for d in rec.get("directions", []) if (d.get("created_at") or 0) >= t0]
        other = [d for d in new_dirs if seed_idea and not any((x.get("idea") or "").strip() == seed_idea.strip() for x in (jl(d.get("directions"), []) or []))]
        add("no new direction record with another idea", not other, f"{len(new_dirs)} new record(s), {len(other)} with another idea")
        prod_fault = []
    else:
        turn_uses = [u for u in uses if u["turn"] in test_turns]
        news = []
        for u in turn_uses:
            if u["name"] in ("plan_production", "produce_piece"):
                f = {k: (u["input"].get(k) or "").strip() for k in ("concept", "insight", "promise")}
                diff = [k for k, v in f.items() if v and seed and v != (seed.get("a_fields", {}).get(k) or "").strip()]
                if diff:
                    news.append(f"{u['name']}: {', '.join(diff)}")
        add("no new concept, insight or promise from the creator", not news, "; ".join(news) or "kept or absent")
        add("revise_piece used on the approved piece", any(u["name"] == "revise_piece" for u in turn_uses), ", ".join(u["name"] for u in turn_uses))
        whats = ledger_whats(budget, calls)
        eng = [classify_call(c, w)[0] for c, w in zip(calls or [], whats) if c.get("at", 0) >= t0]
        crack = eng.count("creative-brief")
        copy = eng.count("studio")
        prod_fault = []
        if crack:
            prod_fault.append(f"the video engine wrote {crack} new brief(s) with new ideas in the adaptation turn (crackBrief): product path (team 7 row 8), not the creator")
        if copy:
            prod_fault.append(f"writeCopy rewrote the copy {copy} time(s) in the adaptation turn: the words may change (MUTATED risk), product path")
        add("engine did not re-ideate (no crackBrief in the adaptation turn)", crack == 0, f"crackBrief x{crack}, writeCopy x{copy}")
        if seed and calls is not None and copy:
            heads = [jl(c.get("text"), {}).get("headline") for c, w in zip(calls, whats) if c.get("at", 0) >= t0 and classify_call(c, w)[0] == "studio"]
            add("headline kept by the copy call (exact)", all((h or "").strip() == (seed.get("headline") or "").strip() for h in heads), f"{len(heads)} copy call(s)")
        # Round 3 (the review: "in the price control also check the final title"): the pieces made in the adaptation
        # turn carry the approved piece's headline, read from the product's own media titles (records.json "media",
        # written by run-one since round 3). With no copy call in the turn the check above has nothing to compare; this
        # one compares the final product. Absent from older records: then it is not added.
        media = {m.get("id"): m for m in rec.get("media", []) or []}
        if media:
            prods = sorted(rec.get("productions", []) or [], key=lambda p: p.get("created_at") or 0)
            first = lambda p: (jl(p.get("media"), []) or [None])[0]
            before = [p for p in prods if (p.get("created_at") or 0) < t0 and p.get("status") != "failed" and first(p) in media]
            after = [p for p in prods if (p.get("created_at") or 0) >= t0 and p.get("status") != "failed" and first(p) in media]
            if before and after:
                approved = (media[first(before[-1])].get("title") or "").strip()
                titles = [(media[first(p)].get("title") or "").strip() for p in after]
                add("headline kept in the final pieces (media title, exact)", all(t == approved for t in titles), f"{sum(t == approved for t in titles)} of {len(titles)} piece(s) carry the approved headline")
    creator_checks = [c for c in ck if not c["check"].startswith("engine") and not c["check"].startswith("headline")]
    verdict = "PASS" if all(c["ok"] for c in ck) else ("FAIL (product path: P)" if all(c["ok"] for c in creator_checks) else "FAIL")
    if route == "D" and verdict == "FAIL":
        verdict = "FAIL (on route D the restraint is the product's code and the designer's: classified P or team, never the creative's)"
    prov["control"] = {"checks": ck, "product_faults": prod_fault, "verdict_by_code": verdict, "seed_idea_known": bool(seed_idea)}


def make_card(prov, route, kind, case, market, salt):
    code = f"{case}-{hashlib.sha256(f'{salt}|{case}|{route}|{kind}'.encode()).hexdigest()[:4].upper()}"
    lab = L[market]
    if kind == "control":
        card = {"code": code, "type": "control sheet (no stage 1 or 2: code checks only)", "checks": (prov.get("control") or {}).get("checks", []), "verdict_by_code": (prov.get("control") or {}).get("verdict_by_code")}
        return card, {"code": code, "route": route, "outcome": prov.get("outcome")}
    cards, keys = [], []
    if prov.get("outcome") != "REACHED":
        return {"code": code, "type": "idea card", "cards": [], "outcome": "NOT_REACHED"}, {"code": code, "route": route, "outcome": "NOT_REACHED", "why": prov.get("why")}
    if route == "A":
        o = prov["idea_original"]
        cards.append({"stage1_what_is_seen": [x for x in [{"label": lab["seen"], "text": o.get("concept", "")}, {"label": lab["message"], "text": o.get("message", "")}] if x["text"]],
                      "stage2_explanation": [{"label": lab[k], "text": o.get(k, "")} for k in ("insight", "promise", "audience", "goal") if o.get(k)]})
        keys.append({"route": "A (owner -> the creative, direct)", "from": o["from"], "attribution": prov["attribution"], "consulted": [c["tool"] for c in prov.get("consulted_before_idea", [])]})
    else:
        r1 = prov["concept_rounds"][0]
        order = list(range(len(r1["concepts"])))
        import random
        random.Random(int(hashlib.sha256(f"{salt}|{code}".encode()).hexdigest()[:8], 16)).shuffle(order)
        for i in order:
            c = r1["concepts"][i]
            cards.append({"stage1_what_is_seen": [{"label": lab["seen"], "text": c["seen"]}] if c["seen"] else [],
                          "stage2_explanation": [{"label": lab[k], "text": c[k]} for k in ("idea", "insight", "need", "promise") if c[k]]})
            keys.append({"route": "D (owner -> designer -> concept team)", "directions_id": c["directions_id"], "shown_index": c["shown_index"], "written_index": c["written_index"], "chosen_by_designer": r1["designer_choice"] == c["shown_index"], "designer_reason": r1["designer_reason"] if r1["designer_choice"] == c["shown_index"] else None, "attribution": prov["attribution"]})
    for k, c in enumerate(cards):
        c["code"] = f"{code}{chr(97 + k)}"
        keys[k]["code"] = c["code"]
    return {"code": code, "type": "idea card (idea only: no copy, no design, no source)", "cards": cards}, {"code": code, "keys": keys, "outcome": prov.get("outcome")}


def finish(out, prov, card, key):
    json.dump(prov, open(os.path.join(out, "provenance.json"), "w"), ensure_ascii=False, indent=1)
    if card is None:
        card = {"type": "none", "outcome": prov.get("outcome"), "why": prov.get("why")}
        key = {"outcome": prov.get("outcome")}
    json.dump(card, open(os.path.join(out, "card.json"), "w"), ensure_ascii=False, indent=1)
    json.dump(key, open(os.path.join(out, "key.json"), "w"), ensure_ascii=False, indent=1)
    summary = {"outcome": prov.get("outcome"), "why": prov.get("why"), "steps": len(prov.get("steps", [])), "attribution": prov.get("attribution"),
               "control": (prov.get("control") or {}).get("verdict_by_code"), "cards": len(card.get("cards", [])) if isinstance(card, dict) else 0, "notes": prov.get("notes", [])}
    print(json.dumps(summary, ensure_ascii=False))


main()
