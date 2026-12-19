/**
 * T16 (owner decisions 4, item 1): the Italian review of Giada, the parts that change the designer's stored method.
 * Designer version 3 (releases.ts DESIGNER_METHOD_V3, he + it, added to the T12 release `t12-designer-track`):
 *   1. catalog: versions 1 and 2 are exactly as shipped (restorable history); v3 is the new method; the release targets it;
 *   2. G006/G083: every tool the text names is offered to the designer in the owner chat, in both markets; no peer is
 *      named by person (the stored text cannot follow a rename; the tool texts name the business's own people);
 *   3. G019: in the reduced path with the switch on (advise.ts structuredSystem) every tool name goes and the text still
 *      reads (no dangling preposition); with the switch off the text is sent as stored;
 *   4. existing businesses, he and it, on fixtures only: an untouched v2 designer takes v3; an owner-edited one keeps the
 *      owner's text and a conflict is opened, in the owner's language; a renamed designer with her own rules keeps
 *      name and rules and takes the method; "keep both" keeps only the owner's line; a new business installs v3 and
 *      has nothing to upgrade; rollback is byte for byte;
 *   5. the documented request diff: every agent x channel of both markets (the requests.test.ts matrix); only the
 *      designer's two keys per market change, in `system` only, by exactly the method text.
 * A scripted model only: no network, no money. No real business is touched. T16_EVIDENCE=1 writes
 * docs/agents-audit/tamar/T16/request-diff.json and upgrade-previews.txt.
 */
import { beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("../db");
const { installFakeModel, sha } = await import("../economy7d14/capture");
const { NOW_LINE_RE } = await import("../../shared/time");
const { catalogContent, latestVersion } = await import("../upgrades/catalog");
const { pick } = await import("../upgrades/merge");
const { RELEASE_T12_DESIGNER_TRACK, DESIGNER_METHOD_V3 } = await import("../upgrades/releases");
const { applyUpgrade, rollbackUpgrade } = await import("../upgrades/engine");
const { previewUpgrade, renderPreview } = await import("../upgrades/preview");
const { installTeam } = await import("../modules/team");
const { listAgents, runAgentTurn } = await import("../modules/agents");
const { TEAM_HE } = await import("../../shared/team/he");
const { TEAM_IT } = await import("../../shared/team/it");
const { LOOP_TOOLS, structuredSystem } = await import("../profession/design/advise");
const { designerSystem } = await import("../modules/design/pipeline");
const { listDecisions, decide } = await import("../decisions");

type M = "he" | "it";
const MARKETS: M[] = ["he", "it"];
const REL = RELEASE_T12_DESIGNER_TRACK;
const OUT = path.resolve(import.meta.dirname, "../../docs/agents-audit/tamar/T16");
const EVIDENCE = process.env.T16_EVIDENCE === "1";
const TEAMS = { he: TEAM_HE, it: TEAM_IT };
const OWNER_LINE = { he: "תמיד לשלב את הלוגו של הסדנה בפינה השמאלית התחתונה.", it: "Metti sempre il logo dell'officina in basso a sinistra." };
const agent = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key)!;
const v = (m: M, n: number) => catalogContent("designer", m, n)!;
let sink: Record<string, unknown>[] = [];
const previews: string[] = [];

beforeAll(async () => {
  setDb(openDb(":memory:"));
  sink = await installFakeModel();
});

function business(id: string, m: M) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES (?,?,?,?,0,?,?)").run(id, m === "he" ? "סדנת דוגמה" : "Bottega di esempio", m, "business", "", "{}");
  installTeam(id);
}
/** As a business installed under T12: the designer on version 2 (the T12 method), her base recorded at version 2. */
function atT12(ws: string, m: M) {
  const d = agent(ws, "designer");
  db().prepare("UPDATE agents SET instructions = ?, catalog_version = 2 WHERE id = ?").run(v(m, 2).instructions, d.id);
  db().prepare("UPDATE agent_base SET base = ?, version = 2 WHERE agent_id = ?").run(JSON.stringify(pick(v(m, 2))), d.id);
}

