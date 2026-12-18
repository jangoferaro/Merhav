"""T18: the order of model requests on the real path (scripted capture, scripts/tamar/capture.mts).
For each request: who, stage, pictures; for the designer: is her render in front of her, is the critique, is the
self-look asked, and where her own assessment is recorded. Reads capture JSON only (no model, no network).
Usage: python3 -I order.py <capture dir> [<capture dir> ...]   (each dir: chat-owner-direct.json, chat-stages-off.json, pipeline-off.json)
"""
import json, os, sys

CRIT = ("CRITIQUE", "Last critique (", "Blind first impression:")
def text_of(v):
    return json.dumps(v, ensure_ascii=False)

def render_seen(t):
    # Her render as a picture: a render tool result with its picture, or the fix card's "Your last render" line, or the
    # structured fix step's Picture 1 (the reduced path sends her render as picture 1 of the fix call).
    return ("Rendered portrait" in t and '"type": "image"' in t) or "Your last render (" in t or "Picture 1 is your render" in t or "picture 1 is your render" in t.lower()

def analyse(path):
    d = json.load(open(path))
    rows = []
    first = {"render": None, "critique": None}
    for r in d["requests"]:
        t = text_of(r["messages"])
        row = {"n": r["n"], "who": r["who"], "kind": r["kind"], "stage": r["stage"], "images": r["images"]}
        if r["who"] == "designer":
            rs = render_seen(t)
            cr = any(c in t for c in CRIT) or "THE CRITIQUE" in t
            lk = "Your own look" in t
            schema = text_of(r.get("outputSchema", ""))
            rec = "structured answer field `self` (stored as step self_look after the call)" if '"self"' in schema else ("no tool or field for it" if lk else "-")
            row.update({"render": rs, "critique": cr, "self_look_asked": lk, "assessment_recorded_in": rec})
            if rs and first["render"] is None: first["render"] = r["n"]
            if cr and first["critique"] is None: first["critique"] = r["n"]
        rows.append(row)
    return {"file": path, "notes": [n for n in d["notes"] if n.startswith(("self_look", "status", "turn", "fix", "owner_message"))][:6], "rows": rows, "first_designer_request_with": first}

def table(a):
    out = [f"## {a['file']}", "", "| # | who | kind | stage | pictures | her render | critique | self-look asked | her assessment recorded in |", "|---|---|---|---|---|---|---|---|---|"]
    for r in a["rows"]:
        if r["who"] == "designer":
            out.append(f"| {r['n']} | designer | {r['kind']} | {r['stage']} | {r['images']} | {'yes' if r['render'] else 'no'} | {'yes' if r['critique'] else 'no'} | {'yes' if r['self_look_asked'] else 'no'} | {r['assessment_recorded_in']} |")
        else:
            out.append(f"| {r['n']} | {r['who']} | {r['kind']} | {r['stage']} | {r['images']} | | | | |")
    f = a["first_designer_request_with"]
    same = f["render"] is not None and f["render"] == f["critique"]
    verdict = "no designer request shows her render" if f["render"] is None else ("GUIDED: her render and the critique first reach her in the same request" if same else ("independent window: she sees her render before the critique" if f["critique"] is None or f["render"] < f["critique"] else "the critique reaches her BEFORE her render"))
    out += ["", f"First designer request with her render: {f['render']}; with the critique: {f['critique']}. **{verdict}**.", ""]
    if a["notes"]: out += ["Notes:", *[f"- {n[:220]}" for n in a["notes"]], ""]
    return "\n".join(out), verdict

if __name__ == "__main__":
    summary = []
    for d in sys.argv[1:]:
        for s in ("chat-owner-direct", "chat-stages-off", "pipeline-off"):
            p = os.path.join(d, f"{s}.json")
            if not os.path.exists(p): continue
            a = analyse(p)
            t, v = table(a)
            print(t)
            summary.append((p, v))
    print("## Summary\n")
    for p, v in summary: print(f"- {p}: {v}")
