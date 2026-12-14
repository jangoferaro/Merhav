/**
 * X7: two site-chat agents after set-up. One source of truth (workspaces.front_desk_agent_id) now
 * decides who answers; the industry receptionist keeps its trade knowledge; nothing is deleted or
 * switched off; public links and conversations stay. Hebrew and Italian.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db, newId } from "../../db";
import { installTeam, addFrontDesk } from "../../modules/team";
import { installTemplate } from "../../modules/templates";
import { getAgentByToken } from "../../modules/agents";
import { frontDeskOf, setFrontDesk, widgetAgents } from "../frontDesk";
import { applyUpgrade, planUpgrade } from "../engine";
import { identifyAgents } from "../identify";
import { fresh, makeLegacy } from "./setup";

beforeEach(() => fresh());
const T = { he1: "he-beauty", it1: "it-beauty" } as const;

describe.each(["he1", "it1"] as const)("%s", (ws) => {
  it("new set-up: one front desk, the industry receptionist, under customer service", () => {
    installTeam(ws, { skipFrontDesk: true });
    installTemplate(ws, T[ws]);
    const desks = widgetAgents(ws);
    expect(desks.length).toBe(1);
    expect(desks[0].catalog_key).toBe(`industry.${T[ws]}.0`);
    expect(frontDeskOf(ws)!.id).toBe(desks[0].id);
    const cxo = db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = 'cxo'").get(ws) as { id: string };
    expect(db().prepare("SELECT parent_id, department FROM agents WHERE id = ?").get(desks[0].id)).toEqual({ parent_id: cxo.id, department: "service" });
  });

  it("set-up where the template could not be installed: the team's front desk answers", () => {
    installTeam(ws, { skipFrontDesk: true });
    expect(frontDeskOf(ws)).toBeNull();
    addFrontDesk(ws);
    expect(widgetAgents(ws).map((d) => d.catalog_key)).toEqual(["frontdesk"]);
    expect(addFrontDesk(ws)).toBeNull(); // never twice
  });

  it("existing business with two front desks: the dry run says so; the upgrade keeps who answers today and asks a person", () => {
    // The old set-up order: the whole team (with its front desk), then the template (with its receptionist).
    installTeam(ws);
    installTemplate(ws, T[ws]);
    makeLegacy(ws);
    db().prepare("DELETE FROM agent_conflicts").run();
    const desks = widgetAgents(ws);
    expect(desks.length).toBe(2);
    const tokens = desks.map((d) => d.public_token);
    const conv = newId();
    db().prepare("INSERT INTO conversations (id, workspace_id, agent_id, channel, created_at, updated_at) VALUES (?,?,?,'widget',1,1)").run(conv, ws, desks[1].id);
    const today = frontDeskOf(ws)!.id;

    const dry = planUpgrade(ws, { id: "none", targets: {} });
    expect(dry.frontDesk.issue).toBe(true);
    expect(dry.needsHuman).toBe(true);
    expect(dry.frontDesk.agents.map((a) => a.key).sort()).toEqual(["frontdesk", `industry.${T[ws]}.0`].sort());

    applyUpgrade(ws, { id: "none", targets: {} });
    expect(frontDeskOf(ws)!.id).toBe(today); // customers see no change
    expect(widgetAgents(ws).length).toBe(2); // nothing switched off
    for (const t of tokens) expect(getAgentByToken(t)?.widget_enabled).toBe(true); // both public links work
    expect(db().prepare("SELECT count(*) AS n FROM conversations WHERE id = ?").get(conv)).toEqual({ n: 1 });
    expect(db().prepare("SELECT reason FROM agent_conflicts WHERE workspace_id = ? AND field = 'front_desk' AND status = 'open'").get(ws)).toEqual({ reason: "two_front_desks" });

    // The owner decides: the receptionist who knows the trade answers from now on.
    const receptionist = desks.find((d) => d.id !== today)!.id;
    expect(setFrontDesk(ws, receptionist)).toBe(true);
    expect(frontDeskOf(ws)!.id).toBe(receptionist);
    expect(db().prepare("SELECT count(*) AS n FROM agent_conflicts WHERE workspace_id = ? AND field = 'front_desk' AND status = 'open'").get(ws)).toEqual({ n: 0 });
  });

  it("a template added later to a business that already has a front desk: the current one keeps answering, the owner is asked", () => {
    installTeam(ws);
    const before = frontDeskOf(ws)!.id;
    installTemplate(ws, T[ws]);
    expect(frontDeskOf(ws)!.id).toBe(before);
    expect(db().prepare("SELECT reason FROM agent_conflicts WHERE workspace_id = ? AND field = 'front_desk'").get(ws)).toEqual({ reason: "template_receptionist_added" });
  });

  it("a front desk of another business cannot be chosen", () => {
    installTeam("he1");
    installTeam("it1");
    const other = frontDeskOf(ws === "he1" ? "it1" : "he1")!.id;
    expect(setFrontDesk(ws, other)).toBe(false);
  });
});

describe("identical agents in two industry templates", () => {
  it.each([["he1", "he-farmstay", "he-bnb"], ["it1", "it-agriturismo", "it-bnb"]] as const)("%s: an old %s business is matched to its own template, not the twin", (ws, tpl, twin) => {
    installTemplate(ws, tpl);
    makeLegacy(ws);
    const keys = identifyAgents(ws).map((i) => i.key).sort();
    expect(keys).toEqual([`industry.${tpl}.0`, `industry.${tpl}.1`, `industry.${tpl}.2`]);
    expect(keys.some((k) => k?.includes(twin))).toBe(false);
  });
});
