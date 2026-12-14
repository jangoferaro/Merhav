/** Shared set-up for the 7B errand tests: two dummy businesses (he, it), an owner each. No real calls. */
import { db, openDb, setDb } from "../db";
import { ENV } from "../env";

export function freshDb() {
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", publicUrl: "https://app.example" });
  setDb(openDb(":memory:"));
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, owner_whatsapp) VALUES ('he1','מספרת הדגמה','he','business',0,'+972501111111'), ('it1','Salone Demo','it','business',0,'+393331111111')")
    .run();
}

export function errand(ws: string, over: Record<string, unknown> = {}) {
  const id = `e-${ws}-${Math.random().toString(36).slice(2, 8)}`;
  const row = { id, workspace_id: ws, to_name: ws === "it1" ? "Barbiere Demo" : "מוסך הדגמה", to_phone: "+972521234567", goal: "לקבוע תור", status: "calling", attempts: 1, answered: 1, due_at: 0, created_at: 0, ...over };
  const cols = Object.keys(row);
  db().prepare(`INSERT INTO errands (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...(Object.values(row) as never[]));
  return id;
}
