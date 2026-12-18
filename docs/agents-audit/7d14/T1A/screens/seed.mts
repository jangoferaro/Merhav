import path from "node:path";
const dir = process.argv[2];
process.env.DATA_DIR = dir;
const { openDb, setDb, db } = await import(path.resolve("server/db.ts"));
setDb(openDb(path.join(dir, "platform.db")));
const { installTeam } = await import(path.resolve("server/modules/team.ts"));
const ws = (db().prepare("SELECT id FROM workspaces LIMIT 1").get() as { id: string }).id;
db().prepare("UPDATE workspaces SET plan = 'pro', trial_ends_at = NULL WHERE id = ?").run(ws);
try { installTeam(ws); } catch (e) { console.log("install:", (e as Error).message); }
// An existing business from production: trial over, Starter bought, every agent kept (hold set by the migration).
db().prepare("UPDATE workspaces SET plan = 'starter', agents_plan_hold = 1, channels_plan_hold = 1 WHERE id = ?").run(ws);
console.log(ws, (db().prepare("SELECT count(*) n FROM agents WHERE workspace_id = ?").get(ws) as { n: number }).n);
