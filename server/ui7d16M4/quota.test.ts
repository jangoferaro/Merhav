/**
 * 7D.16-M4, owner decision (verbatim): "בעל העסק יוכל לראות ניצול מכסות בצורה ברורה."
 * Every monthly allowance the owner can see says, in he and it, what happens when it runs out (taken from the
 * code that enforces it), and the plan's allowances themselves are not changed by this work.
 */
import { describe, expect, it } from "vitest";
import { he } from "../../shared/i18n/he";
import { it as itDict } from "../../shared/i18n/it";
import { PLANS, PRICES } from "../../shared/plans";
import type { MeterKey } from "../modules/meters";

const METERS: Record<MeterKey, true> = { aiReplies: true, teamTasks: true, phoneMinutes: true, callbackMinutes: true, videoMinutes: true, broadcast: true, twin: true, media: true, recordings: true, assistantCalls: true };

describe("7D.16-M4: quota usage the owner understands", () => {
  it("each allowance says what happens at the limit, in Hebrew and in Italian", () => {
    for (const k of Object.keys(METERS)) {
      for (const d of [he, itDict] as Record<string, string>[]) {
        expect(d[`meters.atLimit.${k}`], `meters.atLimit.${k}`).toBeTruthy();
      }
    }
    for (const k of ["agents", "apps", "docs"]) for (const d of [he, itDict] as Record<string, string>[]) expect(d[`plan.atLimit.${k}`], k).toBeTruthy();
  });

  it("plans, prices and allowances are the 7D.15 ones (this work changes none)", () => {
    expect(JSON.stringify({ PLANS, PRICES })).toMatchSnapshot();
  });
});
