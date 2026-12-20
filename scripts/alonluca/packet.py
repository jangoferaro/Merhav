"""
Alon/Luca acceptance: the blind review packets, one per creative case, from the runs' idea cards (provenance.py).
Both routes' cards of a case go into ONE packet, shuffled, each under a new opaque code; nothing on a card says its
route, source, round or the designer's choice. The key (codes -> run, route, card key) is written apart, sealed until
the lock. Controls get no packet (their sheet is code checks). No model, no network.

  python3 -I scripts/alonluca/packet.py <runsDir> <PLAN.json> <outDir> [--seed=N]
"""
import hashlib, json, os, random, sys

runs_dir, plan_file, out = sys.argv[1:4]
seed = int(next((a.split("=")[1] for a in sys.argv[4:] if a.startswith("--seed=")), "0")) or int.from_bytes(os.urandom(4), "big")
plan = json.load(open(plan_file))
by_case = {}
for r in plan["runs"]:
    if r["kind"] != "new":
        continue
    d = os.path.join(runs_dir, f"{r['run']}-{r['case']}-{r['route']}", "provenance")
    card = json.load(open(os.path.join(d, "card.json"))) if os.path.exists(os.path.join(d, "card.json")) else {"cards": []}
    key = json.load(open(os.path.join(d, "key.json"))) if os.path.exists(os.path.join(d, "key.json")) else {}
    keys = {k.get("code"): k for k in key.get("keys", [])}
    for c in card.get("cards", []):
        by_case.setdefault(r["case"], {"market": r["market"], "cards": []})["cards"].append({"run": r["run"], "route": r["route"], "card": c, "key": keys.get(c.get("code"), {})})
    if not card.get("cards"):
        by_case.setdefault(r["case"], {"market": r["market"], "cards": []}).setdefault("void", []).append({"run": r["run"], "route": r["route"], "outcome": key.get("outcome"), "why": key.get("why")})
os.makedirs(out, exist_ok=True)
rng = random.Random(seed)
index = []
for case, v in sorted(by_case.items()):
    cards = v["cards"][:]
    rng.shuffle(cards)
    shown, sealed = [], []
    for k, x in enumerate(cards):
        code = f"{case}-{chr(65 + k)}"
        c = {kk: vv for kk, vv in x["card"].items() if kk != "code"}
        shown.append({"code": code, **c})
        sealed.append({"code": code, "run": x["run"], "route": x["route"], "run_card_code": x["card"].get("code"), **{kk: vv for kk, vv in x["key"].items() if kk != "code"}})
    os.makedirs(os.path.join(out, case), exist_ok=True)
    json.dump({"case": case, "market": v["market"], "cards": shown}, open(os.path.join(out, case, "packet.json"), "w"), ensure_ascii=False, indent=1)
    json.dump({"case": case, "seed": seed, "key": sealed, "void": v.get("void", [])}, open(os.path.join(out, case, "key.json"), "w"), ensure_ascii=False, indent=1)
    index.append({"case": case, "cards": len(shown), "void": len(v.get("void", [])), "packetSha256": hashlib.sha256(open(os.path.join(out, case, "packet.json"), "rb").read()).hexdigest()[:16]})
case_order = [x["case"] for x in index]
rng.shuffle(case_order)
json.dump({"seed": seed, "case_order": case_order, "packets": index}, open(os.path.join(out, "index.json"), "w"), indent=1)
print(json.dumps({"packets": index, "case_order": case_order}))
