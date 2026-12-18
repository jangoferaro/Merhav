#!/bin/sh
# 7D.14-T5: start / stop the two local servers (he on 5711, it on 5712) with fresh temp data.
# usage: scripts/e2e7d14/servers.sh start|stop RUN_DIR
D="$2"; H="$(dirname "$0")"
case "$1" in
  start)
    mkdir -p "$D"; rm -rf "$D/he" "$D/it"
    setsid "$H/start.sh" he 5711 "$D/he" > "$D/he.log" 2>&1 & echo $! > "$D/he.pid"
    setsid "$H/start.sh" it 5712 "$D/it" > "$D/it.log" 2>&1 & echo $! > "$D/it.pid"
    for i in $(seq 1 60); do
      curl -sf -o /dev/null localhost:5711/ && curl -sf -o /dev/null localhost:5712/ && exit 0; sleep 1
    done; echo "servers did not start" >&2; exit 1 ;;
  stop)
    for m in he it; do [ -f "$D/$m.pid" ] && kill -- -"$(cat "$D/$m.pid")" 2>/dev/null; rm -f "$D/$m.pid"; done; sleep 1 ;;
esac
