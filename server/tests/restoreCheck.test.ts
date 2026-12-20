/**
 * The follow-ups restore starts from the work really delivered to the owner (scripts/tamar/cert/spot/restoreCheck.ts,
 * replay.ts in restore mode). Regression: a restore once ended on a later round that was never critiqued nor delivered.
 * Synthetic records, no case named: any business, any round.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkRestore, jobsStartedBy, type Side } from "../../scripts/tamar/cert/spot/restoreCheck";
import { FU_CASES, FU_ORDER } from "../../scripts/tamar/cert/spot/followups";

const root = path.resolve(import.meta.dirname, "../..");
const u = (n: number) => `0000000${n}-0000-4000-8000-000000000000`.slice(-36);
const pr = (n: number) => `pr_${u(n)}`;
const render = (piece: string, pic: string, asset: string) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: `Rendered post in 1 ms (piece ${piece}, picture ${pic}, layered asset ${asset}).` }] });
const ownerMsg = (t: string) => ({ role: "user", content: t });
const start = { role: "assistant", content: [{ type: "tool_use", name: "start_ad_job", input: {} }] };
const side = (o: { selected: string; status: string; ready: boolean; pieces: [string, string, string][]; crit: Record<string, string>; turn2?: boolean }): Side => ({
  jobs: [{ id: "aj_1", status: o.status, selected: o.selected, selection: JSON.stringify({ ready: o.ready }), created_at: 1 }],
  productions: o.pieces.map(([p, m]) => ({ id: p, status: "in_review", media: JSON.stringify([m]) })),
  critiques: o.pieces.map(([, m], i) => ({ media_id: m, round: i + 1, blind: o.crit[m] ?? null, judgement: o.crit[m] ? `{"verdict":"x","fixMediaId":"${m}"}` : null, tech: "[]" })),
  conversation: [ownerMsg("first"), start, ...o.pieces.map(([p, m, a]) => render(p, m, a)), ...(o.turn2 ? [ownerMsg("second"), start] : [])],
  picture: (m) => Buffer.from(`bytes of ${o.pieces.find((x) => x[1] === m)?.[2]}`),
  asset: (a) => ({ op: { params: { layers: [a] } } }),
});
// recorded: rounds 1..3 made, round 2 delivered (critiqued); a later round 3 exists that was never delivered
const recorded = side({ selected: pr(2), status: "not_ready", ready: false, pieces: [[pr(1), u(11), "a".repeat(24)], [pr(2), u(12), "b".repeat(24)], [pr(3), u(13), "c".repeat(24)]], crit: { [u(12)]: "seen" }, turn2: true });
const ids = new Map([[pr(1), pr(91)], [pr(2), pr(92)], [pr(3), pr(93)], [u(11), u(81)], [u(12), u(82)], [u(13), u(83)]]);
const restored = (selected: string, crit = { [u(82)]: "seen" }) =>
  side({ selected, status: "not_ready", ready: false, pieces: [[pr(91), u(81), "a".repeat(24)], [pr(92), u(82), "b".repeat(24)], [pr(93), u(83), "c".repeat(24)]], crit });

describe("restore check: the follow-up starts from what was delivered", () => {
  it("the delivered round, same picture, layers, status and critique: passes", () => {
    const r = checkRestore(recorded, restored(pr(92)), 1, (id) => ids.get(id));
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(r.ok).toBe(true);
  });
  it("a later round that was not delivered (the bug): fails on piece, picture, layers and critique", () => {
    const r = checkRestore(recorded, restored(pr(93)), 1, (id) => ids.get(id));
    expect(r.ok).toBe(false);
    const bad = r.checks.filter((c) => !c.ok).map((c) => c.what).join(" | ");
    expect(bad).toMatch(/delivered piece/);
    expect(bad).toMatch(/picture/);
    expect(bad).toMatch(/layers/);
  });
  it("an id that was never lined up is not guessed: fails", () => {
    expect(checkRestore(recorded, restored(pr(92)), 1, () => undefined).ok).toBe(false);
  });
  it("a different critique of the delivered picture: fails", () => {
    expect(checkRestore(recorded, restored(pr(92), { [u(82)]: "other" }), 1, (id) => ids.get(id)).ok).toBe(false);
  });
  it("counts only the jobs the restored turns started", () => {
    expect(jobsStartedBy(recorded.conversation as never, 1)).toBe(1);
    expect(jobsStartedBy(recorded.conversation as never, 2)).toBe(2);
  });
});

describe("restore plans send the recorded calls as they were", () => {
  it("no replacement, no key left out, no $LAST_PIECE, no hand-picked critique", () => {
    for (const id of FU_ORDER) {
      const plan = JSON.parse(fs.readFileSync(path.join(root, FU_CASES[id].restorePlan), "utf8")) as { zeroUsage: boolean; turns: Record<string, { steps?: { replace?: unknown; drop?: unknown }[]; critique?: unknown; critiques?: unknown; policy?: boolean }> };
      expect(plan.zeroUsage).toBe(true);
      for (const t of Object.values(plan.turns)) {
        expect(t.policy).toBeFalsy();
        expect(t.critique ?? t.critiques).toBeUndefined();
        for (const s of t.steps ?? []) expect(s.replace ?? s.drop).toBeUndefined();
      }
      expect(JSON.stringify(plan)).not.toContain("$LAST_PIECE");
    }
  });
});
