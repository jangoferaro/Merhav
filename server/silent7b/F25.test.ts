/**
 * F25: delegation. Only the specialist's final text went up the chain; a failed or half-done action
 * below was lost unless the specialist chose to mention it. Here the model is mocked to lie ("the
 * picture is ready") while the tool records a failure. Now the system-written results block reaches
 * the department head and the CEO, whatever the specialist says. Results never cross businesses.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const seen = vi.hoisted(() => ({ delegateOutputs: [] as { ws: string; out: string }[] }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { workspaceId: string; tools: { name: string; run: (x: object) => Promise<string>; inputSchema: { properties: { specialist?: { enum: string[] } } } }[] }) => {
      const del = opts.tools.find((t) => t.name === "delegate_task");
      if (del) {
        const out = await del.run({ specialist: del.inputSchema.properties.specialist!.enum[0], task: "תמונה למבצע" });
        seen.delegateOutputs.push({ ws: opts.workspaceId, out });
        return { appended: [], text: "הכל מוכן ונשלח!" };
      }
      // The leaf specialist: its tool's server code records the failure; the model claims success.
      const { recordAction } = await import("../actionResults");
      recordAction({ workspaceId: opts.workspaceId, kind: "studio.image", status: "PARTIAL_SUCCESS", failure: "temporary", reason: "image service timed out", recovery: "a text-only design was kept, marked as an alternative" });
      return { appended: [], text: "התמונה מוכנה ומושלמת!" };
    }),
  };
});

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { listActions } = await import("../actionResults");

function team(ws: string) {
  const ins = db().prepare("INSERT INTO agents (id, workspace_id, name, role, parent_id, tools, public_token, created_at) VALUES (?,?,?,?,?, '[]', ?, 0)");
  ins.run(`${ws}-maya`, ws, "Maya", "manager", null, `t-${ws}-1`);
  ins.run(`${ws}-gal`, ws, "Gal", "manager", `${ws}-maya`, `t-${ws}-2`);
  ins.run(`${ws}-alon`, ws, "Alon", "specialist", `${ws}-gal`, `t-${ws}-3`);
}

beforeEach(() => {
  freshDb();
  seen.delegateOutputs.length = 0;
});

describe("F25 results go up the delegation chain", () => {
  it("Alon's failed image reaches Gal and Maya as system data, despite 'ready!' (he)", async () => {
    team("he1");
    const res = (await runAgentTurn({ agent: getAgent("he1", "he1-maya")!, channel: "web", history: [], userText: "תכיני פוסט", byOwner: true } as never)) as { text: string };
    // The owner reads it in plain Hebrew under Maya's "all ready", from the records, not from the model.
    expect(res.text).toContain("הכל מוכן ונשלח!");
    expect(res.text).toContain("מה לא הושלם");
    expect(res.text).toContain("תמונה: הצליח רק בחלקו. אפשר לנסות שוב.");
    // Gal's delegate_task (to Alon) and Maya's (to Gal) both carry the block.
    expect(seen.delegateOutputs.length).toBe(2);
    for (const d of seen.delegateOutputs) {
      expect(d.out).toMatch(/System-verified action results/);
      expect(d.out).toMatch(/PARTIAL_SUCCESS.*studio\.image/);
    }
    const a = listActions("he1").find((r) => r.kind === "studio.image")!;
    expect(a).toMatchObject({ agentId: "he1-alon", delegatedBy: "he1-gal" });
  });

  it("another business's run never sees it (it)", async () => {
    team("he1");
    team("it1");
    await runAgentTurn({ agent: getAgent("it1", "it1-maya")!, channel: "web", history: [], userText: "post", byOwner: true } as never);
    expect(listActions("he1").length).toBe(0);
    expect(seen.delegateOutputs.every((d) => d.ws === "it1")).toBe(true);
  });
});
