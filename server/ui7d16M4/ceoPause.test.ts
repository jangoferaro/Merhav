/**
 * 7D.16-M4, owner decision (verbatim): "אפשר לבעל העסק להשהות את המנכ"לית לאחר הסבר ברור על ההשלכות ואישורו."
 * The owner may pause the team lead (Maya / Chiara) only with an explicit confirmation that the server checks;
 * staff cannot pause anyone; pausing any other agent is unchanged. The agent page is told which agent is the
 * team lead, so it can explain what stops. No network, no keys, dummy data only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../db";
import { createUserWithMembership } from "../auth";
import { createApp } from "../index";
import { installTeam } from "../modules/team";
import { teamLead } from "../modules/ownerline";
import { listAgents } from "../modules/agents";
import { translate } from "../../shared/i18n";

setDb(openDb(":memory:"));

let server: Server;
let base = "";
let wsId = "";
let ceo = "";
let other = "";
const jar: Record<string, string> = {};
const call = async (who: string, p: string, body?: unknown) => {
  const res = await fetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const set = res.headers.get("set-cookie");
  if (set) jar[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const paused = (id: string) => (db().prepare("SELECT paused FROM agents WHERE id = ?").get(id) as { paused: string }).paused;

beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await call("owner", "/api/auth/register", { name: "o", email: "owner@ceo.test", password: "tramonto-verde-42", workspaceName: "x", locale: "he" });
  wsId = (db().prepare("SELECT id FROM workspaces LIMIT 1").get() as { id: string }).id;
  installTeam(wsId);
  ceo = teamLead(wsId)!.id;
  other = listAgents(wsId).find((a) => a.id !== ceo && a.parent_id)!.id;
  createUserWithMembership("staff@ceo.test", "s", "tramonto-verde-43", wsId, "member");
  await call("staff", "/api/auth/login", { email: "staff@ceo.test", password: "tramonto-verde-43" });
});
afterAll(() => server.close());

describe("7D.16-M4: pausing the team lead needs the owner's explicit confirmation", () => {
  it("the agent page knows which agent is the team lead", async () => {
    expect((await call("owner", `/api/agents/${ceo}`)).json.team_lead).toBe(true);
    expect((await call("owner", `/api/agents/${other}`)).json.team_lead).toBe(false);
  });

  it("without the confirmation the server refuses (409, with the reason in the owner's language) and nothing changes", async () => {
    const r = await call("owner", `/api/agents/${ceo}/pause`, {});
    expect(r.status).toBe(409);
    expect(r.json.code).toBe("confirm_team_lead");
    expect(r.json.error).toBe(translate("he", "agent.lead.confirmNeeded", { name: teamLead(wsId)!.name }));
    expect(paused(ceo)).toBe("");
    // A wrong word is not a confirmation either.
    expect((await call("owner", `/api/agents/${ceo}/pause`, { confirm: "yes" })).status).toBe(409);
    expect(paused(ceo)).toBe("");
  });

  it("staff cannot pause the team lead (or anyone), confirmation or not", async () => {
    expect((await call("staff", `/api/agents/${ceo}/pause`, { confirm: "pause_team_lead" })).status).toBe(403);
    expect((await call("staff", `/api/agents/${other}/pause`, {})).status).toBe(403);
    expect(paused(ceo)).toBe("");
    expect(paused(other)).toBe("");
  });

  it("with the confirmation the owner pauses the team lead (kept, not deleted) and can bring her back", async () => {
    const r = await call("owner", `/api/agents/${ceo}/pause`, { confirm: "pause_team_lead" });
    expect(r.status).toBe(200);
    expect(paused(ceo)).toBe("owner");
    expect(listAgents(wsId).some((a) => a.id === ceo)).toBe(true);
    expect((await call("owner", `/api/agents/${ceo}/resume`, {})).status).toBe(200);
    expect(paused(ceo)).toBe("");
  });

  it("pausing any other agent is unchanged (no extra confirmation on the server)", async () => {
    expect((await call("owner", `/api/agents/${other}/pause`, {})).status).toBe(200);
    expect(paused(other)).toBe("owner");
    await call("owner", `/api/agents/${other}/resume`, {});
  });

  it("choosing who stays active on the plan page cannot drop the team lead without the same confirmation", async () => {
    const keep = listAgents(wsId).map((a) => a.id).filter((id) => id !== ceo);
    const r = await call("owner", "/api/agents-limit/choose", { keep });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe("confirm_team_lead");
    expect(paused(ceo)).toBe("");
    expect((await call("owner", "/api/agents-limit/choose", { keep, confirm: "pause_team_lead" })).status).toBe(200);
    expect(paused(ceo)).toBe("owner");
    // Keeping her (the usual case) needs nothing extra.
    expect((await call("owner", "/api/agents-limit/choose", { keep: [...keep, ceo] })).status).toBe(200);
    expect(paused(ceo)).toBe("");
  });

  it("when she is paused, the owner's message says she is paused and how to bring her back, not that the plan is short", () => {
    for (const l of ["he", "it"] as const) {
      const s = translate(l, "err.agentPaused", { name: "X" });
      expect(s).not.toMatch(l === "he" ? /המסלול כולל פחות/ : /il tuo piano include meno/);
    }
  });
});
