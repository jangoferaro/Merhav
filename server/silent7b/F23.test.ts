/**
 * F23: the morning brief. When it could not reach the owner (no verified number, WhatsApp down),
 * the activity still said "the morning brief was sent", and the day was closed. Now the activity says
 * it is waiting on the dashboard and was not sent, and the failure is recorded for the owner.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../llm", async (orig) => ({ ...((await orig()) as object), generateStructured: async () => ({ text: "בוקר טוב", lines: [], focus: "" }) }));
vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: async () => false, teamLead: () => null, ownerPhones: () => [] }));

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { sendBrief } = await import("../modules/brief");
const { listActions } = await import("../actionResults");

beforeEach(() => freshDb());

describe("F23 a morning brief that never reached the owner", () => {
  for (const ws of ["he1", "it1"])
    it(`is not logged as sent (${ws})`, async () => {
      await sendBrief(ws);
      const act = db().prepare("SELECT summary FROM activity WHERE workspace_id = ? AND kind = 'brief'").get(ws) as { summary: string };
      expect(act.summary).not.toBe(ws === "he1" ? "נשלח תדריך הבוקר" : "Inviato il punto del mattino");
      expect(listActions(ws).find((r) => r.kind === "brief.send")).toMatchObject({ status: "FAILED", needsHuman: true });
    });
});
