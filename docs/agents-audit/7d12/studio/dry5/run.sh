#!/bin/bash
# 7D.12 dry run of the five acceptance businesses: every path to its end, with a scripted model and a fake
# picture service. No network, no money.
cd /home/user/Merhav
S=/tmp/claude-0/s/753500139127/scratchpad
IN=$S/accept5
OUT=$S/dry5
rm -rf $OUT; mkdir -p $OUT
R=scripts/studio-lab/phase7d12/studio-dry.mts
run() { b=$1; n=$2; shift 2; timeout 280 npx tsx $R $IN/$b $OUT/$b-$n "$@" 2>&1 | grep '^{"business"' | python3 -c "import json,sys;d=json.loads(sys.stdin.read());print('$b','$n',d['status'],d['ready'],d.get('file'),round(d['cost'] or 0,4),'pics',d['pictures'],'asked',d.get('ownerAsked'),[x.split(':')[0] for x in d['aiPath']],d['error'][:120])"; }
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
