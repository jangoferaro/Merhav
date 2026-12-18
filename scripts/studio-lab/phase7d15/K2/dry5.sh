#!/bin/bash
# 7D.15 K2: the 7D.12 studio dry regression (docs/agents-audit/7d12/studio/dry5/run.sh), adapted: run from THIS
# checkout, write to its own scratch folder (never .../scratchpad/dry5 or .../7d15/dry5), and keep the full JSON.
#   bash scripts/studio-lab/phase7d15/K2/dry5.sh <outDir> [ENV=VALUE ...]
# Scripted model, fake picture service: no network, no money.
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
cd "$ROOT"
S=/tmp/claude-0/s/753500139127/scratchpad
IN=$S/accept5
OUT=$1; shift
case "$OUT" in "$S/dry5"|"$S/7d15/dry5"|"") echo "refusing to write to $OUT"; exit 1;; esac
for kv in "$@"; do export "$kv"; done
rm -rf "$OUT"; mkdir -p "$OUT"
R=scripts/studio-lab/phase7d12/studio-dry.mts
run() { b=$1; n=$2; shift 2; timeout 280 npx tsx $R $IN/$b $OUT/$b-$n "$@" > $OUT/$b-$n.log 2>&1; cp $OUT/$b-$n/summary.json $OUT/$b-$n.json 2>/dev/null; echo "$b $n $(python3 -I -c "import json,sys;d=json.load(open(sys.argv[1]));print(d['status'],d['ready'],round(d['costUsd'] or 0,6),'pics',d['fakePictures'],[x.split(':')[0] for x in d['aiPath']],d['error'][:100])" $OUT/$b-$n.json 2>&1)"; }
for b in 01 03 04 05; do
  run $b free --free --approve
  run $b ai --allowance=1 --approve
done
run 02 ai-owner-yes --ai-asked --ask-first --allowance=1 --owner=approve --approve
run 02 ai-owner-no --ai-asked --ask-first --allowance=1 --owner=decline --approve
run 02 ai-no-answer --ai-asked --ask-first --allowance=1 --approve
run 02 ai-fails --ai-asked --ask-first --owner=approve --ai-fails --approve
run 02 free-instead --ai-asked --ask-first --free --approve
run 02 critic-no --ai-asked --ask-first --owner=approve
echo done
