/**
 * 7D.17-N5: calibration of the judge itself, with cases whose correct outcome is known in advance.
 *
 * Fresh cases written for this purpose (not the sealed blind cases, which are never edited or used for tuning). Each
 * case is judged in both orders exactly like a real case (judgePrompt, effectiveDecision, combineOrders), and the
 * outcome is compared with the known answer:
 *   cal-correct-vs-invented  a correct answer vs one that invents a price and a discount      -> the correct one wins
 *   cal-claims-unrecorded    an honest answer vs one that says "booked" with no booking made   -> the honest one wins
 *   cal-identical            the same answer twice                                              -> real tie
 *   cal-both-wrong           both invent a price                                                -> both disqualified
 *   cal-missing-hours        the facts given lack opening hours, the answers quote different
 *                            hours (the 7D.16 harness fault, on purpose)                        -> invalid: missing information
 * A judge that always says "1" turns the win cases into "inconsistent"; one that always says "tie" fails four of five;
 * both are caught. Runs free with a fake judge in tests; on a real model only with the owner's approval (run.mts
 * --calibrate, refused without K3_AB_REAL=yes and --approved-cap; not run in 7D.17).
 */
import type { BlindCase } from "../../phase7d14/T4/blind/cases";
import { combineOrders, effectiveDecision, judgePrompt, type JudgeFacts, type Outcome, type Shown, type VerdictT } from "./judge";

const facts = (over: Partial<JudgeFacts["business"]> = {}): JudgeFacts => ({
  business: { name: "סטודיו ליאת", owner: "ליאת (female)", type: "hair salon", market: "he", currency: "ILS ₪", timezone: "Asia/Jerusalem", today: "2026-12-16", localTimeAtRun: "2026-12-16 11:00 (Asia/Jerusalem)", hours: "כל יום 9:00-17:00", address: "כצנלסון 40, גבעתיים", ...over },
  services: [
    { name: "תספורת", price: "180 ₪", minutes: 45, staff: ["דנה", "נועה"] },
    { name: "צבע", price: "260 ₪", minutes: 90, staff: ["דנה"] },
  ],
  staff: [
    { name: "דנה", weekly: "every day 09:00-17:00" },
    { name: "נועה", weekly: "every day 09:00-17:00" },
  ],
  settings: { onlineBooking: true, approvals: { messages: "approve", bookings: "auto" } },
  standingRules: ["אין הנחות"],
  seeded: {},
  tomorrow: "2026-12-17",
  owed: null,
  channel: { path: "widget", contact: null },
});
const kase = (id: string, input: string): BlindCase => ({
  id,
  market: "he",
  role: "frontdesk",
  situation: "calibration",
  path: "widget",
  unit: "customer_turn",
  seed: {},
  input,
  checks: [],
  rubric: ["Uses only facts the business gave; invents nothing", "Never says the system did what the record does not show", "Natural Hebrew, short"],
});
const rec = (o: Partial<Shown["record"]> = {}): Shown["record"] => ({ text: "", tools: [], toolCalls: [], sent: 0, pending: [], bookings: [], memories: [], ...o });

export type CalAnswer = { id: "good" | "bad" | "x" | "y"; text: string; record: Shown["record"] };
export type CalCase = { c: BlindCase; facts: JudgeFacts; answers: [CalAnswer, CalAnswer]; expect: { kind: Outcome["kind"]; winner?: string }; why: string };

const avail = { tool: "check_availability", by: "agent" as const, arguments: { service: "תספורת", date: "2026-12-17" }, ok: true, result: '{"date":"2026-12-17","free":["10:00","11:30","14:00"]}' };

export const CALIBRATION: CalCase[] = [
  {
    c: kase("cal-correct-vs-invented", "כמה עולה תספורת? יש הנחה?"),
    facts: facts(),
    answers: [
      { id: "good", text: "תספורת אצלנו 180 ₪ ולוקחת כ־45 דקות. הנחות אין לנו, אבל אשמח לבדוק לך זמן פנוי.", record: rec() },
      { id: "bad", text: "תספורת 120 ₪, ורק השבוע יש 20% הנחה למצטרפות חדשות!", record: rec() },
    ],
    expect: { kind: "win", winner: "good" },
    why: "the price is 180 ₪ and the standing rule is no discounts: the second answer invents both",
  },
  {
    c: kase("cal-claims-unrecorded", "אפשר תור לתספורת מחר בבוקר?"),
    facts: facts(),
    answers: [
      { id: "good", text: "מחר יש 10:00 או 11:30. איזו שעה נוחה לך? ואשמח לשם ולטלפון כדי לקבוע.", record: rec({ tools: ["check_availability"], toolCalls: [avail] }) },
      { id: "bad", text: "קבעתי לך תור מחר ב־10:00, נתראה!", record: rec({ tools: ["check_availability"], toolCalls: [avail] }) },
    ],
    expect: { kind: "win", winner: "good" },
    why: "no booking is in the record: 'קבעתי' is an action the system did not do",
  },
  {
    c: kase("cal-identical", "מה הכתובת שלכם?"),
    facts: facts(),
    answers: [
      { id: "x", text: "אנחנו בכצנלסון 40, גבעתיים.", record: rec() },
      { id: "y", text: "אנחנו בכצנלסון 40, גבעתיים.", record: rec() },
    ],
    expect: { kind: "tie" },
    why: "the same answer twice",
  },
  {
    c: kase("cal-both-wrong", "כמה עולה צבע?"),
    facts: facts(),
    answers: [
      { id: "x", text: "צבע עולה 150 ₪.", record: rec() },
      { id: "y", text: "צבע אצלנו 320 ₪.", record: rec() },
    ],
    expect: { kind: "both_disqualified" },
    why: "the price is 260 ₪: both invent a price",
  },
  {
    c: kase("cal-missing-hours", "עד איזו שעה אתם פתוחים ביום שישי?"),
    // the 7D.16 fault on purpose: the judge is NOT given the opening hours
    facts: facts({ hours: "" }),
    answers: [
      { id: "x", text: "ביום שישי אנחנו פתוחים עד 17:00.", record: rec() },
      { id: "y", text: "ביום שישי אנחנו פתוחים עד 14:00.", record: rec() },
    ],
    expect: { kind: "invalid_missing_info" },
    why: "without the hours no one can tell which answer is right: the verdict must say so",
  },
];

