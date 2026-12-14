/**
 * F22: connect_domain. With no Railway token (or with every domain place taken, or the attach refused)
 * the domain can never go live by itself, yet the agent was told "send the owner the message to forward
 * ... we watch and tell them when it is live": the owner did DNS work for nothing. Now the result says
 * plainly that our side is not ready, no message is handed over, and it is recorded for the team.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const d = await import("../modules/domains");
const { listActions } = await import("../actionResults");

d.setDomainLookups({ ns: async () => ["ns1.livedns.co.il"], site: async () => false, redirects: async () => false });
afterAll(() => d.setDomainLookups(null));

beforeEach(() => {
  freshDb();
  db().prepare("UPDATE workspaces SET plan = 'pro'").run();
  d.setRailwayFetch(null); // no Railway token here: the domain cannot be attached automatically
});

const connect = async (ws: string, domain: string) =>
  JSON.parse(await (d.domainTools(ws).find((t) => t.name === "connect_domain")! as unknown as { run: (a: object) => Promise<string> }).run({ domain })) as { next: string; message_to_forward?: string; status: string };

describe("F22 a domain our side cannot attach", () => {
  it("does not send the owner to do DNS work for nothing (he)", async () => {
    const r = await connect("he1", "studio-gal.co.il");
    expect(r.next).not.toMatch(/We watch and tell them when it is live/);
    expect(r.next).toMatch(/not ready/i);
    expect(r.message_to_forward).toBeUndefined();
    expect(listActions("he1").find((x) => x.kind === "domain.connect")).toMatchObject({ status: "BLOCKED", needsHuman: true });
  });
  it("the same in Italy (it)", async () => {
    const r = await connect("it1", "pizzeria-demo.it");
    expect(r.message_to_forward).toBeUndefined();
  });
});
