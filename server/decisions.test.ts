/**
 * 7D.1-C: the owner's decisions, he/it, on a dummy business after a real upgrade run.
 * What is shown is matched to risk: new abilities, permissions that wait, the owner's own choices.
 * Small fixes (a greeting, a tool the platform took away) are not shown.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { ENV } from "./env";
import { installTeam } from "./modules/team";
import { getAgent, saveAgent } from "./modules/agents";
import { applyUpgrade } from "./upgrades/engine";
import { DEMO_TARGETS, fresh, registerDemoV2, agentByKey, makeLegacy } from "./upgrades/tests/setup";
import { catalogContent } from "./upgrades/catalog";
import { decide, decisionsEnabled, listDecisions, parseWhatsAppReply, renderWhatsApp } from "./decisions";

(ENV as { market?: unknown }).market = null;
const PERSONAL = { he: "הנחיה אישית: תמיד בצבעי הים.", it: "Istruzione personale: sempre nei colori del mare." };

function business(ws: "he1" | "it1") {
  const loc = ws === "he1" ? "he" : "it";
  installTeam(ws);
  const alon = agentByKey(ws, "creative")!;
  const v1 = catalogContent("creative", loc, 1)!;
  db().prepare("UPDATE agents SET description = ?, instructions = ? WHERE id = ?").run(v1.description, v1.instructions, alon.id);
  // A second agent with the site chat on, as onboarding could leave it before 7C.
  db().prepare("UPDATE agents SET widget_enabled = 1 WHERE workspace_id = ? AND catalog_key IN ('frontdesk','copywriter')").run(ws);
  makeLegacy(ws); // installed before versioning, with Alon v1
  const a = getAgent(ws, alon.id)!;
  saveAgent(ws, { ...a, instructions: `${a.instructions}\n${PERSONAL[loc]}` }, alon.id);
  db().prepare("UPDATE workspaces SET front_desk_agent_id = NULL WHERE id = ?").run(ws);
  const rel = registerDemoV2();
  applyUpgrade(ws, { id: "d", targets: { ...rel.targets, creative: 2 } }, { runId: `run-${ws}` });
  return alon.id;
}

const ID_LIKE = /\b(web_search|read_data|catalog|v2|json|tool|routine:|_)\b|[{}[\]]/i;

for (const ws of ["he1", "it1"] as const) {
  const loc = ws === "he1" ? "he" : "it";
  describe(`[${loc}] owner decisions`, () => {
    beforeEach(() => fresh());

    it("is off by default", () => {
      delete process.env.OWNER_DECISIONS;
      expect(decisionsEnabled()).toBe(false);
    });

    it("shows new abilities, a waiting permission and the owner's choices in plain words; hides small fixes", () => {
      business(ws);
      const items = listDecisions(ws);
      const kinds = items.map((d) => d.kind);
      expect(kinds).toContain("news");
      expect(kinds).toContain("permission");
      expect(kinds.filter((k) => k === "choice").length).toBe(2); // front desk + personal note
      const alon = items.find((d) => d.kind === "news" && /קרוסלות|caroselli/.test(d.title));
      expect(alon).toBeTruthy();
      expect(items.find((d) => d.kind === "permission")!.title).toMatch(loc === "he" ? /לחקור מקורות באינטרנט/ : /cercare fonti su internet/);
      // The greeting change and the removed blog tool add no ability: not shown.
      expect(items.some((d) => /greeting|ברכה|blog|בלוג/i.test(d.title))).toBe(false);
      for (const d of items) {
        for (const f of [d.title, d.whatChanges, d.benefit, d.kept, d.cost, d.permission, d.undo]) {
          expect(f.length).toBeGreaterThan(0);
          expect(f).not.toMatch(ID_LIKE);
        }
        expect(d.actions.some((a) => a.action === "later")).toBe(true);
      }
    });

    it("approve a permission grants exactly it; decline leaves the agent as it was", () => {
      business(ws);
      const copy = agentByKey(ws, "copywriter")!;
      const p = listDecisions(ws).find((d) => d.kind === "permission")!;
      expect(JSON.parse(copy.tools)).not.toContain("web_search");
      expect(decide(ws, p.key, "approve").ok).toBe(true);
      expect(JSON.parse(agentByKey(ws, "copywriter")!.tools)).toContain("web_search");
      expect(listDecisions(ws).some((d) => d.key === p.key)).toBe(false);
      expect(decide(ws, p.key, "approve").ok).toBe(false); // answered once only
    });

    it("front desk: the owner picks; keep both: new text plus the owner's note; later hides for now", () => {
      const alonId = business(ws);
      const items = listDecisions(ws);
      const fd = items.find((d) => d.actions.some((a) => a.action === "choose"))!;
      const pick = fd.actions.find((a) => a.action === "choose")!;
      expect(decide(ws, fd.key, "choose", "not-an-agent").ok).toBe(false);
      expect(decide(ws, fd.key, "choose", pick.value).ok).toBe(true);
      expect((db().prepare("SELECT front_desk_agent_id f FROM workspaces WHERE id = ?").get(ws) as { f: string }).f).toBe(pick.value);

      const note = listDecisions(ws).find((d) => d.kind === "choice")!;
      expect(decide(ws, note.key, "approve").ok).toBe(true);
      const instr = (db().prepare("SELECT instructions FROM agents WHERE id = ?").get(alonId) as { instructions: string }).instructions;
      expect(instr).toContain(PERSONAL[loc]);
      expect(instr.trim().endsWith(PERSONAL[loc])).toBe(true);

      const news = listDecisions(ws).find((d) => d.kind === "news")!;
      expect(decide(ws, news.key, "later").ok).toBe(true);
      expect(listDecisions(ws).some((d) => d.key === news.key)).toBe(false);
    });

    it("declining the new abilities rolls back that agent only", () => {
      const alonId = business(ws);
      const news = listDecisions(ws).find((d) => d.kind === "news" && /קרוסלות|caroselli/.test(d.title))!;
      expect(decide(ws, news.key, "decline").ok).toBe(true);
      expect((db().prepare("SELECT catalog_version v FROM agents WHERE id = ?").get(alonId) as { v: number }).v).toBeLessThan(2);
      expect(agentByKey(ws, "social")!.catalog_version).toBe(DEMO_TARGETS.social); // the others keep their upgrade
    });

    it("WhatsApp: the same items as text, and short replies map to decisions; nothing is sent", () => {
      business(ws);
      const text = renderWhatsApp(ws);
      expect(text.split("\n")[0]).toBe(loc === "he" ? "כמה דברים חדשים בצוות שלך:" : "Qualche novità nel tuo team:");
      expect(text).not.toMatch(ID_LIKE);
      // Every reply the message suggests is one the parser understands.
      for (const hint of text.match(/\d[a-e]?(?= =)|\d (?:כן|לא|אחר כך|sì|no|dopo)/g) ?? []) expect(parseWhatsAppReply(ws, hint)).not.toBeNull();
      const items = listDecisions(ws);
      expect(parseWhatsAppReply(ws, loc === "he" ? "1 כן" : "1 sì")).toEqual({ key: items[0].key, action: "approve" });
      expect(parseWhatsAppReply(ws, loc === "he" ? "2 לא" : "2 no")).toEqual({ key: items[1].key, action: "decline" });
      expect(parseWhatsAppReply(ws, loc === "he" ? "1 אחר כך" : "1 dopo")).toEqual({ key: items[0].key, action: "later" });
      const fdIndex = items.findIndex((d) => d.actions.some((a) => a.action === "choose"));
      expect(parseWhatsAppReply(ws, `${fdIndex + 1}a`)).toEqual({ key: items[fdIndex].key, action: "choose", value: items[fdIndex].actions[0].value });
      expect(parseWhatsAppReply(ws, "שלום")).toBeNull();
      expect(parseWhatsAppReply(ws, "9 כן")).toBeNull();
    });
  });
}
