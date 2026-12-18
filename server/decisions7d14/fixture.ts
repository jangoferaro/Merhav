/**
 * 7D.14-T6: dummy businesses of every plan type in both markets, for the decision preview. Dummy data only:
 * invented names, example.test addresses, +97250000xxxx / +39333000xxxx numbers. Nothing real.
 *
 * Per market (he = Asia/Jerusalem, it = Europe/Rome):
 *   free-trial   came from the 30-day trial with the full team (31), now on Free (2 active allowed)
 *   free-small   signed up on Free and kept 2 agents
 *   starter      came from the trial with the full team, now on Starter (8)
 *   pro          full team on Pro (40)
 *   business     full team on Business (unlimited); one staff member already has the owner's bookings grant
 *   trial        still on the trial (Pro, 3 days left), no plan bought yet (falls to Free when it ends)
 * Each has 3 customer WhatsApp and 2 customer e-mail conversations in the last 30 days (2 customer messages
 * each, answered by the front desk), two staff members (roles "member" and "admin"), and two of the team's
 * routines switched on by the owner (on agents outside the core).
 */
import { db, now } from "../db";
import { installTeam, ceoOf } from "../modules/team";
import { grantApproval } from "../authority";

const DAY = 864e5;
export const PLAN_CASES = ["free-trial", "free-small", "starter", "pro", "business", "trial"] as const;

export function buildDummyBusinesses(at = now(), locales: readonly ("he" | "it")[] = ["he", "it"]) {
  const d = db();
  const ids: string[] = [];
  let n = 0;
  for (const locale of locales) {
    for (const c of PLAN_CASES) {
      const id = `${locale}-${c}`;
      ids.push(id);
      const plan = c === "free-trial" || c === "free-small" || c === "trial" ? "free" : c;
      const name = locale === "he" ? `עסק הדגמה (${c})` : `Attività demo (${c})`;
      const trialEnds = c === "trial" ? at + 3 * DAY : at - 5 * DAY;
      d.prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES (?,?,?,?,?,1,?)").run(id, name, locale, "free", now() + 30 * DAY, at - 60 * DAY);
      installTeam(id); // installed on the trial (everything in Pro), as every business with a team was
      d.prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ? WHERE id = ?").run(plan, trialEnds, id);
      if (c === "free-small") {
        const ceo = ceoOf(id)!.id;
        const desk = (d.prepare("SELECT id FROM agents WHERE workspace_id = ? AND widget_enabled = 1 ORDER BY created_at LIMIT 1").get(id) as { id: string }).id;
        d.prepare("DELETE FROM agents WHERE workspace_id = ? AND id NOT IN (?, ?)").run(id, ceo, desk);
      }
      // The owner switched on two of the team's routines (they are installed off), on agents outside the core.
      d.prepare("UPDATE routines SET enabled = 1 WHERE id IN (SELECT r.id FROM routines r JOIN agents a ON a.id = r.agent_id WHERE r.workspace_id = ? AND a.widget_enabled = 0 AND a.parent_id IS NOT NULL ORDER BY a.created_at DESC LIMIT 2)").run(id);
      const owner = `${id}-owner`;
      const users: [string, string, string][] = [
        [owner, locale === "he" ? "בעלת העסק" : "Titolare", "owner"],
        [`${id}-m`, locale === "he" ? "דנה (עובדת)" : "Giulia (collaboratrice)", "member"],
        [`${id}-a`, locale === "he" ? "רון (מנהל משמרת)" : "Marco (responsabile)", "admin"],
      ];
      for (const [uid, uname, role] of users) {
        d.prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES (?,?,?,'x',?,1)").run(uid, `${uid}@example.test`, uname, at - 60 * DAY);
        d.prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(id, uid, role);
      }
      if (c === "business") grantApproval(id, `${id}-a`, ["bookings"], owner);
      const desk = (d.prepare("SELECT id FROM agents WHERE workspace_id = ? AND widget_enabled = 1 ORDER BY created_at LIMIT 1").get(id) as { id: string }).id;
      for (const [ch, k] of [["whatsapp", 3], ["email", 2]] as const) {
        for (let i = 0; i < k; i++) {
          n++;
          const ext = ch === "whatsapp" ? `whatsapp:${locale === "he" ? "+97250000" : "+39333000"}${String(n).padStart(4, "0")}` : `cliente${n}@example.test`;
          const cid = `${id}-${ch}-${i}`;
          const t = at - (i + 1) * 2 * DAY;
          d.prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,?,'agent',?,?,?,?,?)").run(cid, id, desk, ch, ext, "demo", t, t);
          for (const role of ["user", "assistant", "user", "assistant"]) d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)").run(cid, role, JSON.stringify("demo"), t);
        }
      }
    }
  }
  return ids;
}
