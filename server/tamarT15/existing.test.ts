/**
 * T15 (c): the hand-off fixes on an EXISTING business, through the T12 upgrade path (RELEASE_T12_DESIGNER_TRACK,
 * server/upgrades), on a fixture database only: no real business, no real upgrade, a scripted model, no network.
 * Also a NEW business through the real sign-up path. Per market (he, it):
 *   - the existing business is set up as T12's "custom" one: a 7D.2-era designer whose text still names the retired
 *     tool render_design, with the owner's own line and rule added; it holds an offer and a WhatsApp number in its
 *     business details and a learned preference of the owner;
 *   - the release is applied and the owner keeps both texts (the T12 "keep both" decision);
 *   - then, with TAMAR_GUIDANCE=apply, an owner → CEO → CMO → designer turn (the owner's photo attached, no model
 *     copies its id) and the CEO's fix decision on one of her pieces.
 * Checked: the owner's own line and rule are kept; nothing the designer's model sees names the retired tool (before
 * the release it did), so no call to it can be asked for; the T15 fixes (offer, booking number, preference, the
 * photo by code, open_piece on the version the owner chose) reach her on the existing and the new business.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t15x-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
const { installFakeModel } = await import("../economy7d14/capture");
const { catalogContent } = await import("../upgrades/catalog");
const { pick } = await import("../upgrades/merge");
const { PAST_TEXTS } = await import("../upgrades/pastTexts");
const { RELEASE_T12_DESIGNER_TRACK: REL } = await import("../upgrades/releases");
const { applyUpgrade } = await import("../upgrades/engine");
const { installTeam } = await import("../modules/team");
const { listAgents, runAgentTurn } = await import("../modules/agents");
const { learn } = await import("../modules/design/learnings");
const { createUserWithWorkspace } = await import("../auth");
const { listDecisions, decide } = await import("../decisions");
const { buildDelivery, deliveryText } = await import("../modules/design/delivery");
const { buildTools } = await import("../modules/tools");
const J = await import("../modules/design/adJob");
const sharp = (await import("sharp")).default;

type M = "he" | "it";
const RETIRED = "render_design";
const OWNER_LINE = { he: "תמיד לשלב את הלוגו של הסדנה בפינה השמאלית התחתונה.", it: "Metti sempre il logo dell'officina in basso a sinistra." };
const OWNER_RULE = { he: "בלי ורוד.", it: "Niente rosa." };
const PROFILE = {
  he: { services: [{ name: "סדנה זוגית", price: "380 ₪ לזוג", duration: "3 שעות" }], otherPolicies: "מבצע חורף: 10% הנחה לזוג שנרשם עד 31.1", bookingInfo: "WhatsApp 050-0000000" },
  it: { services: [{ name: "Tagliando completo bici", price: "45 €", duration: "1 ora" }], otherPolicies: "sconto del 10% sul tagliando fino al 31 gennaio", bookingInfo: "WhatsApp +39 000 000 0000" },
};
const PREF = { he: "PREF-X-he: להציג את המחיר צמוד לשם השירות", it: "PREF-X-it: mostrare il prezzo accanto al nome del servizio" };
const agent = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key)!;
let sink: Record<string, unknown>[] = [];
let script: (who: string, p: Record<string, unknown>) => Record<string, unknown> = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
let names = new Map<string, string>();
const who = (p: Record<string, unknown>) => {
  const sys = typeof p.system === "string" ? p.system : (p.system as { text: string }[]).map((b) => b.text).join("\n");
  return names.get(/^You are "(.+?)", (an AI agent|a personal)/.exec(sys)?.[1] ?? "") ?? "?";
};
const flat = (p: Record<string, unknown>) => JSON.stringify([p.system, p.tools, p.messages]);
const ids: Record<string, string> = {};

/** T12's existing "custom" business (pre-T5 CMO and social; a 7D.2 designer with the owner's own line and rule). */
function existing(ws: string, m: M) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES (?,?,?,?,0,?,?)").run(ws, m === "he" ? "סדנת דוגמה" : "Bottega di esempio", m, "business", "", JSON.stringify(PROFILE[m]));
  installTeam(ws);
  for (const key of ["cmo", "social"]) {
    const a = agent(ws, key);
    const v1 = catalogContent(key, m, 1)!;
    db().prepare("UPDATE agents SET instructions = ?, catalog_version = 1 WHERE id = ?").run(v1.instructions, a.id);
    db().prepare("UPDATE agent_base SET base = ?, version = 1 WHERE agent_id = ?").run(JSON.stringify(pick(v1)), a.id);
  }
  const d = agent(ws, "designer");
  const old = PAST_TEXTS.designer[m]!.instructions![0];
  db().prepare("UPDATE agents SET instructions = ?, catalog_version = 1 WHERE id = ?").run(old, d.id);
  db().prepare("UPDATE agent_base SET base = ?, version = 1 WHERE agent_id = ?").run(JSON.stringify({ ...pick(catalogContent("designer", m, 1)!), instructions: old }), d.id);
  for (const id of ["shared-rules-runtime", "legacy-names", "routines-adopt"]) db().prepare("INSERT INTO platform_migrations (workspace_id, id, run_id, at) VALUES (?,?,?,0)").run(ws, id, "7d1");
  db().prepare("UPDATE agents SET name = ?, instructions = instructions || ?, rules = rules || ? WHERE id = ?").run(m === "he" ? "נגה · מעצבת" : "Sofia · Designer", `\n${OWNER_LINE[m]}`, `\n${OWNER_RULE[m]}`, d.id);
  learn({ workspaceId: ws, layer: "owner_pref", statement: PREF[m], source: "owner_feedback", confidence: 0.6, retest: "next ad" });
}

