#!/bin/sh
# 7D.14-T5: every flow, he + it, on desktop, iPhone 13 and a small Android. Needs `npx vite build` first.
# usage: scripts/e2e7d14/run-all.sh RUN_DIR OUT_DIR [devices...]
D="$1"; O="$2"; shift 2; DEVS="${*:-desktop iphone13 android-small}"
cd "$(dirname "$0")/../.."
scripts/e2e7d14/servers.sh start "$D" || exit 1
trap 'scripts/e2e7d14/servers.sh stop "$D"' EXIT
for dev in $DEVS; do
  npx tsx scripts/e2e7d14/flows.mts he http://localhost:5711 "$D/he" "$O" "$dev" > "$D/run-he-$dev.log" 2>&1 &
  npx tsx scripts/e2e7d14/flows.mts it http://localhost:5712 "$D/it" "$O" "$dev" > "$D/run-it-$dev.log" 2>&1
  wait
done
grep -h "^FAIL" "$D"/run-*.log
echo "pass: $(cat "$D"/run-*.log | grep -c '^PASS')  fail: $(cat "$D"/run-*.log | grep -c '^FAIL')"
