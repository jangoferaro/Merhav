/**
 * 7D.1-C: a dummy business for the decisions screen screenshots (he or it). Local file database only.
 * Alon / Luca is on v1 with a personal note; two agents have the site chat on; a DEMO release gives the
 * copywriter web search (waits for the owner). Then the real creative v2 upgrade is applied.
 *   DATA_DIR=<dir> npx tsx scripts/decisions-demo.ts he|it
 */
import { db } from "../server/db";
import { ENV } from "../server/env";
import { createUserWithWorkspace } from "../server/auth";
import { installTeam } from "../server/modules/team";
import { getAgent, saveAgent } from "../server/modules/agents";
import { catalogContent } from "../server/upgrades/catalog";
import { applyUpgrade } from "../server/upgrades/engine";
import { registerDemoV2 } from "../server/upgrades/tests/setup";

const loc = (process.argv[2] === "it" ? "it" : "he") as "he" | "it";
(ENV as { market?: unknown }).market = null;
const { workspaceId: ws } = createUserWithWorkspace(`demo-${loc}@example.test`, loc === "he" ? "בעלת העסק" : "Titolare", "Tq7-vR2m-Lx9w-Hc4z", loc === "he" ? "מספרת הדגמה" : "Salone Demo", loc, { verified: true });
installTeam(ws);
const byKey = (k: string) => db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, k) as { id: string };
const alon = byKey("creative").id;
const v1 = catalogContent("creative", loc, 1)!;
db().prepare("UPDATE agents SET description = ?, instructions = ? WHERE id = ?").run(v1.description, v1.instructions, alon);
db().prepare("UPDATE agents SET widget_enabled = 1 WHERE workspace_id = ? AND catalog_key IN ('frontdesk','copywriter')").run(ws);
db().prepare("UPDATE agents SET catalog_key = '', catalog_version = 0 WHERE workspace_id = ?").run(ws);
db().prepare("DELETE FROM agent_base WHERE workspace_id = ?").run(ws);
db().prepare("UPDATE workspaces SET front_desk_agent_id = NULL WHERE id = ?").run(ws);
const a = getAgent(ws, alon)!;
saveAgent(ws, { ...a, instructions: `${a.instructions}\n${loc === "he" ? "הנחיה אישית: תמיד בצבעי הים, בלי אימוג'י." : "Istruzione personale: sempre nei colori del mare, niente emoji."}` }, alon);
const rel = registerDemoV2();
const r = applyUpgrade(ws, { id: "screens", targets: { copywriter: rel.targets.copywriter, creative: 2 } }, { runId: `screens-${loc}` });
console.log(JSON.stringify({ ws, status: r.status, upgraded: r.upgraded, conflicts: r.conflicts, grantsWaiting: r.grantsWaiting }));
