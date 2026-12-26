import { db, now, logActivity } from "./db";
import { appendMessages, findOrCreateConversation, getAgent, runAgentTurn } from "./modules/agents";
import { UserError } from "./errors";
import { friendlyError } from "./llm";
import { prepareReminders } from "./modules/booking";
import type { OnBoard } from "./modules/now";
import { workspaceLocale, wsText } from "./locale";

type RoutineRow = { id: string; workspace_id: string; agent_id: string; name: string; prompt: string; every_minutes: number };

/** `on`: the place it already has on the board of what is happening, when someone pressed "run now". They are told when it did not work; the clock's own runs only write it down. */
export async function runRoutine(id: string, on?: OnBoard): Promise<string> {
  const r = db().prepare("SELECT * FROM routines WHERE id = ?").get(id) as RoutineRow | undefined;
  if (!r) throw new Error("routine not found");
  db().prepare("UPDATE routines SET last_run_at = ?, next_run_at = ? WHERE id = ?").run(now(), now() + r.every_minutes * 60e3, id);
  const agent = getAgent(r.workspace_id, r.agent_id);
  if (!agent) return "agent missing";
  // 7D.13-P: a paused agent (over the plan's active agents) runs no routine; the routine stays as it is.
  const { agentActive } = await import("./modules/agentLimit");
  if (!agentActive(r.workspace_id, agent.id)) {
    const msg = wsText(r.workspace_id, "err.agentPaused", { name: agent.name });
    logActivity(r.workspace_id, "routine", wsText(r.workspace_id, "activity.routineFailed", { name: r.name, error: msg }), { routineId: id, paused: true }, agent.id);
    if (on) throw new UserError("err.agentPaused", { name: agent.name }, 409);
    return msg;
  }
  // 7D.14 T3 (ROUTINE_PRECHECK=1 only): nothing at all to work on (checked in code) → no paid run, the reason logged.
  const { routinePrecheckOn, routineSkip } = await import("./modules/economy/routinePrecheck");
  const skip = routinePrecheckOn() ? routineSkip(r.workspace_id, agent.catalog_key ?? "") : null;
  if (skip) {
    const why = wsText(r.workspace_id, `routine.skip.${skip}`);
    logActivity(r.workspace_id, "routine", wsText(r.workspace_id, "activity.routineSkipped", { name: r.name, why }), { routineId: id, skipped: skip }, agent.id);
    return why;
  }
  try {
    const convId = findOrCreateConversation(r.workspace_id, agent.id, "agent", "routine", "", wsText(r.workspace_id, "activity.routineTitle", { name: r.name }));
    // 7D.13 E: the routine's calls are metered under its name as the task type.
    const { withMeter } = await import("./modules/economy/metering");
    const res = await withMeter({ taskType: `routine:${r.name}` }, () => runAgentTurn({ agent, channel: "routine", history: [], userText: r.prompt, board: { title: r.name, conversation: convId, on } }));
    appendMessages(convId, res.appended);
    logActivity(r.workspace_id, "routine", wsText(r.workspace_id, "activity.routineRan", { name: r.name, text: res.text.slice(0, 200) }), { routineId: id, conversationId: convId }, agent.id);
    return res.text;
  } catch (e) {
    const msg = friendlyError(e, workspaceLocale(r.workspace_id));
    logActivity(r.workspace_id, "routine", wsText(r.workspace_id, "activity.routineFailed", { name: r.name, error: msg }), { routineId: id }, agent.id);
    if (on) throw e;
    return msg;
  }
}

