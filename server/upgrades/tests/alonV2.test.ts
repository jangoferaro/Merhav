/**
 * 7D.1-D, the first professional upgrade: Alon (he) / Luca (it), creative v1 -> v2, on an old dummy business
 * whose owner renamed him, added a personal instruction, took a permission away, and talked to him.
 * Then the chain Maya -> Gal -> Alon with a scripted model (MOCKED: this proves the wiring and the code's
 * guarantees, not what a real model would choose to do).
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../../regression-agents/fakeSdk");
const { db } = await import("../../db");
const { ENV } = await import("../../env");
const { installTeam } = await import("../../modules/team");
const { saveAgent, getAgent, runAgentTurn, findOrCreateConversation } = await import("../../modules/agents");
const { catalogContent, latestVersion } = await import("../catalog");
const { applyUpgrade, planUpgrade, rollbackUpgrade } = await import("../engine");
const { deniedTools } = await import("../../precedence");
const { setEngines, listProductions } = await import("../../modules/studio/production");
const { fresh, makeLegacy, snapshotBusiness, agentByKey } = await import("./setup");

(ENV as { market?: unknown }).market = null;
const REL = { id: "creative-v2", targets: { creative: 2 } };
const PERSONAL = { he: "הנחיה אישית מבעל העסק: תמיד בצבעי הים, בלי אימוג'י.", it: "Istruzione personale del titolare: sempre nei colori del mare, niente emoji." };
const NEW_NAME = { he: "אלון הגדול · קריאייטיב", it: "Luca il Grande · Grafica" };

/** An old business: installed before versioning with Alon v1, then customised by its owner. */
function oldBusiness(ws: "he1" | "it1") {
  const loc = ws === "he1" ? "he" : "it";
  installTeam(ws);
  const alon = agentByKey(ws, "creative")!;
  const v1 = catalogContent("creative", loc, 1)!;
  db().prepare("UPDATE agents SET description = ?, instructions = ? WHERE id = ?").run(v1.description, v1.instructions, alon.id);
  makeLegacy(ws);
  // The owner's own changes, through the normal paths.
  const a = getAgent(ws, alon.id)!;
  saveAgent(ws, { ...a, name: NEW_NAME[loc], instructions: `${a.instructions}\n${PERSONAL[loc]}`, tools: ["studio"] }, alon.id); // renamed, personal note, "knowledge" taken away
  db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES (?,?,0)").run(ws, loc === "he" ? "הלקוחות אוהבים תמונות אמיתיות מהסלון" : "Ai clienti piacciono le foto vere del salone");
  const conv = findOrCreateConversation(ws, alon.id, "agent", "web", "owner", "x");
  db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,0)").run(conv, "user", JSON.stringify("פוסט לחנוכה"));
  return alon.id;
}

const turnTools = async (ws: string, id: string) => {
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  await runAgentTurn({ agent: getAgent(ws, id)!, channel: "web", history: [], userText: "hi", depth: 2 });
  return calls[0].tools?.map((t) => t.name) ?? [];
};

