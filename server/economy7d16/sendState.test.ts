/**
 * 7D.16 M1: what happened to a paid call decides what the budget keeps. The real Anthropic SDK (1.17) runs against a
 * fake fetch (nothing leaves the process, the key is a dummy), so the errors are the SDK's own:
 *
 *   not sent          no HTTP request reached the provider (no credentials, refused before the request, the SDK's
 *                     own validation, connection refused / DNS failure on every attempt): the reservation is released
 *   rejected          every attempt was answered with an HTTP error (4xx/5xx): nothing was generated, released at $0
 *   sent, unknown     a request went out and the outcome is not known (timeout, reset after connect, a stream broken
 *                     after a 200, a mid-stream error event): the worst case stays held until it is resolved
 *   measured          the response carried usage: priced from it
 *   verified          a provider bill confirms the amount: no source exists today, the field stays empty
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "m1-send-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY = "sk-ant-dummy-for-tests-only"; // dummy: every request is answered by the fake fetch below
const { ENV } = await import("../env");
ENV.dataDir = tmp;
const { openDb, setDb, db } = await import("../db");
const L = await import("../llm");
const B = await import("../modules/economy/budget");
const Anthropic = (await import("@anthropic-ai/sdk")).default;

beforeAll(() => setDb(openDb(":memory:")));

type Row = {
  state: string;
  send_state: string;
  est_usd: number;
  cost_usd: number | null;
  measured_usd: number | null;
  partial_usd: number | null;
  verified_usd: number | null;
  note: string;
};
const rows = (ws: string) =>
  db()
    .prepare(
      "SELECT state, send_state, est_usd, cost_usd, measured_usd, partial_usd, verified_usd, note FROM budget_ledger WHERE workspace_id = ? ORDER BY at, rowid",
    )
    .all(ws) as Row[];

const realFetch = globalThis.fetch;
let fetchCalls = 0;
function fakeFetch(answer: (n: number) => Promise<Response> | Response) {
  fetchCalls = 0;
  globalThis.fetch = (async () => answer(++fetchCalls)) as typeof fetch;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});
const refused = () =>
  Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:443"), {
      code: "ECONNREFUSED",
    }),
  });
const reset = () =>
  Object.assign(new TypeError("fetch failed"), {
    cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }),
  });
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "x-should-retry": "false",
      "request-id": "req_test",
    },
  });
const message = (usage = { input_tokens: 1000, output_tokens: 100 }) => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model: "claude-opus-5-5",
  content: [{ type: "text", text: "ok" }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage,
});
function sse(events: [string, unknown][], thenBreak = false) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const [e, d] of events)
          c.enqueue(enc.encode(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`));
        if (thenBreak)
          c.error(
            Object.assign(new Error("terminated"), { code: "UND_ERR_SOCKET" }),
          );
        else c.close();
      },
    }),
    {
      status: 200,
      headers: {
        "content-type": "text/event-stream",
        "request-id": "req_test",
      },
    },
  );
}
const started = {
  type: "message_start",
  message: {
    ...message({ input_tokens: 2000, output_tokens: 1 }),
    content: [],
    stop_reason: null,
  },
};

const M = "claude-opus-5-5";
const create = () =>
  L.llm().messages.create({
    model: M,
    max_tokens: 100,
    messages: [{ role: "user", content: "hi" }],
  });
const usage = (m: { usage: { input_tokens: number; output_tokens: number } }) =>
  m.usage;
let n = 0;
const ws = () => `m1_${++n}`;

describe("not sent: the reservation is released", () => {
  it("connection refused on every attempt (the SDK retries): released, not_sent", async () => {
    fakeFetch(() => {
      throw refused();
    });
    const w = ws();
    await expect(
      L.budgeted(w, "test", M, 0.32, create, usage),
    ).rejects.toBeInstanceOf(Anthropic.APIConnectionError);
    expect(fetchCalls).toBe(3); // first try + 2 SDK retries, none connected
    expect(rows(w)).toMatchObject([
      { state: "released", send_state: "not_sent", cost_usd: 0 },
    ]);
  }, 20_000);

  it("the SDK's own validation stops the request before any fetch: released, not_sent (was: worst case)", async () => {
    fakeFetch(() => json(200, message()));
    const w = ws();
    // A non-streaming request that may take longer than 10 minutes is refused by the SDK before it is sent.
    const big = () =>
      L.llm().messages.create({
        model: M,
        max_tokens: 128000,
        messages: [{ role: "user", content: "hi" }],
      });
    await expect(
      L.budgeted(w, "test", M, 0.32, big, usage),
    ).rejects.toBeInstanceOf(Anthropic.AnthropicError);
    expect(fetchCalls).toBe(0);
    expect(rows(w)).toMatchObject([
      { state: "released", send_state: "not_sent", cost_usd: 0 },
    ]);
  });

  it("our own code fails while building the request (after the client was taken, before any fetch): released", async () => {
    fakeFetch(() => json(200, message()));
    const w = ws();
    const broken = async () => {
      L.llm();
      throw new TypeError("cannot read the conversation");
    };
    await expect(L.budgeted(w, "test", M, 0.32, broken, usage)).rejects.toThrow(
      /conversation/,
    );
    expect(fetchCalls).toBe(0);
    expect(rows(w)).toMatchObject([
      { state: "released", send_state: "not_sent" },
    ]);
  });

  it("a budget refusal never lets the request out (pdfToText created its stream before the reservation)", async () => {
    fakeFetch(() => json(200, message()));
    const w = ws();
    B.setCap("business_month", w, 0.01);
    await expect(
      L.pdfToText(w, Buffer.from("%PDF-1.4 dummy").toString("base64")),
    ).rejects.toMatchObject({ key: "err.budgetLimit" });
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchCalls).toBe(0);
    expect(rows(w)).toHaveLength(0);
  });
});

describe("rejected by the provider: answered with an error, nothing generated", () => {
  it("HTTP 529 on every attempt: released, rejected", async () => {
    fakeFetch(() =>
      json(529, {
        type: "error",
        error: { type: "overloaded_error", message: "Overloaded" },
      }),
    );
    const w = ws();
    await expect(
      L.budgeted(w, "test", M, 0.32, create, usage),
    ).rejects.toBeInstanceOf(Anthropic.APIError);
    expect(rows(w)).toMatchObject([
      { state: "released", send_state: "rejected", cost_usd: 0 },
    ]);
  });
});

describe("sent, state unknown: the worst case stays held (conservative) until resolved", () => {
  it("a connection reset after connecting: held at the estimate (was: released at $0)", async () => {
    fakeFetch(() => {
      throw reset();
    });
    const w = ws();
    await expect(
      L.budgeted(w, "test", M, 0.32, create, usage),
    ).rejects.toBeInstanceOf(Anthropic.APIConnectionError);
    expect(rows(w)).toMatchObject([
      {
        state: "settled",
        send_state: "unknown",
        cost_usd: 0.32,
        measured_usd: null,
      },
    ]);
    expect(rows(w)[0].note).toMatch(/^failed try/); // older readers (costBasis, costReport) still see an estimate
  }, 20_000);

  it("a timeout: held at the estimate (was: released at $0)", async () => {
    fakeFetch(() => {
      throw new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError",
      );
    });
    const w = ws();
    await expect(
      L.budgeted(w, "test", M, 0.32, create, usage),
    ).rejects.toBeInstanceOf(Anthropic.APIConnectionTimeoutError);
    expect(rows(w)).toMatchObject([
      { state: "settled", send_state: "unknown", cost_usd: 0.32 },
    ]);
  }, 20_000);

  it("a mid-stream error event after the model started: held, with the partial usage seen as a lower bound (was: released at $0)", async () => {
    fakeFetch(() =>
      sse([
        ["message_start", started],
        [
          "error",
          {
            type: "error",
            error: { type: "overloaded_error", message: "Overloaded" },
          },
        ],
      ]),
    );
    const w = ws();
    let s:
      | ReturnType<ReturnType<typeof L.llm>["beta"]["messages"]["stream"]>
      | undefined;
    const run = () => {
      s = L.llm().beta.messages.stream({
        model: M,
        max_tokens: 100,
        messages: [{ role: "user", content: "hi" }],
      });
      s.on("error", () => {});
      return s.finalMessage();
    };
    await expect(
      L.budgeted(
        w,
        "test",
        M,
        0.32,
        run,
        usage,
        () => s?.currentMessage?.usage,
      ),
    ).rejects.toBeInstanceOf(Anthropic.APIError);
    const [r] = rows(w);
    expect(r).toMatchObject({
      state: "settled",
      send_state: "unknown",
      cost_usd: 0.32,
      measured_usd: null,
    });
    expect(r.partial_usd).toBeCloseTo((2000 * 4 + 1 * 20) / 1e6, 9);
  });

  it("a stream broken by the network after a 200: held", async () => {
    fakeFetch(() => sse([["message_start", started]], true));
    const w = ws();
    const run = () => {
      const s = L.llm().beta.messages.stream({
        model: M,
        max_tokens: 100,
        messages: [{ role: "user", content: "hi" }],
      });
      s.on("error", () => {});
      return s.finalMessage();
    };
    await expect(
      L.budgeted(w, "test", M, 0.32, run, usage),
    ).rejects.toBeTruthy();
    expect(rows(w)).toMatchObject([
      { state: "settled", send_state: "unknown", cost_usd: 0.32 },
    ]);
  });

  it("is listed for reconciliation and can be resolved later (admin or usage data); the history is kept", () => {
    const open = B.unknownCalls();
    expect(open.length).toBeGreaterThanOrEqual(4);
    const id = open[0].id;
    B.resolveUnknown(id, { costUsd: 0.05, source: "admin", by: "admin@test" });
    const r = db()
      .prepare(
        "SELECT state, send_state, cost_usd, resolved_by, resolution FROM budget_ledger WHERE id = ?",
      )
      .get(id) as Record<string, unknown>;
    expect(r).toMatchObject({
      state: "settled",
      send_state: "unknown",
      cost_usd: 0.05,
      resolved_by: "admin@test",
      resolution: "admin",
    });
    expect(B.unknownCalls().some((x) => x.id === id)).toBe(false);
    expect(() =>
      B.resolveUnknown(id, { costUsd: 0.01, source: "admin", by: "x" }),
    ).toThrow(/not an open unknown/);
  });
});

describe("measured and verified", () => {
  it("a complete response: settled at the cost of its usage, measured; verified stays empty (no source today)", async () => {
    fakeFetch(() =>
      json(200, message({ input_tokens: 1000, output_tokens: 100 })),
    );
    const w = ws();
    await L.budgeted(w, "test", M, 0.32, create, usage);
    const [r] = rows(w);
    expect(r).toMatchObject({
      state: "settled",
      send_state: "completed",
      verified_usd: null,
    });
    expect(r.measured_usd).toBeCloseTo((1000 * 4 + 100 * 20) / 1e6, 9);
    expect(r.cost_usd).toBe(r.measured_usd);
  });

  it("the agent loop (its stream now made inside the reservation) still runs and is measured", async () => {
    const done = {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 7 },
    };
    fakeFetch(() =>
      sse([
        ["message_start", started],
        [
          "content_block_start",
          {
            type: "content_block_start",
            index: 0,
            content_block: { type: "text", text: "" },
          },
        ],
        [
          "content_block_delta",
          {
            type: "content_block_delta",
            index: 0,
            delta: { type: "text_delta", text: "שלום" },
          },
        ],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", done],
        ["message_stop", { type: "message_stop" }],
      ]),
    );
    const w = ws();
    const r = await L.runToolLoop({
      workspaceId: w,
      feature: "agent",
      system: "s",
      history: [{ role: "user", content: "hi" }],
      tools: [],
    });
    expect(r.text).toBe("שלום");
    expect(fetchCalls).toBe(1);
    expect(rows(w)).toMatchObject([
      { state: "settled", send_state: "completed" },
    ]);
  });

  it("a verified amount can be recorded when a source exists, without changing the measured one", () => {
    const w = ws();
    const res = B.reserve({ ws: w, kind: "llm", what: "x", estUsd: 0.1 });
    if (!res.ok) throw new Error("reserve");
    B.settle(res.id, 0.02, "", { measured: true });
    B.recordVerified(res.id, 0.021, "provider invoice (test)");
    expect(rows(w)[0]).toMatchObject({
      measured_usd: 0.02,
      verified_usd: 0.021,
      cost_usd: 0.021,
    });
  });
});

describe("the six amounts, apart, in one breakdown", () => {
  it("open hold, expected, not sent, sent-unknown, measured, verified", () => {
    const w = ws();
    const mk = (est: number) => {
      const r = B.reserve({ ws: w, kind: "llm", what: "x", estUsd: est });
      if (!r.ok) throw new Error("reserve");
      return r.id;
    };
    mk(0.5); // still open
    B.release(mk(0.3), "no key", "not_sent");
    B.release(mk(0.2), "HTTP 529", "rejected");
    B.holdUnknown(mk(0.4), "timeout");
    B.settle(mk(0.25), 0.03, "", { measured: true });
    const b = B.ledgerBreakdown({ ws: w });
    expect(b.reservedOpen).toEqual({ calls: 1, usd: 0.5 });
    expect(b.expected).toEqual({ calls: 5, usd: 1.65 });
    expect(b.notSent).toEqual({ calls: 1, releasedUsd: 0.3 });
    expect(b.rejected).toEqual({ calls: 1, releasedUsd: 0.2 });
    expect(b.sentUnknown).toEqual({
      calls: 1,
      heldUsd: 0.4,
      resolved: 0,
      resolvedUsd: 0,
    });
    expect(b.measured).toEqual({ calls: 1, usd: 0.03 });
    expect(b.verified).toEqual({
      calls: 0,
      usd: 0,
      source: "none: no provider billing data is connected",
    });
    expect(b.countedUsd).toBe(0.93); // what the caps see: open 0.5 + held 0.4 + measured 0.03
  });

  it("a reservation left open by a crash is closed at its worst case and labelled sent-unknown", () => {
    const w = ws();
    const r = B.reserve({ ws: w, kind: "llm", what: "x", estUsd: 0.2 });
    if (!r.ok) throw new Error("reserve");
    db()
      .prepare("UPDATE budget_ledger SET at = at - 3600000 WHERE id = ?")
      .run(r.id);
    B.expireStale();
    expect(rows(w)[0]).toMatchObject({
      state: "settled",
      send_state: "unknown",
      cost_usd: 0.2,
    });
  });
});

describe("migration: additive and idempotent; old rows keep their meaning", () => {
  it("an old ledger gains the columns twice without harm; an old failed try reads as legacy estimate", async () => {
    const { DatabaseSync } = (await import("node:module")).createRequire(
      import.meta.url,
    )("node:sqlite") as typeof import("node:sqlite");
    const f = path.join(tmp, "old.db");
    const old = new DatabaseSync(f);
    old.exec(
      "CREATE TABLE budget_ledger (id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, workspace_id TEXT NOT NULL, task TEXT NOT NULL DEFAULT '', piece TEXT NOT NULL DEFAULT '', campaign TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, what TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', est_usd REAL NOT NULL, cost_usd REAL, state TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', month TEXT NOT NULL, day TEXT NOT NULL, at INTEGER NOT NULL, settled_at INTEGER)",
    );
    old
      .prepare(
        "INSERT INTO budget_ledger (id, key, workspace_id, kind, what, est_usd, cost_usd, state, note, month, day, at) VALUES ('a','a','old','llm','agent',0.32,0.32,'settled','failed try: boom','2026-11','2026-11-02',1)",
      )
      .run();
    old
      .prepare(
        "INSERT INTO budget_ledger (id, key, workspace_id, kind, what, est_usd, cost_usd, state, note, month, day, at) VALUES ('b','b','old','llm','agent',0.32,0.01,'settled','','2026-11','2026-11-02',2)",
      )
      .run();
    old.close();
    openDb(f).close();
    const d = openDb(f);
    const cols = (
      d.prepare("PRAGMA table_info(budget_ledger)").all() as { name: string }[]
    ).map((c) => c.name);
    for (const c of [
      "send_state",
      "measured_usd",
      "partial_usd",
      "verified_usd",
      "verified_source",
      "resolution",
      "resolved_by",
      "resolved_at",
    ])
      expect(cols).toContain(c);
    const kept = d
      .prepare(
        "SELECT id, state, cost_usd, send_state, measured_usd FROM budget_ledger ORDER BY id",
      )
      .all();
    expect(kept).toEqual([
      {
        id: "a",
        state: "settled",
        cost_usd: 0.32,
        send_state: "",
        measured_usd: null,
      },
      {
        id: "b",
        state: "settled",
        cost_usd: 0.01,
        send_state: "",
        measured_usd: null,
      },
    ]);
    const prev = db();
    setDb(d);
    try {
      const b = B.ledgerBreakdown({ ws: "old" });
      expect(b.legacy).toEqual({
        calls: 2,
        estimatedUsd: 0.32,
        settledUsd: 0.01,
      });
    } finally {
      setDb(prev);
      d.close();
    }
  });
});