describe("T16 designer v3: catalog and release", () => {
  it("versions 1 and 2 are as shipped; v3 is the new method in each market; the T12 release targets it", () => {
    expect(latestVersion("designer")).toBe(3);
    expect(REL.targets.designer).toBe(3);
    for (const m of MARKETS) {
      const market = TEAMS[m].members.find((x) => x.key === "designer")!;
      expect(v(m, 1).instructions).toBe(market.instructions);
      expect(v(m, 2).instructions).toBe(market.instructions);
      expect(v(m, 3).instructions).toBe(DESIGNER_METHOD_V3[m]);
      // Only the instructions move: rules, tools, name, description as before (no tool added or removed).
      expect({ ...pick(v(m, 3)), instructions: "" }).toEqual({ ...pick(v(m, 2)), instructions: "" });
    }
    expect(DESIGNER_METHOD_V3.he).toMatch(/[א-ת]/);
    expect(DESIGNER_METHOD_V3.it).not.toMatch(/[\u0590-\u05FF]/);
  });
});

describe("T16 G006/G083/G019: the method against the real tools, in both markets", () => {
  it("every tool the method names is offered to the designer in the owner chat; no peer is named by person", async () => {
    for (const m of MARKETS) {
      const ws = `tools_${m}`;
      business(ws, m);
      const d = agent(ws, "designer");
      expect(d.instructions).toBe(DESIGNER_METHOD_V3[m]); // a new business installs v3
      // The tools as the model receives them in an owner-chat turn (ask_teammate is added by the turn, not by buildTools).
      sink.length = 0;
      await runAgentTurn({ agent: d, channel: "web", history: [], userText: m === "he" ? "מודעה" : "un annuncio", depth: 1 });
      const offered = new Set(((sink[0].tools ?? []) as { name: string }[]).map((t) => t.name));
      expect(offered.size).toBeGreaterThan(30);
      const named = DESIGNER_METHOD_V3[m].match(/\b[a-z]+(?:_[a-z]+)+\b/g)!.filter((w) => w !== "unknown");
      expect(named.length).toBeGreaterThan(12);
      for (const t of named) expect(offered.has(t), `${m}: ${t}`).toBe(true);
      // The new-ad path and the adaptation path both have their tools.
      for (const t of ["ask_concept_team", "choose_direction", "reject_concepts", "propose_directions", "revise_layers", "critique_design"]) expect(named, `${m}: ${t}`).toContain(t);
      // No person's name from either market's team (the business may rename them; the tool texts resolve the names).
      // (Checked for the two peers the method talks about: some Hebrew first names are also common words, e.g. "שני".)
      const people = [...TEAM_HE.members, ...TEAM_IT.members].filter((x) => x.key === "creative" || x.key === "copywriter").map((x) => x.person).filter((p): p is string => !!p);
      expect(people.length).toBe(4);
      for (const p of people) expect(DESIGNER_METHOD_V3[m].includes(p), `${m}: ${p}`).toBe(false);
    }
  });

  it("reduced path: switch off sends the method as stored; switch on removes every tool name and leaves no dangling words", () => {
    const prev = process.env.TAMAR_GUIDANCE;
    try {
      for (const m of MARKETS) {
        const ws = `tools_${m}`;
        delete process.env.TAMAR_GUIDANCE;
        const off = designerSystem(ws);
        expect(off).toContain(DESIGNER_METHOD_V3[m]);
        expect(structuredSystem(ws, off)).toBe(off);
        process.env.TAMAR_GUIDANCE = "apply";
        const on = structuredSystem(ws, designerSystem(ws));
        for (const t of LOOP_TOOLS) expect(on.includes(t), `${m}: ${t}`).toBe(false);
        const end = m === "he" ? "רק מה שבפרופיל העסק." : "solo quelli del profilo dell'attività.";
        const method = on.slice(on.indexOf(m === "he" ? "את המעצבת" : "Sei la designer"), on.indexOf(end) + end.length);
        expect(method.split("\n")).toHaveLength(4);
        expect(method).not.toMatch(/\s[,.;:)]|\(\s|\s{2,}|\b(?:con|o|oppure)\s*[,.;:)]|(?:^|\s)(?:עם|או)\s*[,.;:)]/);
        if (EVIDENCE) previews.push(`== reduced path, switch on, ${m}: the method as the model reads it\n${method}`);
      }
    } finally {
      if (prev === undefined) delete process.env.TAMAR_GUIDANCE;
      else process.env.TAMAR_GUIDANCE = prev;
    }
  });
});