for (const ws of ["he1", "it1"] as const) {
  const loc = ws === "he1" ? "he" : "it";
  describe(`[${loc}] Alon v1 -> v2 on an old, customised business`, () => {
    it("upgrades: new capabilities, name and personal note kept, no permission widened, memory and conversation kept; rollback exact", async () => {
      fresh();
      const id = oldBusiness(ws);
      const before = snapshotBusiness(ws);
      const v1Tools = await turnTools(ws, id);
      expect(v1Tools).not.toContain("knowledge"); // sanity: the owner's restriction holds before
      expect(v1Tools).not.toContain("search_knowledge");

      const plan = planUpgrade(ws, REL);
      const p = plan.agents.find((a) => a.key === "creative")!;
      expect(p).toMatchObject({ from: 1, to: 2, adopt: true });
      expect(p.capabilitiesAdded).toContain("carousel");
      expect(p.conflicts).toEqual(["instructions"]); // the owner's note and the new role text: the owner decides
      expect(p.grantsWaiting).toEqual([]);

      const res = applyUpgrade(ws, REL, { runId: `alon-${ws}` });
      expect(res.upgraded).toBeGreaterThanOrEqual(1);
      const after = db().prepare("SELECT name, description, instructions, tools, catalog_version FROM agents WHERE id = ?").get(id) as { name: string; description: string; instructions: string; tools: string; catalog_version: number };
      expect(after.catalog_version).toBe(2);
      expect(after.name).toBe(NEW_NAME[loc]); // name kept
      expect(after.instructions).toContain(PERSONAL[loc]); // personal note kept (conflict open for the owner)
      expect(after.description).toBe(catalogContent("creative", loc, 2)!.description); // untouched field takes v2
      expect(JSON.parse(after.tools)).toEqual(["studio"]); // not widened: "knowledge" stays out
      expect(deniedTools(id)).toEqual(["knowledge"]);
      // The new capabilities are there (they come with the "studio" permission he already had).
      const v2Tools = await turnTools(ws, id);
      for (const t of ["plan_production", "produce_piece", "revise_piece", "list_pieces", "create_social_content"]) expect(v2Tools).toContain(t);
      for (const t of ["approve_piece", "send_piece_to_my_whatsapp", "send_to_my_whatsapp", "make_instagram_carousel", "search_knowledge"]) expect(v2Tools).not.toContain(t);
      // Memory and the past conversation are untouched.
      expect(db().prepare("SELECT count(*) n FROM memories WHERE workspace_id = ?").get(ws)).toEqual({ n: 1 });
      expect(db().prepare("SELECT count(*) n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.agent_id = ?").get(id)).toEqual({ n: 1 });
      expect(db().prepare("SELECT field, status FROM agent_conflicts WHERE agent_id = ?").all(id)).toEqual([{ field: "instructions", status: "open" }]);

      rollbackUpgrade(ws, `alon-${ws}`);
      expect(snapshotBusiness(ws)).toBe(before);
    });

    it("a new business gets v2 directly", async () => {
      fresh();
      installTeam(ws);
      const a = db().prepare("SELECT instructions, catalog_version FROM agents WHERE workspace_id = ? AND catalog_key = 'creative'").get(ws) as { instructions: string; catalog_version: number };
      expect(a.catalog_version).toBe(latestVersion("creative"));
      // Round 3 (owner decision): new installs take the identity v4 opening; the rest of v2 is unchanged.
      const id = (await import("../releases")).CREATIVE_IDENTITY[loc];
      expect(a.instructions).toBe(catalogContent("creative", loc, 2)!.instructions.replace(id.from, id.to));
    });

    it("chain Maya -> Gal -> Alon: Alon produces a draft; the same piece asked again is not made twice; nothing is sent", async () => {
      fresh();
      installTeam(ws);
      db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: loc === "he" ? "תספורת" : "Taglio", price: loc === "he" ? "220 ₪" : "€45" }] }), ws);
      let made = 0;
      setEngines({
        async copyPiece(w) {
          made++;
          const id = `m${made}`;
          db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,0)").run(id, w, "image", `${id}.png`, "image/png", 1, "t", "c", "{}");
          return { mediaIds: [id], text: loc === "he" ? "תספורת חורף ב-220 ₪" : "Taglio d'inverno a €45" };
        },
      });
      const ceo = agentByKey(ws, "ceo")!;
      const gal = getAgent(ws, agentByKey(ws, "cmo")!.id)!;
      const alon = getAgent(ws, agentByKey(ws, "creative")!.id)!;
      const piece = { request: loc === "he" ? "פוסט על תספורת חורף" : "Post sul taglio d'inverno", format: "post", concept: loc === "he" ? "החורף מתחיל בראש" : "L'inverno comincia dalla testa" };
      const seenTools: Record<string, string[]> = {};
      setBrain((req) => {
        const sys = req.system ?? "";
        const who = sys.includes(`You are "${alon.name}"`) ? "alon" : sys.includes(`You are "${gal.name}"`) ? "gal" : "maya";
        seenTools[who] ??= req.tools?.map((t) => t.name) ?? [];
        const msgs = JSON.stringify(req.messages);
        const toolUse = (id: string, name: string, input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });
        if (who === "maya" && !msgs.includes("tool_result")) return toolUse("d1", "delegate_task", { specialist: gal.name, task: "post" });
        if (who === "gal" && !msgs.includes("tool_result")) return toolUse("d2", "delegate_task", { specialist: alon.name, task: "post" });
        if (who === "gal" && !msgs.includes('"d3"')) return toolUse("d3", "delegate_task", { specialist: alon.name, task: "post, again" }); // the same piece asked twice
        if (who === "alon" && !msgs.includes("tool_result")) return toolUse("p1", "produce_piece", piece);
        return { stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] };
      });
      await runAgentTurn({ agent: getAgent(ws, ceo.id)!, channel: "web", history: [], userText: "make a post", byOwner: true });
      setEngines(null);
      expect(made).toBe(1); // made once
      const list = listProductions(ws);
      expect(list.length).toBe(1);
      expect(list[0].status).toBe("in_review"); // checked: price matches the business's list; waits for the owner
      expect(JSON.stringify(calls.map((c) => c.messages))).toContain("Already made (not made again)");
      // Neither Alon nor Gal can approve, send or publish. Only Maya, talking with the owner, has those.
      for (const who of ["alon", "gal"]) for (const t of ["approve_piece", "send_piece_to_my_whatsapp", "send_to_my_whatsapp"]) expect(seenTools[who]).not.toContain(t);
      expect(seenTools.alon).toContain("produce_piece");
      expect(seenTools.maya).toContain("approve_piece");
    });
  });
}
