/**
 * F24: the agent loop. (a) The answer hit max_tokens: the tool call in it was dropped (rightly, its
 * input may be cut), but the turn ended on the model's "I'll do it now" text, so the owner believed it
 * was done. (b) The iteration cap was hit right after tools ran: the model never saw their results and
 * the turn ended on text written before them. Now both end with a plain note, and are recorded.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const script = vi.hoisted(() => ({ replies: [] as object[] }));
vi.mock("@anthropic-ai/sdk", () => {
  class AnthropicError extends Error {}
  class Anthropic {
    static AnthropicError = AnthropicError;
    beta = {
      messages: {
        stream: () => {
          const msg = script.replies.shift();
          return { on: () => undefined, finalMessage: async () => msg };
        },
      },
    };
  }
  return { default: Anthropic, Anthropic };
});

const { freshDb } = await import("./errands.setup");
const { runToolLoop } = await import("../llm");
const { listActions } = await import("../actionResults");
const { z } = await import("zod");

const usage = { input_tokens: 1, output_tokens: 1 };
const said = (text: string, tool = false, stop = tool ? "tool_use" : "end_turn") => ({
  content: [{ type: "text", text }, ...(tool ? [{ type: "tool_use", id: `t${Math.random()}`, name: "book", input: {} }] : [])],
  stop_reason: stop,
  usage,
});
let ran = 0;
const tools = [{ name: "book", description: "", inputSchema: { type: "object", properties: {} }, schema: z.object({}), run: async () => (ran++, "Booked") }];

beforeEach(() => {
  freshDb();
  ran = 0;
});

describe("F24 a turn that ended before its action", () => {
  it("max_tokens dropped the tool call: the owner is not left with 'doing it now' (he)", async () => {
    // RC check E01: a step cut at the chat cap is made once more with a larger allowance; cut again, the turn ends as before.
    script.replies = [said("אני קובעת את התור עכשיו.", true, "max_tokens"), said("אני קובעת את התור עכשיו.", true, "max_tokens")];
    const r = await runToolLoop({ workspaceId: "he1", feature: "t", system: "", history: [{ role: "user", content: "קבעי" }], tools: tools as never });
    expect(ran).toBe(0);
    expect(r.text).toMatch(/לא בוצעה/);
    expect(listActions("he1").find((x) => x.kind === "agent.turn")).toMatchObject({ status: "FAILED" });
  });

  it("the cap was hit after tools ran: said and recorded (it)", async () => {
    script.replies = [said("Prenoto.", true), said("Ancora una.", true)];
    const r = await runToolLoop({ workspaceId: "it1", feature: "t", system: "", history: [{ role: "user", content: "prenota" }], tools: tools as never, maxIterations: 2 });
    expect(ran).toBe(2);
    expect(r.text).toMatch(/interrotto/i);
    expect(listActions("it1").find((x) => x.kind === "agent.turn")).toMatchObject({ status: "PARTIAL_SUCCESS" });
  });
});
