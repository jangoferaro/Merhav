/**
 * 7D.1 test helper: one "server" running a rollout stage on a shared database file.
 * Usage: tsx scripts/rollout-worker.ts <db file> <rollout id> <delay ms per business>
 * Prints one JSON line with the stage result. Dummy data only; no network, no paid calls.
 */
import { openDb, setDb } from "../server/db";
import { ENV } from "../server/env";
import { runStage, leaseHolder } from "../server/upgrades/rollout";
import { registerDemoV2 } from "../server/upgrades/tests/setup";

const [file, rolloutId, delay] = process.argv.slice(2);
(ENV as { market?: unknown }).market = undefined;
setDb(openDb(file));
registerDemoV2();
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const t0 = Date.now();
runStage(rolloutId, { onBusiness: () => sleep(Number(delay) || 0) })
  .then((r) => console.log(JSON.stringify({ holder: leaseHolder(), ms: Date.now() - t0, ...r })))
  .catch((e) => console.log(JSON.stringify({ holder: leaseHolder(), error: String(e?.message ?? e) })));
