import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
const { resumeWhatsApp } = await import("./routes/public");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('w','עסק','he',0)").run();
const ins = db().prepare("INSERT INTO wa_answering (id, workspace_id, agent_id, sender, line, params, origin, created_at) VALUES (?,?,?,?,?,?,?,?)");

describe("WhatsApp answers cut off by a restart", () => {
  it("are taken off at start; only recent ones of a real agent are answered again", () => {
    const at = 10_000_000_000;
    ins.run("old", "w", "a1", "whatsapp:+972501", "", "{}", "https://x", at - 20 * 60e3);
    ins.run("gone", "w", "no-such-agent", "whatsapp:+972501", "", "{}", "https://x", at - 60e3);
    expect(resumeWhatsApp(at)).toBe(0);
    expect((db().prepare("SELECT count(*) AS n FROM wa_answering").get() as { n: number }).n).toBe(0);
  });
});
