/**
 * 7D.16 M1: paid services without a budget reservation (the studio's picture generator) were metered only when they
 * succeeded. A request sent with an unknown outcome (timeout, a 200 without a picture) may have been billed: it now
 * leaves an estimated usage row labelled sent-unknown. Never sent / HTTP error: nothing is recorded (nothing billed).
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
const { openDb, setDb, db } = await import("../db");
const { withMeter } = await import("../modules/economy/metering");
const G = await import("../modules/studio/imagegen");

beforeAll(() => setDb(openDb(":memory:")));
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.OPENAI_API_KEY;
});
const usage = (ws: string) =>
  db()
    .prepare("SELECT route, basis, cost_usd FROM usage WHERE workspace_id = ?")
    .all(ws) as { route: string; basis: string; cost_usd: number | null }[];
async function run(ws: string, answer: () => Response | Promise<Response>) {
  process.env.OPENAI_API_KEY = "dummy-key-for-tests";
  globalThis.fetch = (async () => answer()) as typeof fetch;
  await withMeter({ workspaceId: ws }, () =>
    G.generateImage(
      "a bowl of carrots",
      "square",
      "photo",
      false,
      "medium",
      "gpt-image-2",
    ),
  ).catch(() => undefined);
  return usage(ws);
}

describe("service meter: failed tries by what happened", () => {
  it("timeout: an estimated row, labelled sent-unknown", async () => {
    expect(
      await run("sv1", () => {
        throw new DOMException(
          "The operation was aborted due to timeout",
          "TimeoutError",
        );
      }),
    ).toEqual([
      {
        route: "image-generate",
        basis: "estimated_service_unknown",
        cost_usd: 0.05,
      },
    ]);
  });
  it("a 200 without a picture: an estimated row, labelled sent-unknown", async () => {
    expect(await run("sv2", () => new Response("{}", { status: 200 }))).toEqual(
      [
        {
          route: "image-generate",
          basis: "estimated_service_unknown",
          cost_usd: 0.05,
        },
      ],
    );
  });
  it("never connected or an HTTP error: nothing recorded", async () => {
    expect(
      await run("sv3", () => {
        throw Object.assign(new TypeError("fetch failed"), {
          cause: { code: "ECONNREFUSED" },
        });
      }),
    ).toEqual([]);
    expect(
      await run(
        "sv4",
        () =>
          new Response(JSON.stringify({ error: { message: "boom" } }), {
            status: 500,
          }),
      ),
    ).toEqual([]);
  });
});
