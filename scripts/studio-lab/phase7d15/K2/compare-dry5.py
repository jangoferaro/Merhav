"""7D.15 K2: compare a dry5 output folder with the 7D.12 reference (docs/agents-audit/7d12/studio/dry5/*.json).
Fields: status, ready, costUsd, fakePictures, aiPath (request ids normalised), file, modelCalls, the step sequence.
    python3 -I scripts/studio-lab/phase7d15/K2/compare-dry5.py <outDir> <refDir>
"""
import json, os, re, sys
out, ref = sys.argv[1], sys.argv[2]
norm = lambda s: re.sub(r"\b[0-9a-f]{16}\b|\b[0-9a-f]{24}\b|aj_[0-9a-f-]+|pr_[0-9a-zA-Z_-]+|dir_[0-9a-zA-Z_-]+", "<id>", s)
# The concepts are shown in a random order (directions.ts, Math.random seed); the scripted designer names the first
# concept and gives index 0, so choose_direction runs once (the name is at index 0) or twice (corrected by name).
# That repeat is chance, not a difference: consecutive choose_direction steps count as one.
def seq(d):
    out = []
    for s in d.get("steps", []):
        if not (out and out[-1] == s["step"] == "choose_direction"): out.append(s["step"])
    return out
names = sorted(f for f in os.listdir(ref) if f.endswith(".json"))
bad = 0
for n in names:
    a = json.load(open(os.path.join(ref, n)))
    p = os.path.join(out, n)
    if not os.path.exists(p):
        print(n, "MISSING"); bad += 1; continue
    b = json.load(open(p))
    diffs = []
    for k in ["status", "ready", "costUsd", "fakePictures", "file", "modelCalls", "stoppedBy"]:
        if a.get(k) != b.get(k): diffs.append(f"{k}: {a.get(k)} != {b.get(k)}")
    if [norm(x) for x in a.get("aiPath", [])] != [norm(x) for x in b.get("aiPath", [])]: diffs.append("aiPath differs")
    if seq(a) != seq(b): diffs.append("step sequence differs")
    print(n, "identical" if not diffs else "DIFF " + "; ".join(diffs))
    bad += bool(diffs)
print(f"{len(names) - bad}/{len(names)} identical")
sys.exit(1 if bad else 0)
