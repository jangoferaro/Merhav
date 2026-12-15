/**
 * 7D.5-D part 2: what the designer's first request is made of (system, tool definitions, the owner's message),
 * captured from the real agent turn with a scripted model (no key, no money). Prints sizes in characters.
 *   tsx scripts/studio-lab/phase7d5/measure.mts [photo.jpg]
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "measure-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY = "measure-not-a-key";
const { ENV } = await import("../../../server/env");
Object.assign(ENV, { dataDir: tmp, market: null });
const { openDb, setDb, db } = await import("../../../server/db");
setDb(openDb(":memory:"));
const { llm } = await import("../../../server/llm");
const { installTeam } = await import("../../../server/modules/team");
const { listAgents, getAgent, runAgentTurn } = await import("../../../server/modules/agents");
const ws = "m1";
db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, "פריים חוזר", "מעבירים קלטות לדיגיטל. אפשר לשלוח לנו בוואטסאפ תמונה של הקלטת.", "he", Date.now(), "{}");
installTeam(ws);
const des = listAgents(ws).find((a) => a.catalog_key === "designer")!;
let captured: { system: unknown; tools: { name: string }[]; messages: unknown } | null = null;
(llm().beta.messages as unknown as { stream: unknown }).stream = (p: { system: unknown; tools: { name: string }[]; messages: unknown }) => {
  captured ??= p;
  return { on: () => undefined, finalMessage: async () => ({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }) };
};
const photo = process.argv[2];
await runAgentTurn({ agent: getAgent(ws, des.id)!, channel: "web", history: [], userText: "יש המון אנשים שמצאו קלטות בבית של ההורים. תכיני לי פוסט אחד לאינסטגרם.", images: photo ? [{ mime: "image/jpeg", base64: fs.readFileSync(photo).toString("base64") }] : [], byOwner: true } as never);
const c = captured!;
const sys = typeof c.system === "string" ? c.system : JSON.stringify(c.system);
const per = c.tools.map((t) => ({ name: t.name, chars: JSON.stringify(t).length })).sort((a, b) => b.chars - a.chars);
console.log(JSON.stringify({ systemChars: sys.length, toolCount: c.tools.length, toolChars: JSON.stringify(c.tools).length, tools: per, hebrewShareOfSystem: (sys.match(/[֐-׿]/g) ?? []).length / sys.length }, null, 1));
fs.writeFileSync(path.join(process.env.OUT_DIR ?? tmp, "system.txt"), sys);