describe("T16 existing businesses through the T12 release (fixtures only, he and it)", () => {
  it("untouched v2 takes v3; owner-edited keeps the owner's text with a conflict in the owner's language; renamed with her own rules keeps them; a new business has nothing to do; rollback is exact", () => {
    for (const m of MARKETS) {
      // untouched
      const a = `t16_plain_${m}`;
      business(a, m);
      atT12(a, m);
      const before = JSON.stringify(agent(a, "designer"));
      const pa = previewUpgrade(a, REL);
      const pd = pa.agents.find((x) => x.key === "designer")!;
      expect(pd).toMatchObject({ from: 2, to: 3, conflicts: [] });
      expect(pd.changes.map((c) => c.field)).toEqual(["instructions"]);
      expect(pd.changes[0].after).toBe(DESIGNER_METHOD_V3[m]);
      previews.push(`== ${m}: designer untouched at v2\n${renderPreview(pa)}`);
      const ra = applyUpgrade(a, REL, { runId: `t16-a-${m}` });
      expect(agent(a, "designer").instructions).toBe(DESIGNER_METHOD_V3[m]);
      rollbackUpgrade(a, ra.runId);
      expect(JSON.stringify(agent(a, "designer"))).toBe(before);

      // owner-edited: never overwritten; a conflict for the owner, in the owner's language
      const b = `t16_edited_${m}`;
      business(b, m);
      atT12(b, m);
      const d = agent(b, "designer");
      const mine = `${v(m, 2).instructions}\n${OWNER_LINE[m]}`;
      db().prepare("UPDATE agents SET instructions = ? WHERE id = ?").run(mine, d.id);
      const pb = previewUpgrade(b, REL);
      expect(pb.agents.find((x) => x.key === "designer")!.conflicts).toEqual(["instructions"]);
      expect(pb.owner.join(" ")).toMatch(m === "he" ? /[א-ת]/ : /istruzioni/);
      previews.push(`== ${m}: designer edited by the owner\n${renderPreview(pb)}`);
      applyUpgrade(b, REL, { runId: `t16-b-${m}` });
      expect(agent(b, "designer").instructions).toBe(mine);
      const q = listDecisions(b).find((x) => x.key.startsWith("conflict:"))!;
      expect(q).toBeTruthy();
      // "keep both": the v3 method plus only the owner's own line (the v2 text is recognised as the platform's).
      expect(decide(b, q.key, "approve").ok).toBe(true);
      expect(agent(b, "designer").instructions).toBe(`${DESIGNER_METHOD_V3[m]}\n${OWNER_LINE[m]}`);

      // renamed, with her own rule: name and rules kept, the method taken (the field she did not edit)
      const c = `t16_renamed_${m}`;
      business(c, m);
      atT12(c, m);
      const dc = agent(c, "designer");
      const name = m === "he" ? "נגה · מעצבת" : "Sofia · Designer";
      const rules = `${dc.rules}\n${m === "he" ? "בלי ורוד." : "Niente rosa."}`;
      db().prepare("UPDATE agents SET name = ?, rules = ? WHERE id = ?").run(name, rules, dc.id);
      applyUpgrade(c, REL, { runId: `t16-c-${m}` });
      expect(agent(c, "designer")).toMatchObject({ name, rules, instructions: DESIGNER_METHOD_V3[m] });

      // new business: installed on v3, nothing for the designer to do
      const n = `t16_new_${m}`;
      business(n, m);
      expect(agent(n, "designer").instructions).toBe(DESIGNER_METHOD_V3[m]);
      const pn = previewUpgrade(n, REL).agents.find((x) => x.key === "designer");
      expect(!pn || (pn.from === pn.to && pn.changes.length === 0)).toBe(true);
    }
  });
});

