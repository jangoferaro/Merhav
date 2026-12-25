import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db, now } from "./db";
import { correctionOf, corrections, correctionsPrompt, faceless, learnFrom } from "./modules/corrections";

const draft = (ws: string, body: string, to = "+972501234567") =>
  Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, created_at) VALUES (?,?,?,?,?)").run(ws, "whatsapp", to, body, now()).lastInsertRowid);

describe("a correction made once", () => {
  beforeAll(() => {
    for (const id of ["cor-a", "cor-b"]) db().prepare("INSERT OR IGNORE INTO workspaces (id, name, locale, created_at) VALUES (?,?,?,?)").run(id, id, "he", now());
    db().prepare("INSERT OR IGNORE INTO bookings (id, workspace_id, customer_name, phone, service, starts_at, ends_at, status, created_at) VALUES ('cor-1','cor-a','נועם כהן','0501234567','x',1,2,'confirmed',1)").run();
  });
  beforeEach(() => { process.env.LEARN_EDITS = "on"; db().prepare("DELETE FROM corrections").run(); });
  afterEach(() => { delete process.env.LEARN_EDITS; });

  it("keeps how it was said, never figures, links, addresses or names", () => {
    expect(faceless("היי דנה, התור ב-14:30, 250 ₪, 050-123-4567")).toBe("היי [name], התור ב-[#] ₪, [#]");
    expect(faceless("Gentile signora Rossi, scriva a a.b@c.it o https://x.it/1")).toBe("Gentile signora [name], scriva a [mail] o [link]");
    expect(faceless("שלום רב, מה נשמע?")).toBe("שלום רב, מה נשמע?");
    expect(faceless("Buongiorno a tutti")).toBe("Buongiorno a tutti");
  });

  it("a changed price, date or name is no lesson; a changed sentence is", () => {
    expect(correctionOf("היי דנה. המחיר 200 ₪.", "היי רון. המחיר 250 ₪.")).toBeNull();
    expect(correctionOf("אותו דבר.", "אותו דבר.")).toBeNull();
    expect(correctionOf("אנו שמחים לעמוד לרשותך. המחיר 200 ₪.", "המחיר 200 ₪. דברו איתי.")).toEqual({ before: "אנו שמחים לעמוד לרשותך.", after: "דברו איתי." });
  });

  it("goes to whoever writes next, for this business only, without the customer's name", () => {
    const id = draft("cor-a", "אנו מודים לך על פנייתך, נועם. נשמח לעמוד לרשותך.");
    learnFrom("cor-a", id, "אנו מודים לך על פנייתך, נועם. נשמח לעמוד לרשותך.", "תודה שכתבת, נועם. אני פה.", "whatsapp:+972501234567");
    const p = correctionsPrompt("cor-a");
    expect(p).toContain("אני פה.");
    expect(p).not.toContain("נועם");
    expect(correctionsPrompt("cor-b")).toBe("");
  });

  it("off by default: nothing is kept and nothing is said", () => {
    const id = draft("cor-a", "א.");
    learnFrom("cor-a", id, "א.", "ב.");
    delete process.env.LEARN_EDITS;
    expect(correctionsPrompt("cor-a")).toBe("");
    learnFrom("cor-a", draft("cor-a", "ג."), "ג.", "ד.");
    expect(corrections("cor-a")).toHaveLength(1);
  });

  it("the same draft changed twice is one lesson; old ones fade; a forgotten message takes its lesson with it", () => {
    const id = draft("cor-a", "א.");
    learnFrom("cor-a", id, "א.", "ב.");
    learnFrom("cor-a", id, "ב.", "ג.");
    expect(corrections("cor-a")).toEqual([{ before: "ב.", after: "ג." }]);
    expect(corrections("cor-a", now() + 200 * 864e5)).toEqual([]);
    db().prepare("DELETE FROM outbox WHERE id = ?").run(id);
    expect(db().prepare("SELECT count(*) AS n FROM corrections").get()).toEqual({ n: 0 });
  });
});
