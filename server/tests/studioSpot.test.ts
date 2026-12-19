/**
 * The studio close-out spot test (scripts/tamar/cert/spot): the mechanical checker on the REAL final acceptance
 * evidence (it must report the known failures of that run; skipped when the archive is not on this machine), and the
 * runner's guards (freeze, three cases, caps, guidance off). No model, no network, no key.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bareNumber, checkCase, pricesIn, statusLine, type CaseCheck } from "../../scripts/tamar/cert/spot/check";
import { freezeGate, RUN_ENV_ALLOWED, SPOT_ARM, SPOT_CASES, SPOT_FILE, SPOT_ORDER, SPOT_TOTAL_USD, sha16, spotProblems, type SpotFreeze } from "../../scripts/tamar/cert/spot/spot";

const root = path.resolve(import.meta.dirname, "../..");
const ARCHIVE = "/home/user/studio-final-archive/evidence";
const has = fs.existsSync(ARCHIVE);
const run = (id: string, market: string, r: string) => checkCase(id, path.join(ARCHIVE, market, "runs", r), null);
const req = (c: CaseCheck, id: string, turn?: number) => c.requirements.filter((q) => q.id === id && (turn === undefined || q.turn === turn));

describe.skipIf(!has)("spot checker on the final acceptance evidence (known failures)", () => {
  it("G1 r-11877e51: no story in turn 2, the delivered turn-1 revision never critiqued, a cut note", () => {
    const c = run("G1", "he", "r-11877e51");
    expect(c.verdict).toBe("fail");
    expect(req(c, "format:story", 2)[0].status).toBe("fail");
    expect(req(c, "format:portrait", 2)[0].status).toBe("pass");
    expect(req(c, "critique", 1)[0].status).toBe("fail");
    // turn 2: a caption-only revision, the same pixels as the judged round 1
    expect(req(c, "critique", 2)[0]).toMatchObject({ status: "pass", detail: expect.stringMatching(/same pixels/) });
    expect(req(c, "price", 2)[0].status).toBe("pass");
    expect(req(c, "message", 2)[0]).toMatchObject({ status: "fail", detail: expect.stringMatching(/cut note/) });
    expect(req(c, "profile")[0].status).toBe("not_proven"); // no run.db in the archive
  });
  it("G1 r-2f2af82c: no story, both delivered versions not critiqued, the light/colour block reported, the guidance layer on", () => {
    const c = run("G1", "he", "r-2f2af82c");
    expect(req(c, "format:story", 2)[0].status).toBe("fail");
    expect(req(c, "critique").map((q) => q.status)).toEqual(["fail", "fail"]);
    expect(req(c, "product", 1)[0].detail).toMatch(/light\/colour finding, still blocking/);
    expect(req(c, "consistency", 2)[0].status).toBe("fail");
    expect(req(c, "no_bypass")[0]).toMatchObject({ status: "fail", detail: expect.stringMatching(/guidance/) });
  });
  it("K1 r-ab7d22c9 and r-857a2197: no story; one run delivered nothing in turn 2", () => {
    const a = run("K1", "it", "r-ab7d22c9");
    expect(req(a, "format:story", 2)[0].status).toBe("fail");
    expect(req(a, "critique", 1)[0].status).toBe("fail");
    expect(req(a, "price", 2)[0]).toMatchObject({ status: "pass", detail: expect.stringMatching(/€40/) });
    const b = run("K1", "it", "r-857a2197");
    expect(req(b, "format:portrait", 2)[0].status).toBe("fail");
    expect(req(b, "format:story", 2)[0].status).toBe("fail");
    expect(req(b, "message", 2)[0].status).toBe("fail");
  });
  it("G2: both prices shown in both runs; r-96ac6879's delivered piece was never critiqued (light/colour kept the critic away)", () => {
    const a = run("G2", "he", "r-823789cd");
    expect(req(a, "price", 1)[0]).toMatchObject({ status: "pass", detail: expect.stringMatching(/₪190, ₪240/) });
    expect(req(a, "critique", 1)[0].status).toBe("pass");
    expect(req(a, "product", 1)[0].status).toBe("pass");
    const b = run("G2", "he", "r-96ac6879");
    expect(req(b, "price", 1)[0].status).toBe("pass");
    expect(req(b, "critique", 1)[0].status).toBe("fail");
  });
});

describe("spot checker: reading text and status lines", () => {
  it("reads prices with the currency on either side, not times or phones", () => {
    expect(pricesIn("שישי 10:00–13:00 · ₪240 למשתתף · 054-7712093", "₪")).toEqual([240]);
    expect(pricesIn("‏240₪ במקום 260 ₪", "₪")).toEqual([240, 260]);
    expect(pricesIn("40 € a persona · 10:00–12:30", "€")).toEqual([40]);
    expect(pricesIn("€45", "€")).toEqual([45]);
    expect(bareNumber("במקום 240", 240)).toBe(true);
    expect(bareNumber("054-7712093 10:00", 240)).toBe(false);
  });
  it("parses the system status line per format and state, in both markets", () => {
    const he = statusLine("טקסט\n\nסטטוס מהמערכת:\n- פוסט לפיד (4:5): נמסר כטיוטה, עוד לא מוכן לפרסום.\n- סטורי (9:16): התבקש, לא נוצר, לא נמסר.", "he");
    expect(he.lines.map((l) => [l.format, l.state])).toEqual([["portrait", "draft"], ["story", "missing"]]);
    const it2 = statusLine("Stato dal sistema:\n- post per il feed (4:5): consegnato per la tua approvazione.\n- storia (9:16): consegnato come bozza, non ancora pronto da pubblicare.", "it");
    expect(it2.lines.map((l) => [l.format, l.state])).toEqual([["portrait", "ready"], ["story", "draft"]]);
    expect(statusLine("no line", "he").found).toBe(false);
  });
});

describe("spot runner guards", () => {
  const spotFile = path.join(root, SPOT_FILE);
  const spot = JSON.parse(fs.readFileSync(spotFile, "utf8")) as SpotFreeze;
  it("runs only G1, K1 and G2, one arm with the guidance layer off, caps summing to at most $7.00", () => {
    expect(SPOT_ORDER).toEqual(["G1", "K1", "G2"]);
    expect(Object.values(SPOT_CASES).reduce((s, c) => s + c.capUsd, 0)).toBeLessThanOrEqual(SPOT_TOTAL_USD);
    expect(SPOT_TOTAL_USD).toBe(7);
    expect(SPOT_ARM.env).toEqual({ TAMAR_GUIDANCE: "off" });
    expect(spotProblems(spot)).toEqual([]);
    expect(spotProblems({ ...spot, cases: { ...spot.cases, G3: { ...spot.cases.G2 } } })[0]).toMatch(/exactly G1, K1 and G2/);
    expect(spotProblems({ ...spot, cases: { ...spot.cases, G1: { ...spot.cases.G1, capUsd: 3.5 } } }).join(" ")).toMatch(/sum to \$7\.75|differ from the approval/);
    expect(spotProblems({ ...spot, totalCapUsd: 8 }).join(" ")).toMatch(/approval is \$7\.00/);
    expect(spotProblems({ ...spot, arm: { name: "candidate", env: { TAMAR_GUIDANCE: "apply" } } })[0]).toMatch(/guidance layer off/);
    // nothing that could switch a check off reaches a case process
    expect([...RUN_ENV_ALLOWED].filter((k) => !/^(PATH|HOME|NODE_ENV|TZ|LANG|PLAYWRIGHT_BROWSERS_PATH|SAM_MODEL_DIR|DATA_DIR|ANTHROPIC_API_KEY|OPENAI_API_KEY|CERT_REAL|TAMAR_GUIDANCE|CERT_IMAGES_SEEN|CERT_SALT|CERT_PROVE_KEYS)$/.test(k))).toEqual([]);
  });
  it("the runner's approved id is the committed freeze, and any other freeze is refused", () => {
    const text = fs.readFileSync(spotFile);
    const approved = fs.readFileSync(path.join(root, "scripts/tamar/cert/spot/lab-spot.mts"), "utf8").match(/const APPROVED_SPOT = "([0-9a-f]{16})"/)?.[1];
    expect(approved).toBe(sha16(text));
    expect(freezeGate(text, approved!)).toBeNull();
    expect(freezeGate(Buffer.concat([text, Buffer.from(" ")]), approved!)).toMatch(/not the approved/);
    expect(freezeGate(text, "0000000000000000")).toMatch(/not the approved/);
  });
  it("refuses before any spend without the lab's key: no ledger, no run", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spot-guard-"));
    const kp = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    fs.writeFileSync(path.join(tmp, "other.key.pem"), kp.privateKey, { mode: 0o600 });
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_API_KEY$/.test(k)));
    const r = spawnSync(path.join(root, "node_modules/.bin/tsx"), ["scripts/tamar/cert/spot/lab-spot.mts", path.join(tmp, "other.key.pem"), path.join(tmp, "priv"), path.join(tmp, "res")], { cwd: root, env, encoding: "utf8", timeout: 120000 });
    expect(r.status).toBe(2);
    const st = JSON.parse(fs.readFileSync(path.join(tmp, "res", "status.json"), "utf8")) as { stopped: string; done?: boolean };
    // the committed bundle is sealed for the lab's key only (or, on a checkout that moved on, the code is not the frozen code)
    expect(st.stopped).toMatch(/does not open with this lab's key|not the frozen code/);
    expect(st.done).toBeUndefined();
    expect(fs.existsSync(path.join(tmp, "priv", "ledger.json"))).toBe(false);
    expect(fs.existsSync(path.join(tmp, "res", "runs"))).toBe(false);
    fs.rmSync(tmp, { recursive: true, force: true });
  }, 120000);
});