describe("T16 documented request diff (the requests.test.ts matrix)", () => {
  async function captureAll(market: M, id: string, designerAt: 2 | 3) {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(id, "Studio Demo", market, "business");
    installTeam(id);
    if (designerAt === 2) atT12(id, market);
    const out: Record<string, Record<string, unknown>> = {};
    for (const a of listAgents(id)) {
      const chans = a.widget_enabled ? ["whatsapp", "widget"] : !a.parent_id ? ["web"] : ["web", "routine"];
      for (const ch of chans) {
        sink.length = 0;
        await runAgentTurn({ agent: a, channel: ch, history: [], userText: "שלום / buongiorno", byOwner: ch === "web" && !a.parent_id, conversationId: ch === "whatsapp" || ch === "widget" ? "conv1" : undefined, customerContact: ch === "whatsapp" ? "+972500000001" : undefined });
        const req = sink[0];
        out[`${market}:${a.catalog_key}:${ch}`] = { ...req, system: String(req.system).replace(NOW_LINE_RE, "Today is DATE.") };
      }
    }
    return out;
  }

  it("only the designer's keys change, in system only, by exactly the method text; every other request is byte-identical", async () => {
    const diff: Record<string, unknown> = {};
    for (const m of MARKETS) {
      const old = await captureAll(m, `rq_old_${m}`, 2);
      const nw = await captureAll(m, `rq_new_${m}`, 3);
      expect(Object.keys(nw)).toEqual(Object.keys(old));
      const changed: string[] = [];
      for (const k of Object.keys(old)) {
        const a = old[k];
        const b = nw[k];
        if (!k.includes(":designer:")) {
          expect(sha(b), k).toBe(sha(a));
          continue;
        }
        changed.push(k);
        expect(JSON.stringify(b.tools), k).toBe(JSON.stringify(a.tools));
        expect(JSON.stringify(b.messages), k).toBe(JSON.stringify(a.messages));
        expect(String(a.system).split(v(m, 2).instructions).length, k).toBe(2);
        expect(b.system, k).toBe(String(a.system).replace(v(m, 2).instructions, DESIGNER_METHOD_V3[m]));
        diff[k] = { part: "system", what: "the designer's stored method, v2 -> v3 (instructions only)", before: String(a.system).length, after: String(b.system).length, sha: [sha(a), sha(b)] };
      }
      expect(changed).toEqual([`${m}:designer:web`, `${m}:designer:routine`]);
      diff[`${m}:*`] = { keys: Object.keys(old).length, changed: changed.length };
    }
    if (EVIDENCE) {
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(path.join(OUT, "request-diff.json"), JSON.stringify({ note: "Every agent x channel, he and it (server/economy7d14/requests.test.ts matrix). Old = a business on designer v2 (every business today). New = a new business (v3) or one the T12 release moved. Only these keys differ; every other key is byte-identical.", method: { he: { v2: v("he", 2).instructions.length, v3: DESIGNER_METHOD_V3.he.length }, it: { v2: v("it", 2).instructions.length, v3: DESIGNER_METHOD_V3.it.length } }, keys: diff }, null, 1));
      fs.writeFileSync(path.join(OUT, "upgrade-previews.txt"), `${previews.join("\n\n")}\n`);
    }
  }, 300_000);
});
