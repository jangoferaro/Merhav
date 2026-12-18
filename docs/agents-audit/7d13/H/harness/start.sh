#!/bin/sh
# usage: start.sh MARKET PORT DATADIR [prod]
cd /home/user/Merhav/.claude/worktrees/agent-ac4e1156e91099ec6
mkdir -p "$3"
NE=development; [ "$4" = prod ] && NE=production
exec env -i PATH="$PATH" HOME="$HOME" NODE_ENV=$NE DATA_DIR="$3" PORT="$2" MARKET="$1" \
  BIZ_PAY_MOCK_SECRET=qa-mock-secret PUBLIC_BOOKINGS_PER_DAY=100000 PUBLIC_URL=http://localhost:$2 \
  HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1 NO_PROXY=127.0.0.1,localhost \
  ./node_modules/.bin/tsx server/index.ts
