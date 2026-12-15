"""7D.4 E1: the numbers, from the files the run saved (nothing reconstructed).

    python3 analyze.py <e1-download-dir> <baseline-designer-dir> <out-dir>

Writes retro-in.json (pages for the free technical re-check) and metrics.json.
"""
import glob, json, os, statistics, sys

e1, base, out = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
BRIEFS = ["b01-fuori-orario", "b02-akum", "b03-bekol-shelcha"]
MARKET = {"b01-fuori-orario": ("it", ["120"]), "b02-akum": ("he", ["49"]), "b03-bekol-shelcha": ("he", [])}
load = lambda p: json.load(open(p)) if os.path.exists(p) else None


def renders(turn):
    return [c["input"] for m in turn["appended"] if isinstance(m.get("content"), list) for c in m["content"] if c.get("type") == "tool_use" and c["name"] == "render_still"]


def critic_of(records, media_id=None):
    """The last critique with a judgement (of this picture if given): verdict and mean score."""
    rows = [c for c in records.get("critiques", []) if c.get("judgement") and (media_id is None or c.get("media_id") == media_id)]
    h = records.get("harnessCritique") or {}
    j = json.loads(rows[-1]["judgement"]) if rows else h.get("judgement")
    if not j:
        return None
    scores = [d["score"] for d in j.get("dimensions", []) if d.get("score") is not None]
    return {"verdict": j.get("verdict"), "mean": round(statistics.mean(scores), 2) if scores else None, "n": len(scores)}


rows, retro = [], []
for bid in BRIEFS:
    mk, prices = MARKET[bid]
    # Baseline (7D.3, already paid).
    r = load(f"{base}/{bid}/result.json")
    led = [json.loads(l) for l in open(f"{base}/{bid}/ledger.jsonl")] if os.path.exists(f"{base}/{bid}/ledger.jsonl") else []
    t = load(f"{base}/{bid}/turn.json")
    rs = renders(t) if t else []
    delivered = rs[1] if len(rs) > 1 else (rs[0] if rs else None)  # the third render was refused by the quota
    if delivered:
        retro.append({"key": f"baseline/{bid}", "market": mk, "format": delivered["format"], "html": delivered["html"], "prices": prices})
    rec = load(f"{base}/{bid}/records.json") or {}
    rows.append({"brief": bid, "arm": "baseline", "usd": r and r.get("costUsd"), "seconds": r and r.get("totalSeconds"), "calls": len(led), "in": sum(x.get("in", 0) for x in led), "out": sum(x.get("out", 0) for x in led), "modelRounds": min(len(rs), 2), "localFixes": 0, "critic": critic_of(rec)})
    # Arm A.
    r = load(f"{e1}/A/{bid}/result.json")
    if r:
        t = load(f"{e1}/A/{bid}/turn.json")
        rs = renders(t) if t else []
        if rs:
            retro.append({"key": f"A/{bid}", "market": mk, "format": rs[min(len(rs), 2) - 1]["format"], "html": rs[min(len(rs), 2) - 1]["html"], "prices": prices})
        rows.append({"brief": bid, "arm": "A", "usd": r.get("usd"), "seconds": r.get("totalSeconds"), "calls": r.get("calls"), "in": r.get("in"), "out": r.get("out"), "byRole": r.get("byRole"), "modelRounds": min(len(rs), 2), "localFixes": 0, "critic": critic_of(load(f"{e1}/A/{bid}/records.json") or {}), "error": r.get("error")})
    # Arm B (one director call per brief, shared by both builders: its cost is split in the brief's total).
    r = load(f"{e1}/B/{bid}/result.json")
    if r:
        for i in r.get("implementers", []):
            tag = (i.get("unit") or "").split("/")[-1] or i.get("model")
            html = next((open(p).read() for p in [f"{e1}/B/{bid}/{tag}/round2.html", f"{e1}/B/{bid}/{tag}/round1.html"] if os.path.exists(p)), None)
            if html:
                retro.append({"key": f"B-{tag}/{bid}", "market": mk, "format": "portrait", "html": html, "prices": prices})
            c = i.get("critique") or {}
            j = c.get("judgement") or {}
            sc = [d["score"] for d in j.get("dimensions", []) if d.get("score") is not None]
            rows.append({"brief": bid, "arm": f"B-{tag}", "builderModel": i.get("model"), "techPassedInRun": i.get("techPassed"), "modelRounds": i.get("modelRounds"), "localFixes": i.get("localFixes"), "seconds": round((i.get("ms") or 0) / 1000), "critic": {"verdict": j.get("verdict"), "mean": round(statistics.mean(sc), 2) if sc else None, "n": len(sc)} if j else ({"error": c.get("error")} if c else None), "error": i.get("error")})
        rows.append({"brief": bid, "arm": "B-total", "usd": r.get("usd"), "seconds": r.get("totalSeconds"), "calls": r.get("calls"), "in": r.get("in"), "out": r.get("out"), "byRole": r.get("byRole"), "directionProblems": r.get("directionProblems"), "chosen": r.get("chosen"), "specChars": r.get("specChars"), "directorReused": r.get("directorReused"), "reuse": {k: (r.get("reuse") or {}).get(k) for k in ["techPassed", "modelRounds", "localFixes", "error"]}, "error": r.get("error")})

json.dump(retro, open(f"{out}/retro-in.json", "w"), ensure_ascii=False)
json.dump(rows, open(f"{out}/metrics.json", "w"), ensure_ascii=False, indent=1)
print(f"{len(rows)} rows, {len(retro)} pages for the re-check")
