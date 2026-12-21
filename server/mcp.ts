import type { Request, Response } from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { resolveAuth } from "./auth";
import { db, now } from "./db";
import { brandFor } from "../shared/brand";
import { ENV } from "./env";
import { buildTools } from "./modules/tools";
import { readOutsideMark } from "./modules/paymentTools";
import { bookingTools, listBookings } from "./modules/booking";
import { stayTools } from "./modules/lodging";
import { getAgent, listAgents, runAgentTurn } from "./modules/agents";
import { getProfile } from "./modules/profile";
import { workspaceResults } from "./modules/results";
import { listInbox } from "./modules/handoff";
import type { ToolImpl } from "./llm";
import { withActor } from "./authority";

/**
 * MCP server (Streamable HTTP, stateless): lets AI assistants and automation tools work with a
 * business's data. POST /api/mcp with "Authorization: Bearer <API key>" (keys are created in
 * Settings). Every tool acts on that key's workspace only.
 */
function serverFor(workspaceId: string) {
  const server = new McpServer({ name: brandFor(ENV.market).nameEn, version: "1.0.0" });
  const text = (s: string) => ({ content: [{ type: "text" as const, text: s }] });
  const fail = (e: unknown) => ({ content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }], isError: true });

  // The same tools the platform's own agents use: knowledge, apps and records, messages, bookings.
  const shared: ToolImpl[] = [...buildTools(workspaceId, ["knowledge", "read_data", "write_data", "messaging"], "API"), ...bookingTools(workspaceId), ...stayTools(workspaceId)];
  for (const t of shared) {
    const shape = (t.schema as unknown as z.ZodObject<z.ZodRawShape>).shape ?? {};
    server.registerTool(t.name, { description: t.description, inputSchema: shape }, async (args: unknown) => {
      try {
        // 7D.13: an API key is never the owner: it approves nothing and its messages wait as drafts.
        const out = await withActor({ kind: "api_key" }, () => t.run(args as never));
        // The agents' internal marker for outside text (7D.17-N1: with the payment requests it concerns) is not part of the answer.
        const m = typeof out === "string" ? readOutsideMark(out) : null;
        return text(m ? m.text : out);
      } catch (e) {
        return fail(e);
      }
    });
  }

  server.registerTool("list_agents", { description: "The business's AI agents: id, name, role and what each does." }, async () =>
    text(JSON.stringify(listAgents(workspaceId).map((a) => ({ id: a.id, name: a.name, role: a.role, description: a.description, tools: a.tools }))))
  );

  server.registerTool(
    "ask_agent",
    {
      description: "Send a message to one of the business's agents (as a team member) and get its answer. Uses the plan's AI replies.",
      inputSchema: { agent_id: z.string(), message: z.string().min(1).max(4000) },
    },
    async ({ agent_id, message }) => {
      const agent = getAgent(workspaceId, agent_id);
      if (!agent) return fail(new Error("No such agent. Call list_agents."));
      try {
        return text((await runAgentTurn({ agent, channel: "web", history: [], userText: message, actor: { kind: "api_key" } })).text);
      } catch (e) {
        return fail(e);
      }
    }
  );

  server.registerTool(
    "list_bookings",
    { description: "Appointments in the next N days (default 14), with status and contact.", inputSchema: { days: z.number().int().min(1).max(90).optional() } },
    async ({ days }) => text(JSON.stringify(listBookings(workspaceId, now() - 864e5, now() + (days ?? 14) * 864e5)))
  );

  server.registerTool("get_business_profile", { description: "The business profile the owner filled in: services, prices, hours, policies, FAQ." }, async () =>
    text(JSON.stringify(getProfile(workspaceId)))
  );

  server.registerTool(
    "get_results",
    { description: "What the system did for the business: inquiries, after-hours, bookings, records, messages, value; vs the previous period.", inputSchema: { days: z.number().int().min(7).max(90).optional() } },
    async ({ days }) => {
      const r = workspaceResults(workspaceId, days ?? 30);
      return text(JSON.stringify({ days: r.days, current: r.current, previous: r.previous }));
    }
  );

  server.registerTool("list_customer_conversations", { description: "Customer conversations; those waiting for a person first." }, async () =>
    text(JSON.stringify(listInbox(workspaceId, "all").slice(0, 50)))
  );

  return server;
}

export async function handleMcp(req: Request, res: Response) {
  // With an API key only (as documented): a signed-in browser doesn't open the MCP surface.
  const auth = resolveAuth(req);
  if (!auth || auth.via !== "api_key") {
    res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "Unauthorized: send Authorization: Bearer <API key>" }, id: null });
    return;
  }
  const exists = db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(auth.workspaceId);
  if (!exists) {
    res.status(401).end();
    return;
  }
  const server = serverFor(auth.workspaceId);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  await server.connect(transport);
  // Our req.auth (workspace) differs from the SDK's auth info: pass the plain Node request.
  await transport.handleRequest(req as unknown as Parameters<typeof transport.handleRequest>[0], res, req.body);
}
