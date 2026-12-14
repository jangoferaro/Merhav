/**
 * 7D.2: the owner-approved precedence eval, run once on a server that has the model key.
 * Only when the variable EVAL_PRECEDENCE_RUN=once is set, and only if no result exists yet. It runs in a
 * child process with its own in-memory database (never the server's), under the hard $0.50 cap.
 * The summary goes to the log (no keys, no customer data); the full result stays in the data folder.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ENV } from "../env";

export const evalDir = () => path.join(ENV.dataDir, "evals");
export const evalResults = () => (fs.existsSync(evalDir()) ? fs.readdirSync(evalDir()).filter((f) => /^precedence-live-.*\.json$/.test(f)).sort() : []);

export function maybeRunPrecedenceEval() {
  if (process.env.EVAL_PRECEDENCE_RUN !== "once") return false;
  if (evalResults().length) {
    console.log("[eval] precedence: a result already exists, not running again");
    return false;
  }
  fs.mkdirSync(evalDir(), { recursive: true });
  const lock = path.join(evalDir(), "precedence.running");
  try {
    fs.writeFileSync(lock, String(Date.now()), { flag: "wx" }); // one run even if two servers start at once
  } catch {
    console.log("[eval] precedence: already running or stopped mid-way; not starting again");
    return false;
  }
  const child = spawn(path.join(process.cwd(), "node_modules/.bin/tsx"), ["scripts/eval/precedence.ts"], {
    env: { ...process.env, EVAL_LIVE: "1", EVAL_MAX_USD: "0.5", EVAL_OUT_DIR: evalDir() },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let last = "";
  child.stdout.on("data", (b: Buffer) => (last = b.toString().trim().split("\n").pop() ?? last));
  child.stderr.on("data", (b: Buffer) => console.log(`[eval] precedence: ${b.toString().split("\n")[0].slice(0, 200)}`));
  child.on("exit", (code) => console.log(`[eval] precedence finished (code ${code}): ${last.slice(0, 400)}`));
  console.log("[eval] precedence: started (cap $0.50)");
  return true;
}