let running = false;
const STEP_MS = 4 * 60e3;
const inFlight = new Set<string>();
export function startScheduler() {
  setInterval(async () => {
    if (running) return;
    running = true;
    // Each step on its own: one failing must not stop the others, or crash the process.
    // …and no step may hold the others for more than a few minutes (it keeps going in the background).
    const step = async (name: string, fn: () => Promise<unknown>) => {
      // A step that ran past its time is still going: it isn't started again until it ends.
      if (inFlight.has(name)) return;
      const run = fn().finally(() => inFlight.delete(name));
      inFlight.add(name);
      try {
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([run, new Promise((_, no) => (timer = setTimeout(() => no(new Error("step took too long")), STEP_MS)))]).finally(() => clearTimeout(timer));
      } catch (e) {
        console.error(`scheduler ${name}:`, (e as Error).message);
      }
    };
    try {
      await step("reminders", prepareReminders);
      await step("budget-stale", async () => (await import("./modules/economy/budget")).expireStale());
      await step("backup", async () => (await import("./modules/backup")).dueBackup());
      await step("offers", async () => (await import("./modules/chances")).dueOffers());
      await step("briefs", async () => (await import("./modules/brief")).dueBriefs());
      await step("alerts", async () => (await import("./modules/alerts")).dueAlerts());
      await step("interviews", async () => (await import("./modules/interview")).dueInterviews());
      await step("nudges", async () => (await import("./modules/nudges")).dueNudges());
      await step("trial-sites", async () => (await import("./modules/atelier/team")).dueTrialPages());
      await step("billing", async () => (await import("./modules/cardcom")).dueBilling());
      await step("billing-grow", async () => (await import("./modules/grow")).dueGrow());
      await step("billing-grow-addons", async () => (await import("./modules/grow")).dueGrowAddons());
      await step("billing-paddle", async () => (await import("./modules/paddle")).duePaddle());
      await step("google", async () => (await import("./modules/google")).dueGoogle());
      await step("googleEventsRetry", async () => (await import("./modules/google")).retryGoogleEvents());
      // 7B: handoff notices that reached nobody are tried again (each at most once successfully).
      await step("handoffRetry", async () => (await import("./modules/handoff")).retryHandoffNotices());
      await step("social", async () => (await import("./modules/social")).dueSocial());
      await step("waitlist", async () => (await import("./modules/waitlist")).dueWaitlist());
      await step("recalls", async () => (await import("./modules/recall")).dueRecalls());
      await step("review-requests", async () => (await import("./modules/reviews")).dueReviewRequests());
      await step("site-translations", async () => (await import("./modules/siteLanguages")).dueTranslations());
      await step("lead-callbacks", async () => (await import("./modules/leadCallback")).dueCallbacks());
      await step("errand-line", async () => (await import("./modules/errands")).ensurePlatformLine());
      await step("errands", async () => (await import("./modules/errands")).dueErrands());
      await step("domains", async () => (await import("./modules/domains")).dueDomains());
      await step("entitlements", async () => (await import("./modules/entitlements")).dueEntitlements());
      await step("broadcasts", async () => (await import("./modules/broadcast")).dueBroadcasts());
      await step("twin", async () => (await import("./modules/twin")).dueTwin());
      await step("meter-alerts", async () => (await import("./modules/meters")).dueMeterAlerts());
      await step("review-replies", async () => (await import("./modules/reviews")).dueReviewReplies());
      await step("creative-bench", async () => (await import("./modules/studio/bench")).dueBench());
      // The studio's daily read of creative feeds: in the background, so a slow site never holds the minute.
      await step("studio-radar", async () => {
        if (inFlight.has("studio-radar-run")) return;
        inFlight.add("studio-radar-run");
        void (await import("./modules/studio/radar")).dueRadar().finally(() => inFlight.delete("studio-radar-run"));
      });
      await step("routines", async () => {
        const due = db().prepare("SELECT id FROM (SELECT id, workspace_id, next_run_at, row_number() OVER (PARTITION BY workspace_id ORDER BY next_run_at) AS k FROM routines WHERE enabled = 1 AND next_run_at <= ?) WHERE k = 1 ORDER BY next_run_at LIMIT 5").all(now()) as { id: string }[];
        for (const { id } of due) await runRoutine(id);
      });
    } finally {
      running = false;
    }
  }, 60e3).unref();
}
