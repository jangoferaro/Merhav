/**
 * 7D.17 N2: "הפנייה נצפתה" has real evidence only when a signed-in person of the team opens the case in the inbox
 * (GET /api/inbox/:id, which the app and the notice's link use). Before that, seen_by_team is unknown. Dummy data,
 * no network (no mail or WhatsApp configured: the notice fails, the case is still saved).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb } from "../db";
import { appendMessages, findOrCreateConversation, saveAgent } from "../modules/agents";
import { handoffTool } from "../modules/handoff";
import { buildTools } from "../modules/tools";
import { createApp } from "../index";

setDb(openDb(":memory:"));
let server: Server;
let base: string;
let cookie = "";
const call = async (p: string, body?: unknown) => {
  const res = await fetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
};
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

describe("7D.17 N2 seen in the inbox", () => {
  it("it: unknown until the owner opens the case; then yes (and the notice is still failed)", async () => {
    await call("/api/auth/register", { name: "Giulia", email: "g@test.it", password: "tramonto-verde-42", workspaceName: "Salone", locale: "it" });
    const ws = (await call("/api/me")).json.workspace.id as string;
    const agent = saveAgent(ws, { name: "Sara", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
    const conv = findOrCreateConversation(ws, agent.id, "agent", "whatsapp", "whatsapp:+393471119002", "reclamo");
    appendMessages(conv, [{ role: "user", content: "Voglio parlare con una persona" }]);
    await (handoffTool(ws, conv, "Sara") as unknown as { run: (x: object) => Promise<string> }).run({ reason: "reclamo", summary: "cliente chiede una persona" });
    const rec = async () => {
      const t = (buildTools(ws, ["read_data"], "agent") as unknown as { name: string; run: (x: object) => Promise<string> }[]).find((x) => x.name === "list_service_cases")!;
      return (JSON.parse(await t.run({})) as { cases: { record: Record<string, string> }[] }).cases[0].record;
    };
    expect((await rec()).seen_by_team).toBe("unknown");
    await call("/api/inbox"); // the list alone is not opening the case
    expect((await rec()).seen_by_team).toBe("unknown");
    expect((await call(`/api/inbox/${conv}`)).status).toBe(200);
    expect(await rec()).toMatchObject({ seen_by_team: "yes", owner_notice: "failed", in_handling: "unknown" });
  });
});
