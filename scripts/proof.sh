#!/bin/sh
# Runs one 7B test file and keeps its output as proof: scripts/proof.sh F01 before|after
set -u
id=$1; phase=$2
out=docs/agents-audit/7b/proof/$id-$phase.txt
npx vitest run "server/silent7b/$id.test.ts" --reporter=verbose 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -v "^$" | tail -n 60 > "$out"
tail -n 6 "$out"
