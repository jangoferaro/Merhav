/**
 * 7D.3: the guard on the REAL SDK client (only fetch is replaced, nothing leaves the machine). Proves the guard
 * keeps the SDK's own helpers working (stream() and parse() call create() inside), counts each call once, and
 * records a request refused before the model started at zero.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { installSpendGuard, ledgerSpent } from "./spendGuard";

const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
const usage = { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const message = { id: "msg_1", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: "{\"ok\":true}" }], stop_reason: "end_turn", stop_sequence: null, usage };
const sse = () =>
  [
    ["message_start", { type: "message_start", message: { ...message, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } }],
    ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
    ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "hi" } }],
    ["content_block_stop", { type: "content_block_stop", index: 0 }],
    ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 100 } }],
    ["message_stop", { type: "message_stop" }],
  ]
    .map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`)
    .join("");

function client(mode: "ok" | "refuse") {
  let requests = 0;
  const fetch = async (_url: unknown, init?: { body?: unknown }) => {
    requests++;
    if (mode === "refuse") return new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "busy" } }), { status: 529, headers: { "content-type": "application/json" } });
    const body = JSON.parse(String(init?.body ?? "{}"));
    return body.stream ? new Response(sse(), { headers: { "content-type": "text/event-stream" } }) : new Response(JSON.stringify(message), { headers: { "content-type": "application/json" } });
  };
  return { c: new Anthropic({ apiKey: "test", fetch: fetch as never, maxRetries: 0 }), requests: () => requests };
}
const ledger = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "guard-")), "l.jsonl");
const one = (1000 * 4 + 100 * 20) / 1e6;
const p = { model: "m", max_tokens: 500, messages: [{ role: "user" as const, content: "x" }] };

describe("spend guard on the real SDK", () => {
  it("beta stream: works and is counted once", async () => {
    const { c } = client("ok");
    const file = ledger();
    installSpendGuard(c, { capUsd: 1, ledgerFile: file, price: PRICE, maxOutputTokens: 1000 });
    const m = await c.beta.messages.stream(p).finalMessage();
    expect(m.usage.output_tokens).toBe(100);
    await new Promise((r) => setTimeout(r, 0));
    expect(ledgerSpent(file)).toBeCloseTo(one, 6);
  });

  it("plain stream, create and parse: each works and is counted once", async () => {
    const { c } = client("ok");
    const file = ledger();
    installSpendGuard(c, { capUsd: 1, ledgerFile: file, price: PRICE, maxOutputTokens: 1000 });
    await c.messages.stream(p).finalMessage();
    await c.messages.create(p);
    const r = await c.messages.create(p).withResponse();
    expect(r.data.id).toBe("msg_1");
    await c.messages.parse(p as never);
    await new Promise((r) => setTimeout(r, 0));
    expect(ledgerSpent(file)).toBeCloseTo(4 * one, 6);
  });

  it("a request refused before the model started is recorded at zero, and frees its place under the cap", async () => {
    const { c, requests } = client("refuse");
    const file = ledger();
    installSpendGuard(c, { capUsd: 0.05, ledgerFile: file, price: PRICE, maxOutputTokens: 1000 });
    await expect(c.beta.messages.stream(p).finalMessage()).rejects.toThrow();
    await expect(c.messages.create(p)).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(ledgerSpent(file)).toBe(0);
    await expect(c.beta.messages.stream(p).finalMessage()).rejects.toThrow(); // still allowed to try: nothing in flight
    expect(requests()).toBe(3);
  });
});
