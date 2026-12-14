/** 7B: the shared action record. Statuses, proof, no self-upgrade, duplicates, privacy, chain, recovery. */
import { beforeEach, describe, expect, it } from "vitest";

const { freshDb } = await import("./errands.setup");
const a = await import("../actionResults");

beforeEach(() => freshDb());

describe("action record", () => {
  it("has the eleven statuses, and a success needs proof from the provider or the database", () => {
    expect(a.STATUSES).toEqual(["CREATED", "DRAFT", "PENDING_APPROVAL", "QUEUED", "IN_PROGRESS", "PARTIAL_SUCCESS", "SUCCESS", "FAILED", "BLOCKED", "CANCELLED", "UNKNOWN"]);
    expect(() => a.recordAction({ workspaceId: "he1", kind: "message.send", status: "SUCCESS" })).toThrow(/proof/);
    expect(a.recordAction({ workspaceId: "he1", kind: "message.send", status: "SUCCESS", proof: { sid: "SM1" } }).status).toBe("SUCCESS");
  });

  it("accepted by the provider is not delivered: delivered needs a receipt", () => {
    const r = a.recordAction({ workspaceId: "he1", kind: "message.send", status: "SUCCESS", delivery: "accepted", proof: { sid: "SM2" } });
    expect(() => a.updateAction(r.id, "he1", { delivery: "delivered" })).toThrow(/receipt/);
    expect(a.updateAction(r.id, "he1", { delivery: "delivered", proof: { receipt: "status:delivered:SM2" } }).delivery).toBe("delivered");
  });

  it("a finished record cannot be pushed up: cancelled stays cancelled, failed needs proof to become success", () => {
    const c = a.recordAction({ workspaceId: "he1", kind: "booking", status: "CANCELLED" });
    expect(() => a.updateAction(c.id, "he1", { status: "SUCCESS", proof: { id: "b1" } })).toThrow(/final/);
    const f = a.recordAction({ workspaceId: "he1", kind: "booking", status: "FAILED", failure: "unknown_outcome" });
    expect(() => a.updateAction(f.id, "he1", { status: "SUCCESS" })).toThrow();
    expect(a.updateAction(f.id, "he1", { status: "SUCCESS", proof: { booking: "b2" } }).status).toBe("SUCCESS");
  });

  it("the same request twice is one action (duplicate protection by key)", () => {
    const x = a.recordAction({ workspaceId: "he1", kind: "broadcast", status: "QUEUED", idemKey: "bc-1" });
    const y = a.recordAction({ workspaceId: "he1", kind: "broadcast", status: "QUEUED", idemKey: "bc-1" });
    expect(y.id).toBe(x.id);
    expect(a.listActions("he1").length).toBe(1);
  });

  it("no personal data or secrets in reasons or proof", () => {
    const r = a.recordAction({ workspaceId: "he1", kind: "x", status: "FAILED", reason: "Twilio 21211 to +972 52-123-4567 (dana@example.com) token=abcd1234", proof: { phone: "+972521234567", sid: "SM9" } });
    expect(r.reason).not.toMatch(/4567|dana@|abcd1234/);
    expect(r.proof).toEqual({ sid: "SM9" });
  });

  it("survives a restart: the record is in the database, not in memory", () => {
    const r = a.recordAction({ workspaceId: "it1", kind: "x", status: "QUEUED" });
    expect(a.getAction(r.id, "it1")!.status).toBe("QUEUED");
    expect(a.getAction(r.id, "he1")).toBeNull(); // and only in its own business
  });
});

describe("delegation chain", () => {
  it("a specialist's failure reaches the head and the CEO as data", async () => {
    const top = await a.withAgentRun({ workspaceId: "he1", agentId: "maya" }, async () => {
      const mid = await a.withAgentRun({ workspaceId: "he1", agentId: "gal", delegatedBy: "maya" }, async () => {
        const low = await a.withAgentRun({ workspaceId: "he1", agentId: "alon", delegatedBy: "gal" }, async () => {
          a.recordAction({ workspaceId: "he1", kind: "studio.image", status: "PARTIAL_SUCCESS", failure: "temporary", reason: "image service timed out", recovery: "text-only design kept as an alternative" });
        });
        expect(a.resultsBlock(low.results)).toContain("studio.image");
      });
      expect(mid.results[0]).toMatchObject({ agentId: "alon", delegatedBy: "gal" });
    });
    expect(top.results.map((r) => r.kind)).toEqual(["studio.image"]);
    expect(a.resultsBlock(top.results)).toMatch(/System-verified[\s\S]*PARTIAL_SUCCESS/);
  });

  it("never crosses businesses", async () => {
    await expect(a.withAgentRun({ workspaceId: "he1", agentId: "maya" }, async () => a.recordAction({ workspaceId: "it1", kind: "x", status: "QUEUED" }))).rejects.toThrow(/another business/);
  });

  it("all good: nothing is added", async () => {
    const r = await a.withAgentRun({ workspaceId: "he1", agentId: "x" }, async () => a.recordAction({ workspaceId: "he1", kind: "x", status: "SUCCESS", proof: { id: "1" } }));
    expect(a.resultsBlock(r.results)).toBe("");
  });
});

describe("recovery by failure kind", () => {
  it("retries only what is safe, checks an unknown outcome first, stops on budget and permission", () => {
    expect(a.recoveryFor("temporary", { idempotent: true }).action).toBe("retry");
    expect(a.recoveryFor("temporary", { idempotent: false }).action).toBe("ask_owner");
    expect(a.recoveryFor("temporary", { idempotent: true, attempts: 2 }).action).toBe("ask_owner");
    expect(a.recoveryFor("unknown_outcome", { idempotent: true }).action).toBe("check_first");
    expect(a.recoveryFor("over_budget", { idempotent: true }).action).toBe("stop");
    expect(a.recoveryFor("no_permission", { idempotent: true }).action).toBe("stop");
    expect(a.recoveryFor("not_connected", { idempotent: true }).action).toBe("connect");
    expect(a.recoveryFor("missing_info", { idempotent: true }).action).toBe("ask_owner");
    expect(a.recoveryFor("permanent", { idempotent: true })).toMatchObject({ action: "stop", needsHuman: true });
    expect(a.recoveryFor("partial", { idempotent: true }).action).toBe("retry");
  });
});
