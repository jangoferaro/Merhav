#!/bin/sh
# 7D.16-M4: the four UI decisions through the real UI, he + it, desktop and phones. Needs `npx vite build` first.
# Own ports (5761 he, 5762 it) so it does not meet another track's servers. Kills both process groups at the end.
# usage: scripts/e2e7d16M4/run.sh RUN_DIR OUT_DIR [devices...]
D="$1"; O="$2"; shift 2; DEVS="${*:-desktop iphone13 android-small}"
cd "$(dirname "$0")/../.."
mkdir -p "$D" "$O"; rm -rf "$D/he" "$D/it"
setsid scripts/e2e7d14/start.sh he 5761 "$D/he" > "$D/he.log" 2>&1 & echo $! > "$D/he.pid"
setsid scripts/e2e7d14/start.sh it 5762 "$D/it" > "$D/it.log" 2>&1 & echo $! > "$D/it.pid"
stop() { for m in he it; do [ -f "$D/$m.pid" ] && kill -- -"$(cat "$D/$m.pid")" 2>/dev/null; rm -f "$D/$m.pid"; done; }
trap stop EXIT
ok=0; for i in $(seq 1 60); do curl -sf -o /dev/null localhost:5761/ && curl -sf -o /dev/null localhost:5762/ && ok=1 && break; sleep 1; done
[ "$ok" = 1 ] || { echo "servers did not start" >&2; exit 1; }
for dev in $DEVS; do
  npx tsx scripts/e2e7d16M4/m4.mts he http://localhost:5761 "$D/he" "$O" "$dev" > "$D/run-he-$dev.log" 2>&1 &
  HEJOB=$!
  npx tsx scripts/e2e7d16M4/m4.mts it http://localhost:5762 "$D/it" "$O" "$dev" > "$D/run-it-$dev.log" 2>&1
  wait "$HEJOB"   # only the he run: a bare wait would also wait for the two servers
done
grep -h "^FAIL" "$D"/run-*.log
echo "pass: $(cat "$D"/run-*.log | grep -c '^PASS')  fail: $(cat "$D"/run-*.log | grep -c '^FAIL')"
