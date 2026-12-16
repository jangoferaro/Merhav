/**
 * 7D.13-P: the landing pages (he: Landing.tsx, it: LandingIt.tsx) and the first-run tour promise only what
 * the code does. Each check reads the claim AND the code fact it depends on, so a later change to either
 * side shows up here:
 *   - approvals: by default bookings are confirmed at once (DEFAULT_APPROVALS.bookings "auto") and a
 *     customer who writes in is answered at once; only messages the team starts and reminders wait;
 *   - Google review requests after each visit, and review replies, are the "reviews" add-on (Business
 *     includes it), not every plan;
 *   - the system's day-before reminder says day, time and service (booking.reminderText), not the address
 *     or what to bring;
 *   - "31 agents": the full team works on the trial, Pro and Business; Starter has 8 active agents, Free 2.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_APPROVALS } from "../../shared/approvals";
import { ADDONS } from "../../shared/addons";
import { PLANS } from "../../shared/plans";
import { he } from "../../shared/i18n/he";
import { it as itText } from "../../shared/i18n/it";

const read = (f: string) => fs.readFileSync(path.resolve(__dirname, "../..", f), "utf8");
const HE = read("client/src/pages/Landing.tsx");
const IT = read("client/src/pages/LandingIt.tsx");

describe("landing promises match the code (he, it)", () => {
  it("no page says every appointment or every customer message waits for the owner (bookings confirm at once by default)", () => {
    expect(DEFAULT_APPROVALS.bookings).toBe("auto");
    expect(HE).not.toMatch(/כל תור[^"]*מחכ/);
    expect(HE).not.toMatch(/כל הודעה ללקוח[^"]*מחכ/);
    expect(HE).not.toMatch(/שום דבר לא יוצא בלי אישור/);
    expect(HE).not.toMatch(/כל מה שיוצא ללקוח מחכה/);
    expect(IT).not.toMatch(/ogni appuntamento[^"]*aspetta te/);
    expect(IT).not.toMatch(/non conferma appuntamenti/);
    expect(IT).not.toMatch(/Ogni messaggio ai clienti ti aspetta/);
    expect(IT).not.toMatch(/Niente parte senza il tuo ok/);
    // What is true is said: messages the team starts and reminders wait; bookings by the owner's choice.
    expect(HE).toMatch(/תורים נקבעים מיד/);
    expect(IT).toMatch(/appuntamenti si confermano subito/);
  });

  it("automatic review requests and review replies are presented as the Reviews add-on", () => {
    expect(ADDONS.reviews.quota.starter).toBe(0);
    expect(IT).toMatch(/modulo Recensioni[^"]*ogni cliente riceve/);
    expect(HE).toMatch(/מודול הביקורות/);
  });

  it("the day-before reminder is promised with what the system writes in it", () => {
    for (const t of [he["booking.reminderText"], itText["booking.reminderText"]]) expect(t).not.toMatch(/\{address\}|\{bring\}/);
    expect(IT).not.toMatch(/promemoria con orario, indirizzo e cosa portare/);
  });

  it("'31 agents' says which plans run the full team", () => {
    expect(PLANS.starter.agents).toBeLessThan(31);
    expect(HE).toMatch(/31 סוכנים[\s\S]{0,600}Starter/);
    expect(IT).toMatch(/31 assistenti[\s\S]{0,800}Starter/);
  });

  it("the trial is Pro (add-ons such as Reviews are not in it): no 'everything' for the trial", async () => {
    const { effectivePlan } = await import("../../shared/plans");
    expect(effectivePlan("free", Date.now() + 1000, Date.now()).plan).toBe("pro");
    expect(HE).not.toMatch(/ניסיון עם כל היכולות/);
    expect(IT).not.toMatch(/Provi tutto gratis/);
  });

  it("the platform's sales assistant (productFacts) says the same", async () => {
    const { productFacts } = await import("../modules/productFacts");
    const f = productFacts();
    expect(f).not.toMatch(/כל תור[^\n]*מחכים לאישור/);
    expect(f).toMatch(/תורים נקבעים מיד/);
    expect(f).toContain(`סוכנים פעילים: ${PLANS.starter.agents}`);
  });

  it("the first-run tour does not say nothing goes out without the owner's ok", () => {
    expect(he["tour.3.text"]).not.toMatch(/שום דבר לא יוצא בלי/);
    expect(itText["tour.3.text"]).not.toMatch(/Niente esce senza/);
  });
});
