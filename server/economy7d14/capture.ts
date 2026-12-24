/**
 * 7D.14 T3: the real requests the product assembles, captured from a fake model (no network, no money). Installs the
 * whole team for a dummy business in each market and runs one turn per agent and channel; every request the loop would
 * send is kept as it is. Used by the request-size measurement and by the byte-identity check of CACHE_SPLIT off.
 */
import crypto from "node:crypto";

export type Captured = { market: string; agent: string; channel: string; calls: Record<string, unknown>[] };

export async function installFakeModel(reply: (p: Record<string, unknown>, n: number) => Record<string, unknown> = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" })) {
  const L = await import("../llm");
  const sink: Record<string, unknown>[] = [];
  const c = L.llm() as unknown as { beta: { messages: { stream: unknown } } };
  c.beta.messages.stream = (p: Record<string, unknown>) => {
    sink.push(structuredClone(p));
    const r = reply(p, sink.length);
    return { on: () => undefined, finalMessage: async () => ({ id: `f${sink.length}`, type: "message", role: "assistant", model: p.model, usage: { input_tokens: 10, output_tokens: 10 }, ...r }), abort: () => undefined };
  };
  return sink;
}

export const sha = (x: unknown) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);

/** Characters of the parts of one request: tool definitions, the system prompt (stable / after the breakpoint), messages. */
export function partsOf(p: Record<string, unknown>) {
  const tools = JSON.stringify(p.tools ?? []).length;
  const sys = p.system as string | { text: string; cache_control?: unknown }[];
  const stable = typeof sys === "string" ? 0 : sys.filter((b) => b.cache_control).reduce((n, b) => n + b.text.length, 0);
  const all = typeof sys === "string" ? sys.length : sys.reduce((n, b) => n + b.text.length, 0);
  return { tools, systemStable: stable, systemTail: all - stable, system: all, messages: JSON.stringify(p.messages ?? []).length, toolCount: ((p.tools as unknown[]) ?? []).length };
}