/** A designer turn on the web, the owner asking: her request as the model receives it. */
async function designerRequest(ws: string) {
  sink.length = 0;
  script = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
  await runAgentTurn({ agent: agent(ws, "designer"), channel: "web", history: [], userText: "ok", byOwner: true });
  return sink[0];
}

afterEach(() => {
  delete process.env.TAMAR_GUIDANCE;
});

beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel((p, n) => script(who(p), { ...p, n }));
  for (const m of ["he", "it"] as M[]) {
    existing(`${m}-existing`, m);
    ids[`${m}-existing`] = `${m}-existing`;
    const { workspaceId } = createUserWithWorkspace(`t15-${m}@example.test`, "Owner", "a-long-test-password-1", m === "he" ? "עסק חדש" : "Attività nuova", m);
    db().prepare("UPDATE workspaces SET plan = 'business', profile = ? WHERE id = ?").run(JSON.stringify(PROFILE[m]), workspaceId);
    installTeam(workspaceId);
    learn({ workspaceId, layer: "owner_pref", statement: PREF[m], source: "owner_feedback", confidence: 0.6, retest: "next ad" });
    ids[`${m}-new`] = workspaceId;
  }
}, 120_000);

describe.each(["he", "it"] as M[])("market %s", (m) => {
  it("existing business: the T12 release keeps the owner's line and rule, and her model no longer sees the retired tool", async () => {
    const ws = ids[`${m}-existing`];
    const before = await designerRequest(ws);
    expect(flat(before)).toContain(RETIRED); // the 7D.2 text still tells her to call it
    applyUpgrade(ws, REL, { runId: `t15-${m}` });
    const q = listDecisions(ws).find((x) => x.key.startsWith("conflict:") && x.agent.startsWith(m === "he" ? "נגה" : "Sofia"))!;
    expect(decide(ws, q.key, "approve").ok).toBe(true); // the owner keeps both: the new method plus their own line
    const d = agent(ws, "designer");
    expect(d.instructions).toContain(OWNER_LINE[m]);
    expect(d.rules).toContain(OWNER_RULE[m]);
    expect(d.instructions).not.toContain(RETIRED);
    process.env.TAMAR_GUIDANCE = "apply";
    const after = await designerRequest(ws);
    expect(flat(after)).not.toContain(RETIRED);
    expect(flat(after)).toContain(OWNER_LINE[m]);
    expect(((after.tools as { name: string }[]) ?? []).map((t) => t.name)).toContain("open_piece");
  }, 120_000);

  for (const kind of ["existing", "new"] as const)
    it(`${kind} business, apply: offer, booking number, preference, the photo by code and the chosen version reach her`, async () => {
      const ws = ids[`${m}-${kind}`];
      process.env.TAMAR_GUIDANCE = "apply";
      // Offer and booking number in the delivery (the job card's facts).
      const card = deliveryText(buildDelivery(ws, { request: "ad" }));
      expect(card).toContain(`offer: ${PROFILE[m].otherPolicies} [business details: other policies]`);
      expect(card).toContain(`${PROFILE[m].bookingInfo} (as the owner wrote it in the business details`);
      // The preference at make.
      const { chatCard } = await import("../profession/design/chat");
      const j = J.startJob(ws, { request: "ad", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
      expect(await chatCard(ws, j, "make")).toContain(PREF[m]);
      J.finishJob(ws, j.id);

      // Owner → CEO (with a photo) → CMO → designer; neither model copies the photo's id.
      names = new Map(listAgents(ws).map((a) => [a.name, a.catalog_key ?? ""]));
      const cmo = agent(ws, "cmo").name, designer = agent(ws, "designer").name;
      let designerTask = "";
      const use = (name: string, input: unknown) => ({ content: [{ type: "tool_use", id: `toolu_${name}_${sink.length}`, name, input }], stop_reason: "tool_use" });
      const said = new Set<string>();
      script = (w, p) => {
        const msgs = p.messages as { content: unknown }[];
        const back = msgs.length > 1;
        if (w === "ceo" && !back) return use("delegate_task", { specialist: cmo, task: m === "he" ? "מודעה לסדנה" : "Un annuncio per il tagliando" });
        if (w === "cmo" && !back) return use("delegate_task", { specialist: designer, task: m === "he" ? "תכיני מודעה" : "Prepara un annuncio" });
        if (w === "designer" && !said.has("d")) {
          said.add("d");
          const first = msgs[0].content;
          designerTask = typeof first === "string" ? first : JSON.stringify(first);
        }
        return { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" };
      };
      const jpg = (await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 58, g: 123, b: 213 } } }).jpeg().toBuffer()).toString("base64");
      await runAgentTurn({ agent: agent(ws, "ceo"), channel: "web", history: [], userText: m === "he" ? "מודעה, הנה תמונה" : "Un annuncio, ecco una foto", images: [{ mime: "image/jpeg", base64: jpg }], byOwner: true });
      expect(designerTask).toMatch(/attached by the system: media:\S+/);

      // The CEO's fix decision on round one of two: she opens round one.
      const tools = buildTools(ws, ["knowledge", "studio", "design"], "designer") as unknown as { name: string; run: (i: unknown) => Promise<string> }[];
      const run = (n: string, i: unknown) => tools.find((t) => t.name === n)!.run(i);
      const doc = { background: "#1d3b2a", layers: [{ id: "w", kind: "text", lang: m, text: m === "he" ? "ניסוי" : "Prova", family: "Heebo", size: 150, x: 300, y: 80, w: 600, h: 200, fill: "#f3d9a4" }] };
      const v1 = await run("compose_layers", { format: "portrait", subject: `fix ${kind}`, request: "an ad for the service", rationale: "round one", doc });
      await run("revise_layers", { subject: `fix ${kind}`, rationale: "round two", changes: [{ set: { id: "w", size: 190 } }] });
      const p1 = /piece (\S+?)[,)]/.exec(v1)![1];
      names = new Map(listAgents(ws).map((a) => [a.name, a.catalog_key ?? ""]));
      script = (w, p) => {
        const msgs = p.messages as { content: unknown }[];
        if (w === "ceo" && msgs.length === 1) return use("decide_piece", { id: p1, decision: "fix", reason: m === "he" ? "המחיר קטן מדי" : "Il prezzo è troppo piccolo", kind: "quality" });
        return { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" };
      };
      await runAgentTurn({ agent: agent(ws, "ceo"), channel: "web", history: [], userText: m === "he" ? "תתקני את הראשונה" : "Correggi la prima", byOwner: true });
      const later = buildTools(ws, ["knowledge", "studio", "design"], "designer") as unknown as { name: string; run: (i: unknown) => Promise<string> }[];
      const opened = await later.find((t) => t.name === "open_piece")!.run({});
      expect(opened).toContain(`Piece ${p1}`);
      expect(opened).toMatch(/- w text \[300,80,600,200\]/);
    }, 120_000);
});
