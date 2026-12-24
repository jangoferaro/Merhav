/**
 * 7D.16 M1: the same rules for paid pictures (OpenAI images, real provider code against a fake fetch, dummy key):
 * never sent or answered with an HTTP error: released ($0, the owner's spend request settled at $0); sent with an
 * unknown outcome: the worst case is held and labelled; a picture with usage is measured, one without is an estimate.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "m1-pic-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
const { openDb, setDb, db } = await import("../db");
const sharp = (await import("sharp")).default;
const P = await import("../modules/visual/provider");
const $ = await import("../modules/visual/spend");

beforeAll(() => setDb(openDb(":memory:")));
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.OPENAI_API_KEY;
});

const spec = {
  kind: "food",
  subject: "a bowl of carrots",
  lighting: "soft window light",
  angle: "high",
  distance: "close",
  depthOfField: "shallow",
  palette: ["terracotta"],
  textFree: [],
  format: "portrait",
};
type Row = {
  state: string;
  send_state: string;
  est_usd: number;
  cost_usd: number | null;
  measured_usd: number | null;
  note: string;
};
const rows = (ws: string) =>
  db()
    .prepare(
      "SELECT state, send_state, est_usd, cost_usd, measured_usd, note FROM budget_ledger WHERE workspace_id = ?",
    )
    .all(ws) as Row[];
let n = 0;
async function attempt(
  answer: () => Promise<Response> | Response,
  subject = "",
) {
  const ws = `pic_${++n}`;
  process.env.OPENAI_API_KEY = "dummy-key-for-tests";
  let calls = 0;
  globalThis.fetch = (async () => (calls++, answer())) as typeof fetch;
  P.setProvider(P.openAI);
  $.setAllowance(ws, 5, "owner");
  const req = $.requestSpend(ws, "generate", 0.5, "test picture");
  const out = await P.generate(
    ws,
    { ...spec, subject: spec.subject + subject + n },
    req.id,
  ).then(
    (r) => ({ ok: true as const, r }),
    (e: Error) => ({ ok: false as const, e }),
  );
  return { ws, out, calls, spend: $.requests(ws)[0] };
}
const png = async () =>
  (
    await sharp({
      create: {
        width: 1024,
        height: 1536,
        channels: 3,
        background: { r: 30, g: 120, b: 160 },
      },
    })
      .png()
      .toBuffer()
  ).toString("base64");

describe("pictures: what happened to the call decides what is kept", () => {
  it("connection refused: released, not_sent; the spend request settles at $0 (was: worst case)", async () => {
    const { ws, out, spend } = await attempt(() => {
      throw Object.assign(new TypeError("fetch failed"), {
        cause: { code: "ECONNREFUSED" },
      });
    });
    expect(out.ok).toBe(false);
    expect(rows(ws)).toMatchObject([
      { state: "released", send_state: "not_sent", cost_usd: 0 },
    ]);
    expect(spend.costUsd).toBe(0);
  });

  it("HTTP 500 from the service: released, rejected (was: worst case)", async () => {
    const { ws } = await attempt(
      () =>
        new Response(JSON.stringify({ error: { message: "server error" } }), {
          status: 500,
        }),
    );
    expect(rows(ws)).toMatchObject([
      { state: "released", send_state: "rejected", cost_usd: 0 },
    ]);
  });

  it("a timeout: held at the worst case, sent-unknown", async () => {
    const { ws, spend } = await attempt(() => {
      throw new DOMException(
        "The operation was aborted due to timeout",
        "TimeoutError",
      );
    });
    const [r] = rows(ws);
    expect(r).toMatchObject({ state: "settled", send_state: "unknown" });
    expect(r.cost_usd).toBe(r.est_usd);
    expect(r.note).toMatch(/^failed try/);
    expect(spend.costUsd).toBeCloseTo(r.est_usd, 6);
  });

  it("a 200 without a picture: held (it may have been billed)", async () => {
    const { ws } = await attempt(
      () => new Response("{not json", { status: 200 }),
    );
    expect(rows(ws)).toMatchObject([
      { state: "settled", send_state: "unknown" },
    ]);
  });

  it("a picture with usage: measured; without usage: settled at the estimate, not called measured", async () => {
    const b64 = await png();
    const a = await attempt(
      () =>
        new Response(
          JSON.stringify({
            data: [{ b64_json: b64 }],
            usage: {
              input_tokens: 300,
              output_tokens: 5000,
              input_tokens_details: { text_tokens: 300, image_tokens: 0 },
            },
          }),
          { status: 200 },
        ),
      " a",
    );
    expect(a.out.ok).toBe(true);
    const [m] = rows(a.ws);
    expect(m).toMatchObject({ state: "settled", send_state: "completed" });
    expect(m.measured_usd).toBe(m.cost_usd);
    const b = await attempt(
      () =>
        new Response(JSON.stringify({ data: [{ b64_json: b64 }] }), {
          status: 200,
        }),
      " b",
    );
    const [e] = rows(b.ws);
    expect(e).toMatchObject({
      state: "settled",
      send_state: "completed",
      measured_usd: null,
    });
    expect(e.cost_usd).toBe(e.est_usd);
  });

  it("no key: never sent, released (unchanged)", async () => {
    const ws = `pic_${++n}`;
    P.setProvider(P.openAI);
    $.setAllowance(ws, 5, "owner");
    const req = $.requestSpend(ws, "generate", 0.5, "test picture");
    await expect(
      P.generate(ws, { ...spec, subject: "nokey" }, req.id),
    ).rejects.toThrow(/OPENAI_API_KEY/);
    expect(rows(ws)).toMatchObject([
      { state: "released", send_state: "not_sent" },
    ]);
  });
});
