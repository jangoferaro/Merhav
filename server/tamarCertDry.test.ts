/**
 * Tamar certification (T4), dry: the whole blind-comparison pipeline at $0 — scripted model, fake picture service,
 * no key, no network. It proves WIRING only (two isolated arms per case, the switch reaching each process, opaque run
 * ids, a sealed key, the blind phone page, the lock, the reveal). It says nothing about Tamar's quality and never
 * makes her "ready".
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { lockCode, openBox, sealBox, sha256, type Manifest } from "../scripts/tamar/cert/lib";
import { SHA256_JS } from "../scripts/tamar/cert/pageSha256";

// jsdom is a dev dependency without bundled types: loaded untyped, with the one constructor used here typed.
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string, o: { runScripts: string; url: string }) => { window: Window & typeof globalThis } };
const root = path.resolve(import.meta.dirname, "..");
const cert = path.join(root, "scripts/tamar/cert");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tamar-cert-"));
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
fs.writeFileSync(path.join(tmp, "pub.pem"), publicKey);
fs.writeFileSync(path.join(tmp, "priv.pem"), privateKey);
const tsx = (args: string[], env: Record<string, string | undefined> = {}) => {
  const e = { ...process.env, ...env } as NodeJS.ProcessEnv;
  for (const k of ["CERT_REAL", "CERT_TOTAL_CAP_USD", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) if (!(k in env)) delete e[k];
  return spawnSync("npx", ["tsx", ...args], { cwd: root, env: e, encoding: "utf8", timeout: 600_000 });
};

describe("sealed certification set", () => {
  it("boxes use the lab format and open only with the private key", () => {
    const box = sealBox(Buffer.from("שלום"), publicKey);
    expect(openBox(box, privateKey).toString()).toBe("שלום");
    const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    expect(() => openBox(box, other.privateKey)).toThrow();
  });

  it("the repository keeps only ids, slots and hashes in clear, and every box is intact", () => {
    const dir = path.join(cert, "sealed");
    const m = JSON.parse(fs.readFileSync(path.join(dir, "MANIFEST.json"), "utf8")) as Manifest;
    expect(fs.readdirSync(dir).sort()).toEqual(["MANIFEST.json", ...m.cases.map((c) => c.box), ...m.annex.map((a) => a.box)].sort());
    for (const c of [...m.cases, ...m.annex]) expect(sha256(fs.readFileSync(path.join(dir, c.box)))).toBe(c.boxSha256);
    expect(m.pubSha256).toBe(sha256(fs.readFileSync(path.join(root, "scripts/studio-lab/phase7d3/seal.pub.pem"), "utf8")));
    // Acceptance.md "מבחן חדש", once PER MARKET (the owner's architecture note: a separate test for Israel and Italy):
    // three new static briefs (items 1-3), a follow-up (4), five failure states (5), a reserve; no shared case ids.
    expect(new Set(m.cases.map((c) => c.id)).size).toBe(m.cases.length);
    for (const market of ["he", "it"] as const) {
      const mine = m.cases.filter((c) => c.market === market);
      const briefs = mine.filter((c) => c.kind === "brief" || c.kind === "followup");
      expect(new Set(briefs.map((c) => c.acceptance))).toEqual(new Set([1, 2, 3]));
      expect(mine.filter((c) => c.kind === "followup")).toHaveLength(1);
      expect(mine.filter((c) => c.kind === "failure")).toHaveLength(5);
      expect(mine.filter((c) => c.kind === "reserve")).toHaveLength(1);
    }
    expect(m.annex).toHaveLength(2);
    // nothing readable inside a box
    for (const c of m.cases) expect(fs.readFileSync(path.join(dir, c.box)).includes(Buffer.from("business"))).toBe(false);
  });

  it("the page's own SHA-256 matches node's (the lock code is checked by the reveal)", () => {
    const ctx = vm.createContext({ unescape, encodeURIComponent });
    vm.runInContext(SHA256_JS, ctx);
    for (const s of ["", "abc", "א".repeat(200), JSON.stringify({ "p01.pref": "א", x: "שלום עולם" })]) expect(vm.runInContext(`sha256hex(${JSON.stringify(s)})`, ctx)).toBe(sha256(s));
  });
});

describe("real runs refuse without the owner's approval", () => {
  it("run-cert and run-one stop before any call", () => {
    const a = tsx([path.join(cert, "run-cert.mts"), path.join(cert, "fixtures/dry"), path.join(tmp, "real")]);
    expect(a.status).toBe(2);
    expect(a.stderr).toMatch(/CERT_REAL=yes/);
    const b = tsx([path.join(cert, "run-cert.mts"), path.join(cert, "fixtures/dry"), path.join(tmp, "real2")], { CERT_REAL: "yes", CERT_TOTAL_CAP_USD: "1" });
    expect(b.status).toBe(2);
    expect(b.stderr).toMatch(/below the sum of the per-arm caps/);
    const c = tsx([path.join(cert, "run-one.mts"), path.join(cert, "fixtures/dry/D1"), path.join(tmp, "one-real")]);
    expect(c.status).toBe(2);
    expect(fs.readFileSync(path.join(tmp, "one-real/REFUSED.json"), "utf8")).toMatch(/CERT_REAL=yes/);
  });
});

describe("optional: both arms get the same concept proposals", () => {
  it("the first arm records the concept team's answer, the second is served it without a call", () => {
    const out = path.join(tmp, "shared");
    const r = tsx([path.join(cert, "run-cert.mts"), path.join(cert, "fixtures/dry"), out, "--dry", "--only=D1", "--shared-concepts", `--seal-pub=${path.join(tmp, "pub.pem")}`]);
    expect(r.status, r.stderr.slice(-800)).toBe(0);
    const modes = fs.readdirSync(path.join(out, "runs")).map((id) => JSON.parse(fs.readFileSync(path.join(out, "runs", id, "result.json"), "utf8")).concepts);
    expect(modes.sort()).toEqual(["recorded", "replayed"]);
    expect(fs.existsSync(path.join(out, "concepts", "D1.json"))).toBe(true);
  });
});

describe("dry end to end: two arms, blind page, lock, reveal ($0)", () => {
  const out = path.join(tmp, "cmp");
  it("runs every case on both arms in isolation and seals the key", () => {
    const r = tsx([path.join(cert, "run-cert.mts"), path.join(cert, "fixtures/dry"), out, "--dry", `--seal-pub=${path.join(tmp, "pub.pem")}`]);
    expect(r.status, r.stderr.slice(-800)).toBe(0);
    const run = JSON.parse(fs.readFileSync(path.join(out, "run.json"), "utf8"));
    expect(run.runs).toHaveLength(10);
    expect(run.runs.every((x: { ok: boolean }) => x.ok)).toBe(true);
    expect(run.spentUsd).toBe(0);
    const pairs = JSON.parse(fs.readFileSync(path.join(out, "pairs.json"), "utf8")) as { case: string; turn: number; labels: Record<string, string> }[];
    expect(pairs.filter((p) => p.case === "D2").map((p) => p.turn).sort()).toEqual([1, 2]);
    // each run its own database and conversation; nothing in the open files names an arm
    const ids = fs.readdirSync(path.join(out, "runs"));
    expect(ids).toHaveLength(10);
    for (const id of ids) expect(fs.existsSync(path.join(out, "runs", id, "run.db"))).toBe(true);
    for (const f of ["run.json", "pairs.json", ...ids.map((i) => `runs/${i}/result.json`)]) expect(fs.readFileSync(path.join(out, f), "utf8")).not.toMatch(/baseline|candidate/);
    const key = JSON.parse(openBox(fs.readFileSync(path.join(out, "key.box")), privateKey).toString());
    expect(Object.values(key.key).sort()).toEqual([...Array(5).fill("baseline"), ...Array(5).fill("candidate")]);
    // the switch reached each process: its proof matches its arm's expected proof (and the two arms differ)
    expect(key.expectedProof.baseline).not.toBe(key.expectedProof.candidate);
    for (const id of ids) expect(JSON.parse(fs.readFileSync(path.join(out, "runs", id, "result.json"), "utf8")).envProof).toBe(key.expectedProof[key.key[id]]);
  });

  it("the blind page shows no arm, cost, time or run id; a locked sheet reveals, a changed one is refused", async () => {
    const p = tsx([path.join(cert, "page.mts"), out, path.join(cert, "fixtures/dry")]);
    expect(p.status, p.stderr.slice(-800)).toBe(0);
    const html = fs.readFileSync(path.join(out, "blind.html"), "utf8");
    for (const id of fs.readdirSync(path.join(out, "runs"))) expect(html).not.toContain(id);
    expect(html).toContain("הדמיה בלבד");
    // an Italian business: its own words left to right in Italian; the reviewer's form stays Hebrew
    expect(html).toMatch(/<blockquote lang="it" dir="ltr">Prova di cablaggio/);
    expect(html).toMatch(/<blockquote lang="he" dir="rtl">בדיקת חיווט/);
    // the owner's flow in a browser: answer, open stage 2, choose, lock, copy the sheet
    const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://local.test/" });
    const d = dom.window.document;
    const ta = d.querySelector("textarea[data-k]") as HTMLTextAreaElement;
    ta.value = "רואים מה מוצע";
    ta.dispatchEvent(new dom.window.Event("input"));
    const art = d.querySelector("article")!;
    (art.querySelector("button.done1") as HTMLButtonElement).click();
    expect(ta.readOnly).toBe(true); // blind answers cannot be changed after the facts are seen
    const pick = art.querySelector("input[type=radio][value='ב']") as HTMLInputElement;
    pick.checked = true;
    pick.dispatchEvent(new dom.window.Event("change"));
    dom.window.confirm = () => true;
    (d.getElementById("lock") as HTMLButtonElement).click();
    const sheet = JSON.parse((d.getElementById("sheet") as HTMLTextAreaElement).value);
    expect(sheet.lock).toBe(lockCode(sheet.seal, sheet.judgements));
    fs.writeFileSync(path.join(tmp, "sheet.json"), JSON.stringify(sheet));
    const ok = tsx([path.join(cert, "reveal.mts"), out, path.join(tmp, "sheet.json"), `--priv=${path.join(tmp, "priv.pem")}`]);
    expect(ok.status, ok.stderr.slice(-800)).toBe(0);
    const rev = JSON.parse(fs.readFileSync(path.join(out, "REVEAL.json"), "utf8"));
    expect(rev.dry).toBe(true);
    expect(rev.preferred.baseline + rev.preferred.candidate).toBe(1);
    expect(rev.readiness).toMatch(/owner decides/);
    fs.writeFileSync(path.join(tmp, "bad.json"), JSON.stringify({ ...sheet, judgements: { ...sheet.judgements, [`${art.id}.pref`]: "א" } }));
    const bad = tsx([path.join(cert, "reveal.mts"), out, path.join(tmp, "bad.json"), `--priv=${path.join(tmp, "priv.pem")}`]);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toMatch(/lock code does not match/);
  });
});
