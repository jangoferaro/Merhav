/**
 * T22 (owner decision 5.5, T14 gap 7): the piece itself goes back up to management and marketing, behind
 * TAMAR_GUIDANCE=apply. Scripted model, fixture database, no network, no money. Per market (he, it), on a NEW business
 * (real sign-up path) and an EXISTING one (a 7D.2-era designer text, renamed by the owner):
 *   - off: the delegation answer is her text only, no picture, no view_piece (as before);
 *   - apply: the CMO gets the piece id, the selected version, its state and its picture, written by the code; the
 *     CEO gets the same block passed up through the CMO; the picture is an image block in the request (so the agent
 *     loop's reservation counts it);
 *   - view_piece (CEO and CMO): this business's piece only (another business's id is "not found"); the state follows
 *     the records (draft, ready, approved); viewing changes nothing and gives the CMO no owner tool.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t22h-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
const { installFakeModel } = await import("../economy7d14/capture");
const { installTeam } = await import("../modules/team");
const { listAgents, runAgentTurn } = await import("../modules/agents");
const { createUserWithWorkspace } = await import("../auth");
const { PAST_TEXTS } = await import("../upgrades/pastTexts");
const { saveUpload } = await import("../modules/studio");
const J = await import("../modules/design/adJob");
const { approve } = await import("../modules/studio/production");
const sharp = (await import("sharp")).default;

type M = "he" | "it";
const agent = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key)!;
let sink: Record<string, unknown>[] = [];
let script: (who: string, p: Record<string, unknown>) => Record<string, unknown> = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
let names = new Map<string, string>();
const who = (p: Record<string, unknown>) => {
  const sys = typeof p.system === "string" ? p.system : (p.system as { text: string }[]).map((b) => b.text).join("\n");
  return names.get(/^You are "(.+?)", (an AI agent|a personal)/.exec(sys)?.[1] ?? "") ?? "?";
};
const text = (p: Record<string, unknown>) => JSON.stringify(p.messages).replace(/"data":"[^"]{200,}"/g, '"data":"<image>"');
const images = (p: Record<string, unknown>) => (JSON.stringify(p.messages).match(/"type":"image"/g) ?? []).length;
const tools = (p: Record<string, unknown>) => ((p.tools as { name: string }[]) ?? []).map((t) => t.name);
const use = (name: string, input: unknown) => ({ content: [{ type: "tool_use", id: `toolu_${name}_${sink.length}`, name, input }], stop_reason: "tool_use" });
const ok = { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" };
const ids: Record<string, string> = {};
let png = "";
const OWNER_ONLY = ["approve_piece", "decide_piece", "send_piece_to_my_whatsapp", "export_piece"];

afterEach(() => {
  delete process.env.TAMAR_GUIDANCE;
});

beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel((p) => script(who(p), p));
  png = (await sharp({ create: { width: 108, height: 135, channels: 3, background: { r: 200, g: 90, b: 40 } } }).png().toBuffer()).toString("base64");
  for (const m of ["he", "it"] as M[]) {
    // Existing: a 7D.2-era designer text, renamed by the owner.
    const ws = `${m}-existing`;
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES (?,?,?,?,0,?,?)").run(ws, m === "he" ? "סדנת דוגמה" : "Bottega di esempio", m, "business", "", JSON.stringify({ services: [] }));
    installTeam(ws);
    const d = agent(ws, "designer");
    db().prepare("UPDATE agents SET instructions = ?, name = ? WHERE id = ?").run(PAST_TEXTS.designer[m]!.instructions![0], m === "he" ? "נגה · מעצבת" : "Sofia · Designer", d.id);
    ids[`${m}-existing`] = ws;
    const { workspaceId } = createUserWithWorkspace(`t22-${m}@example.test`, "Owner", "a-long-test-password-1", m === "he" ? "עסק חדש" : "Attività nuova", m);
    db().prepare("UPDATE workspaces SET plan = 'business' WHERE id = ?").run(workspaceId);
    installTeam(workspaceId);
    ids[`${m}-new`] = workspaceId;
  }
  // Another business with a piece of its own (for the refusal).
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES ('other','Other','he','business',0,'','{}')").run();
  installTeam("other");
  db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, review, idem, created_at, updated_at) VALUES ('pr_other_piece','other',?, 'post','{}','in_review','[]','{}','idem_other',0,0)").run(agent("other", "designer").id);
}, 120_000);

/** Owner → CEO → CMO → designer; the designer's turn makes a piece (in a job, finished ready or not). */
async function chain(ws: string, finish: "ready" | "draft") {
  names = new Map(listAgents(ws).map((a) => [a.name, a.catalog_key ?? ""]));
  const cmo = agent(ws, "cmo").name, designer = agent(ws, "designer");
  let pid = "";
  sink.length = 0;
  script = (w, p) => {
    const back = (p.messages as unknown[]).length > 1;
    if (w === "ceo" && !back) return use("delegate_task", { specialist: cmo, task: "an ad" });
    if (w === "cmo" && !back) return use("delegate_task", { specialist: designer.name, task: "an ad" });
    if (w === "designer" && !pid) {
      // Her work, as her tools leave it in the records: a piece in an ad job, finished.
      const m = saveUpload(ws, "piece", png, { design: true, format: "portrait", subject: "ad", round: 1 });
      pid = `pr_t22_${ws}_${finish}_${Date.now()}`;
      db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, review, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(pid, ws, designer.id, "post", "{}", "in_review", JSON.stringify([m.id]), "{}", `idem_${pid}`, Date.now(), Date.now());
      const j = J.startJob(ws, { request: "an ad", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
      J.addPiece(ws, j.id, pid);
      J.finishJob(ws, j.id, { pieceId: pid, ready: finish === "ready", why: "test" });
      return { content: [{ type: "text", text: `DESIGNER: piece ${pid} delivered` }], stop_reason: "end_turn" };
    }
    return ok;
  };
  await runAgentTurn({ agent: agent(ws, "ceo"), channel: "web", history: [], userText: "an ad", byOwner: true });
  const reqs = (k: string) => sink.filter((p) => who(p) === k);
  return { pid, cmoBack: reqs("cmo").at(-1)!, ceoBack: reqs("ceo").at(-1)!, ceoFirst: reqs("ceo")[0], cmoFirst: reqs("cmo")[0] };
}

async function viewAs(ws: string, key: "ceo" | "cmo", input: Record<string, unknown>) {
  names = new Map(listAgents(ws).map((a) => [a.name, a.catalog_key ?? ""]));
  let out = "";
  sink.length = 0;
  script = (w, p) => {
    const msgs = p.messages as { content: unknown }[];
    if (w === key && msgs.length === 1) return use("view_piece", input);
    if (w === key && msgs.length > 1 && !out) out = text(p);
    return ok;
  };
  if (key === "ceo") await runAgentTurn({ agent: agent(ws, "ceo"), channel: "web", history: [], userText: "show me", byOwner: true });
  else await runAgentTurn({ agent: agent(ws, "cmo"), channel: "web", history: [], userText: "show me", depth: 1 } as never);
  return { out, req: sink.filter((p) => who(p) === key).at(-1)! };
}

describe.each(["he", "it"] as M[])("market %s", (m) => {
  for (const kind of ["new", "existing"] as const) {
    it(`${kind} business, off: only her text goes up, no picture, no view_piece`, async () => {
      const ws = ids[`${m}-${kind}`];
      const r = await chain(ws, "ready");
      expect(text(r.cmoBack)).toContain(`DESIGNER: piece ${r.pid} delivered`);
      expect(text(r.cmoBack)).not.toContain("[Delivered piece");
      expect(text(r.ceoBack)).not.toContain("[Delivered piece");
      expect(images(r.cmoBack) + images(r.ceoBack)).toBe(0);
      expect(tools(r.ceoFirst)).not.toContain("view_piece");
      expect(tools(r.cmoFirst)).not.toContain("view_piece");
    }, 120_000);

    it(`${kind} business, apply: the piece, its selected version, its state and its picture go up to the CMO and on to the CEO`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      const ws = ids[`${m}-${kind}`];
      const r = await chain(ws, "ready");
      for (const back of [r.cmoBack, r.ceoBack]) {
        const t = text(back);
        expect(t).toContain("[Delivered piece, recorded by the server from the records");
        expect(t).toMatch(new RegExp(`- piece ${r.pid} \\(post\\), the selected version of job \\S+ \\(round 1 of 1\\); state: ready for the owner's approval \\(not approved yet\\); picture \\S+, shown with this answer`));
        expect(images(back)).toBe(1);
      }
      expect(tools(r.ceoFirst)).toContain("view_piece");
      expect(tools(r.cmoFirst)).toContain("view_piece");
      // A job delivered as not ready goes up as a draft.
      const d = await chain(ws, "draft");
      expect(text(d.ceoBack)).toContain(`- piece ${d.pid} (post), the selected version of job`);
      expect(text(d.ceoBack)).toContain("state: draft (not ready: the owner sees it as a draft, not offered for approval to publish)");
    }, 120_000);

    it(`${kind} business, apply: view_piece shows this business's piece and its state, refuses another business's, grants nothing`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      const ws = ids[`${m}-${kind}`];
      const r = await chain(ws, "ready");
      const before = db().prepare("SELECT status FROM productions WHERE id = ?").get(r.pid) as { status: string };
      const v = await viewAs(ws, "ceo", { piece_id: r.pid });
      expect(v.out).toContain(`piece ${r.pid} (post), the selected version of job`);
      expect(v.out).toContain("state: ready for the owner's approval");
      expect(v.out).toContain("Viewing only: nothing was approved, sent or published.");
      expect(images(v.req)).toBe(1);
      expect((db().prepare("SELECT status FROM productions WHERE id = ?").get(r.pid) as { status: string }).status).toBe(before.status);
      // Without an id: the latest delivered piece (the version its job selected).
      expect((await viewAs(ws, "cmo", {})).out).toContain(`piece ${r.pid} (post), the selected version`);
      // Another business's piece: not found.
      expect((await viewAs(ws, "cmo", { piece_id: "pr_other_piece" })).out).toContain("Not found: no piece pr_other_piece in this business.");
      // The CMO still has no owner tool (approve, decide, send, export) with view_piece.
      expect(tools(v.req).filter((t) => OWNER_ONLY.includes(t)).length).toBeGreaterThan(0); // the CEO is the owner's agent (unchanged)
      expect(tools((await viewAs(ws, "cmo", {})).req).filter((t) => OWNER_ONLY.includes(t))).toEqual([]);
      // After the owner's own approval the state reads approved.
      approve(ws, r.pid, "owner");
      expect((await viewAs(ws, "ceo", { piece_id: r.pid })).out).toContain("state: approved by the owner for publishing");
    }, 120_000);
  }
});