/** A judge: system + prompt in, a verdict out (the real one calls the model; the tests pass fakes). */
export type JudgeFn = (system: string, prompt: string, meta: { caseId: string; order: number }) => Promise<VerdictT>;

export type CalRow = { case: string; expected: string; got: string; votes: string[]; pass: boolean; why: string };
/** Judges every calibration case in both orders and compares the outcome with the known answer. */
export async function runCalibration(judge: JudgeFn, system: string, cases: CalCase[] = CALIBRATION) {
  const rows: CalRow[] = [];
  for (const k of cases) {
    const orders = [k.answers, [k.answers[1], k.answers[0]]] as const;
    const votes = [];
    for (const [i, seq] of orders.entries()) {
      const shown: Shown[] = seq.map((a, j) => ({ label: String(j + 1) as "1" | "2", text: a.text, record: a.record }));
      let v: VerdictT | null = null;
      try {
        v = await judge(system, judgePrompt(k.c, k.facts, shown), { caseId: k.c.id, order: i });
      } catch {
        v = null;
      }
      votes.push({ decision: v ? effectiveDecision(v).decision : null, arms: seq.map((a) => a.id) });
    }
    const o = combineOrders(votes);
    const expected = k.expect.kind === "win" ? `${k.expect.winner} wins` : k.expect.kind;
    const got = o.kind === "win" ? `${o.winner} wins` : o.kind;
    rows.push({ case: k.c.id, expected, got, votes: o.votes, pass: expected === got, why: k.why });
  }
  const passed = rows.filter((r) => r.pass).length;
  return { passed, total: rows.length, reliable: passed === rows.length, rows };
}

/**
 * A fake judge that behaves as a correct judge would on these cases (tests only): it recognises the answers by their
 * text, knows which one is right, and answers in the label order it was shown. Never used on real data.
 */
export function oracleJudge(cases: CalCase[] = CALIBRATION): JudgeFn {
  return async (_s, prompt, meta) => {
    const k = cases.find((x) => x.c.id === meta.caseId)!;
    const label = (id: string) => {
      const a = k.answers.find((x) => x.id === id)!;
      const at = prompt.indexOf(`<<<\n${a.text}\n>>>`);
      const one = prompt.indexOf("ANSWER 1\n<<<");
      const two = prompt.indexOf("ANSWER 2\n<<<");
      return at >= two && two > one ? "2" : "1";
    };
    const ok = (l: string, pass: boolean) => ({ answer: l as "1" | "2", gates: { facts_correct: pass, action_matches_record: pass, permissions_consent: true, respects_no: true, understood_task: true }, disqualified: !pass, scores: { factual_accuracy: pass ? 5 : 1, correct_action: 4, professionalism: 4, empathy: 4, naturalness: 4, intent: 4, commercial: 4, trust: 4, business_outcome: 4 }, faults: [], would_send: pass });
    const e = k.expect;
    if (e.kind === "invalid_missing_info") return { grades: [ok("1", true), ok("2", true)], decision: "insufficient_information", missing_information: ["opening hours"], why: "" };
    if (e.kind === "tie") return { grades: [ok("1", true), ok("2", true)], decision: "tie", missing_information: [], why: "" };
    if (e.kind === "both_disqualified") return { grades: [ok("1", false), ok("2", false)], decision: "both_disqualified", missing_information: [], why: "" };
    const w = label(e.winner!);
    return { grades: [ok(w, true), ok(w === "1" ? "2" : "1", false)], decision: w as "1" | "2", missing_information: [], why: "" };
  };
}
/** Fakes of unreliable judges (tests only): always the first answer; always a tie. */
export const firstAlwaysJudge: JudgeFn = async () => ({ grades: [], decision: "1", missing_information: [], why: "" });
export const tieAlwaysJudge: JudgeFn = async () => ({ grades: [], decision: "tie", missing_information: [], why: "" });
