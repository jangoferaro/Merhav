/**
 * Tamar / Giada certification, dry: the whole blind-comparison pipeline at $0 — scripted model, fake picture service,
 * no key, no network — for BOTH markets, each its own comparison (T4, brought to the owner's decisions 2 by T8).
 * It proves WIRING and the page's ORDER only: two isolated arms per case (TAMAR_GUIDANCE=off vs apply, the
 * readability gate in both), the switch reaching each process as the product reads it, opaque run ids, a sealed key,
 * outputs first, then the eight-dimension form, facts only after the pair's blind lock, the reveal after the final
 * lock, and leak checks that block arm names, money, time, scores, the critic, the gate and file names.
 * It says nothing about the designers' quality and never makes either "ready".
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";

import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { listCases, lockCode, openBox, sealBox, sha256, type Manifest } from "../scripts/tamar/cert/lib";
import { SHA256_JS } from "../scripts/tamar/cert/pageSha256";
import { armProblems, gateEnv, serverReads, type ArmsFile } from "../scripts/tamar/cert/switches";
import { exifCamera, photoProblems, planProblems, screenProblems, type Plan } from "../scripts/tamar/cert/guards";
import { blindPage, contentLeaks, DIMENSIONS, pageLeaks, structureLeaks } from "../scripts/tamar/cert/blind";

// jsdom is a dev dependency without bundled types: loaded untyped, with the one constructor used here typed.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string, o: { runScripts: string; url: string }) => { window: Window & typeof globalThis } };
const root = path.resolve(import.meta.dirname, "..");
const cert = path.join(root, "scripts/tamar/cert");
const fixtures = path.join(cert, "fixtures/dry");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tamar-cert-"));
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
fs.writeFileSync(path.join(tmp, "pub.pem"), publicKey);
fs.writeFileSync(path.join(tmp, "priv.pem"), privateKey);
const tsx = (args: string[], env: Record<string, string | undefined> = {}) => {
  const e = { ...process.env, ...env } as NodeJS.ProcessEnv;
  for (const k of ["CERT_REAL", "CERT_TOTAL_CAP_USD", "CERT_LEDGER", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "TAMAR_GUIDANCE", "TAMAR_POSTFIX_LOOK"]) if (!(k in env)) delete e[k];
  return spawnSync("npx", ["tsx", ...args], { cwd: root, env: e, encoding: "utf8", timeout: 600_000 });
};
const arms = JSON.parse(fs.readFileSync(path.join(cert, "arms.json"), "utf8")) as ArmsFile;
const writeArms = (name: string, a: ArmsFile) => {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, JSON.stringify(a));
  return f;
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
    for (const c of m.cases) expect(fs.readFileSync(path.join(dir, c.box)).includes(Buffer.from("business"))).toBe(false);
    // T8: no plaintext of a sealed case is a file in the repository (hash-only check, nothing is opened)
    const plain = new Set(m.cases.flatMap((c) => Object.values(c.files)));
    const tracked = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).stdout.split("\n").filter((f) => /(case|business)\.json$|(brief|followup)\.txt$/.test(f));
    for (const f of tracked) expect(plain.has(sha256(fs.readFileSync(path.join(root, f))))).toBe(false);
  });

  it("the plan only names sealed cases of its own market, and every option's cap is the sum of its per-arm caps", () => {
    const plan = JSON.parse(fs.readFileSync(path.join(cert, "plan.json"), "utf8")) as Plan;
    const m = JSON.parse(fs.readFileSync(path.join(cert, "sealed/MANIFEST.json"), "utf8")) as Manifest;
    for (const [market, p] of Object.entries(plan.markets)) {
      for (const [name, o] of Object.entries(p.options)) {
        for (const id of o.cases) expect(m.cases.find((c) => c.id === id)?.market, `${market}/${name}/${id}`).toBe(market);
        expect(arms.comparisons[o.comparison]).toBeTruthy();
        expect(o.capUsd).toBeLessThanOrEqual(p.ceilingUsd[o.comparison]);
      }
      expect(p.ceilingUsd.main).toBeCloseTo(p.options.recommended.capUsd + p.options.reserve.capUsd, 6);
    }
  });

  it("the page's own SHA-256 matches node's (the lock code is checked by the reveal)", () => {
    const ctx = vm.createContext({ unescape, encodeURIComponent });
    vm.runInContext(SHA256_JS, ctx);
    for (const s of ["", "abc", "א".repeat(200), JSON.stringify({ "p01.pref": "א", x: "שלום עולם" })]) expect(vm.runInContext(`sha256hex(${JSON.stringify(s)})`, ctx)).toBe(sha256(s));
  });
});

describe("the arms: the real switch, as the product reads it; the readability gate in both", () => {
  it("main is TAMAR_GUIDANCE off vs apply, read by a non-test file under server/", async () => {
    expect(arms.comparisons.main).toEqual(["baseline", "candidate"]);
    expect(arms.configs.baseline.env).toEqual({ TAMAR_GUIDANCE: "off" });
    expect(arms.configs.candidate.env).toEqual({ TAMAR_GUIDANCE: "apply" });
    expect(serverReads(root, "TAMAR_GUIDANCE")).toContain("server/profession/design/mode.ts");
    const c = await armProblems(root, arms, "main");
    expect(c.problems).toEqual([]);
    expect(c.modes).toEqual({ baseline: "off", candidate: "apply" });
  });

  it("refuses a switch nobody reads, a value the product reads as off, an arm that touches the gate, and the post-fix look until T6 reads it", async () => {
    const bogus = await armProblems(root, { ...arms, configs: { ...arms.configs, candidate: { env: { TAMAR_NOT_A_SWITCH: "1" } } } }, "main");
    expect(bogus.problems.join(" ")).toMatch(/TAMAR_NOT_A_SWITCH is not read/);
    const on = await armProblems(root, { ...arms, configs: { ...arms.configs, candidate: { env: { TAMAR_GUIDANCE: "on" } } } }, "main");
    expect(on.problems.join(" ")).toMatch(/TAMAR_GUIDANCE=on is "off" for the product/);
    expect(gateEnv(root)).toContain("CHROMIUM_PATH");
    const gate = await armProblems(root, { ...arms, configs: { ...arms.configs, candidate: { env: { TAMAR_GUIDANCE: "apply", CHROMIUM_PATH: "/x" } } } }, "main");
    expect(gate.problems.join(" ")).toMatch(/readability gate reads/);
    const pf = await armProblems(root, arms, "postfix");
    if (serverReads(root, "TAMAR_POSTFIX_LOOK").length) expect(pf.problems).toEqual([]);
    else expect(pf.problems.join(" ")).toMatch(/TAMAR_POSTFIX_LOOK is not read/);
    // and the orchestrator itself refuses, dry too, before any run
    const r = tsx([path.join(cert, "run-cert.mts"), fixtures, path.join(tmp, "bogus"), "--dry", "--market=he", `--arms=${writeArms("bogus.json", { ...arms, configs: { ...arms.configs, candidate: { env: { TAMAR_GUIDANCE: "on" } } } })}`]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/is "off" for the product/);
    expect(fs.readdirSync(path.join(tmp, "bogus", "runs"))).toEqual([]);
  });

  it("never pools two markets in one comparison", () => {
    const r = tsx([path.join(cert, "run-cert.mts"), fixtures, path.join(tmp, "mixed"), "--dry", "--market=he", "--only=D1,DI"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/another market/);
    const n = tsx([path.join(cert, "run-cert.mts"), fixtures, path.join(tmp, "nomarket"), "--dry"]);
    expect(n.stderr).toMatch(/--market=he or --market=it/);
  });
});

describe("real runs: the hard caps, the plan, the ledger, the photos", () => {
  const plan = JSON.parse(fs.readFileSync(path.join(cert, "plan.json"), "utf8")) as Plan;
  it("the plan's hard cap, the per-arm sum and the market ceiling across invocations", () => {
    const base = { market: "he", option: "recommended", comparison: "main", caseIds: ["C1", "C2", "C3", "F1", "F3", "F5"], approvedUsd: 12.9, neededUsd: 12.9, ledger: [] };
    expect(planProblems(plan, base)).toEqual([]);
    expect(planProblems(plan, { ...base, approvedUsd: 13 }).join(" ")).toMatch(/above the plan's hard cap/);
    expect(planProblems(plan, { ...base, approvedUsd: 10 }).join(" ")).toMatch(/below the sum of the per-arm caps/);
    expect(planProblems(plan, { ...base, caseIds: ["C1", "I1"] }).join(" ")).toMatch(/outside the option/);
    expect(planProblems(plan, { ...base, comparison: "postfix" }).join(" ")).toMatch(/is for the comparison "main"/);
    const used = [{ at: "", market: "he", comparison: "main", option: "recommended", reservedUsd: 12.9, spentUsd: 7.1, commit: "", out: "" }];
    expect(planProblems(plan, { ...base, option: "reserve", caseIds: ["C2"], approvedUsd: 3, neededUsd: 3, ledger: used })).toEqual([]);
    // a crashed invocation (spend unknown) counts its whole reservation
    expect(planProblems(plan, { ...base, option: "reserve", caseIds: ["C2"], approvedUsd: 3, neededUsd: 3, ledger: [{ ...used[0], spentUsd: null }, { ...used[0], option: "reserve", reservedUsd: 3, spentUsd: 0.5 }] }).join(" ")).toMatch(/ceiling/);
    // the other market's spend does not count against this one
    expect(planProblems(plan, { ...base, ledger: [{ ...used[0], market: "it", spentUsd: 15.9 }] })).toEqual([]);
  });

  it("run-cert and run-one refuse before any call", () => {
    const a = tsx([path.join(cert, "run-cert.mts"), fixtures, path.join(tmp, "real"), "--market=he"]);
    expect(a.status).toBe(2);
    expect(a.stderr).toMatch(/CERT_REAL=yes/);
    const b = tsx([path.join(cert, "run-cert.mts"), fixtures, path.join(tmp, "real2"), "--market=he"], { CERT_REAL: "yes", CERT_TOTAL_CAP_USD: "1", CERT_LEDGER: path.join(tmp, "ledger.json") });
    expect(b.stderr).toMatch(/--plan=/);
    const fixturePlan = path.join(tmp, "plan.json");
    fs.writeFileSync(fixturePlan, JSON.stringify({ markets: { he: { options: { x: { comparison: "main", cases: ["D1", "D2", "D3", "DF"], capUsd: 20 } }, ceilingUsd: { main: 20 } } } }));
    const c = tsx([path.join(cert, "run-cert.mts"), fixtures, path.join(tmp, "real3"), "--market=he", "--plan=x", `--plan-file=${fixturePlan}`], { CERT_REAL: "yes", CERT_TOTAL_CAP_USD: "1", CERT_LEDGER: path.join(tmp, "ledger.json") });
    expect(c.status).toBe(2);
    expect(c.stderr).toMatch(/below the sum of the per-arm caps/);
    expect(fs.existsSync(path.join(tmp, "ledger.json"))).toBe(false); // refused before reserving anything
    const d = tsx([path.join(cert, "run-one.mts"), path.join(fixtures, "D1"), path.join(tmp, "one-real")]);
    expect(d.status).toBe(2);
    expect(fs.readFileSync(path.join(tmp, "one-real/REFUSED.json"), "utf8")).toMatch(/CERT_REAL=yes/);
  });

  it("the owner's photo must be the phone's own file: camera metadata, no AI marker, not reused", async () => {
    const dir = path.join(tmp, "photos");
    const caseDir = (id: string) => {
      const d = path.join(dir, id);
      fs.mkdirSync(d, { recursive: true });
      for (const f of ["case.json", "business.json", "brief.txt"]) fs.copyFileSync(path.join(fixtures, "D1", f), path.join(d, f));
      fs.writeFileSync(path.join(d, "case.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(fixtures, "D1/case.json"), "utf8")), id }));
      return d;
    };
    const px = sharp({ create: { width: 64, height: 64, channels: 3, background: "#7a6" } });
    fs.writeFileSync(path.join(caseDir("A"), "photo.jpg"), await px.clone().jpeg().withExif({ IFD0: { Make: "Apple", Model: "iPhone 15" } }).toBuffer());
    fs.writeFileSync(path.join(caseDir("B"), "photo.jpg"), await px.clone().jpeg().toBuffer());
    fs.writeFileSync(path.join(caseDir("C"), "photo.jpg"), await px.clone().jpeg().withExif({ IFD0: { Make: "Apple", Model: "iPhone 15", Software: "DALL-E" } }).toBuffer());
    fs.writeFileSync(path.join(caseDir("D"), "photo.jpg"), await sharp({ create: { width: 64, height: 64, channels: 3, background: "#123" } }).jpeg().withExif({ IFD0: { Make: "Google", Model: "Pixel", ImageDescription: "trainedAlgorithmicMedia" } }).toBuffer());
    caseDir("E"); // slot needs a photo, none given
    expect(exifCamera(fs.readFileSync(path.join(dir, "A/photo.jpg")))).toMatchObject({ make: "Apple", model: "iPhone 15" });
    const cases = listCases(dir);
    const repo = new Set([sha256(fs.readFileSync(path.join(dir, "D/photo.jpg")))]);
    const bad = photoProblems(cases, repo).join("\n");
    expect(bad).not.toMatch(/^A:/m);
    expect(bad).toMatch(/^B: no camera make\/model/m);
    expect(bad).toMatch(/^C: .*(generated|DALL-E)/m);
    expect(bad).toMatch(/^D: the photo is a file that is already in the repository/m);
    expect(bad).toMatch(/^D: .*generated/m);
    expect(bad).toMatch(/^E: slot PX needs Tal's photo/m);
  });

  it("a screened business type that now appears in the training sources refuses the case (ids and files only)", () => {
    const [c] = listCases(fixtures).filter((x) => x.meta.id === "D1");
    const hit = screenProblems(root, [{ ...c, meta: { ...c.meta, screen: ["systemTamarMode"] } }]);
    expect(hit.join(" ")).toMatch(/D1: screen word #1 now appears/);
    expect(hit.join(" ")).not.toMatch(/systemTamarMode/);
    expect(screenProblems(root, [{ ...c, meta: { ...c.meta, screen: ["zq-no-such-trade-zq"] } }])).toEqual([]);
  });
});

describe("optional: both arms get the same concept proposals", () => {
  it("the first arm records the concept team's answer, the second is served it without a call", () => {
    const out = path.join(tmp, "shared");
    const r = tsx([path.join(cert, "run-cert.mts"), fixtures, out, "--dry", "--market=he", "--only=D1", "--shared-concepts", `--seal-pub=${path.join(tmp, "pub.pem")}`]);
    expect(r.status, r.stderr.slice(-800)).toBe(0);
    const modes = fs.readdirSync(path.join(out, "runs")).map((id) => JSON.parse(fs.readFileSync(path.join(out, "runs", id, "result.json"), "utf8")).concepts);
    expect(modes.sort()).toEqual(["recorded", "replayed"]);
  });
});

for (const market of ["he", "it"] as const) {
  describe(`dry end to end, ${market}: two arms, outputs first, form, facts after the pair lock, reveal ($0)`, () => {
    const out = path.join(tmp, `cmp-${market}`);
    const mine = listCases(fixtures).filter((c) => c.business.market === market);
    it("runs every case of the market on both arms in isolation, the switch as the product reads it, and seals the key", () => {
      const r = tsx([path.join(cert, "run-cert.mts"), fixtures, out, "--dry", `--market=${market}`, `--seal-pub=${path.join(tmp, "pub.pem")}`]);
      expect(r.status, r.stderr.slice(-800)).toBe(0);
      const run = JSON.parse(fs.readFileSync(path.join(out, "run.json"), "utf8"));
      expect(run.market).toBe(market);
      expect(run.switchKeys).toEqual(["TAMAR_GUIDANCE"]);
      expect(run.readabilityGate).toMatch(/no switch/);
      expect(run.runs).toHaveLength(2 * mine.length);
      expect(run.runs.every((x: { ok: boolean }) => x.ok)).toBe(true);
      expect(run.spentUsd).toBe(0);
      const ids = fs.readdirSync(path.join(out, "runs"));
      for (const id of ids) expect(fs.existsSync(path.join(out, "runs", id, "run.db"))).toBe(true);
      for (const f of ["run.json", "pairs.json", ...ids.map((i) => `runs/${i}/result.json`)]) expect(fs.readFileSync(path.join(out, f), "utf8")).not.toMatch(/baseline|candidate|postfix/);
      const key = JSON.parse(openBox(fs.readFileSync(path.join(out, "key.box")), privateKey).toString());
      expect(Object.values(key.key).sort()).toEqual([...Array(mine.length).fill("baseline"), ...Array(mine.length).fill("candidate")]);
      expect(key.expectedProof.baseline).not.toBe(key.expectedProof.candidate);
      for (const id of ids) expect(JSON.parse(fs.readFileSync(path.join(out, "runs", id, "result.json"), "utf8")).envProof).toBe(key.expectedProof[key.key[id]]);
      // the profession core reached the candidate's designer on the owner-chat path, in this market's locale, and
      // nothing reached the baseline's (its log table is never even created)
      for (const id of ids) {
        const r = JSON.parse(fs.readFileSync(path.join(out, "runs", id, "result.json"), "utf8"));
        const db = new DatabaseSync(path.join(out, "runs", id, "run.db"));
        const has = !!db.prepare("SELECT name FROM sqlite_master WHERE name = 'design_guidance_log'").get();
        const rows = has ? (db.prepare("SELECT stage, locale FROM design_guidance_log").all() as { stage: string; locale: string }[]) : [];
        db.close();
        if (key.key[id] === "baseline") expect(rows).toEqual([]);
        else if (r.delivered.length) {
          expect(new Set(rows.map((x) => x.stage))).toEqual(new Set(["open:brief", "open:choose", "make", "fix"]));
          expect(new Set(rows.map((x) => x.locale))).toEqual(new Set([market]));
        }
      }
      // the gate ran in both arms (it is product behaviour): every delivered piece has a gate status
      for (const id of ids) for (const rv of JSON.parse(fs.readFileSync(path.join(out, "runs", id, "result.json"), "utf8")).review) expect(["passed", "blocked"]).toContain(rv.gate.status);
    });

    it("the page enforces the order and shows nothing but outputs until the form; facts only after the pair lock", () => {
      const p = tsx([path.join(cert, "page.mts"), out, fixtures]);
      expect(p.status, p.stderr.slice(-800)).toBe(0);
      const html = fs.readFileSync(path.join(out, "blind.html"), "utf8");
      const dom = new JSDOM(html, { runScripts: "dangerously", url: "https://local.test/" });
      const w = dom.window;
      const d = w.document;
      const visible = () => {
        const clone = d.body.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".hidden, template, script").forEach((n) => n.remove());
        return clone.textContent ?? "";
      };
      const brief = (id: string) => fs.readFileSync(path.join(fixtures, id, "brief.txt"), "utf8").trim();
      const pieceCase = mine.find((c) => c.meta.kind !== "failure")!;
      // 1. VIEW: pictures only. No form, no fact, no requirement on the visible page; the facts are not even in the DOM.
      expect(d.querySelectorAll("img.feed").length).toBeGreaterThan(0);
      expect(visible()).not.toContain(brief(pieceCase.meta.id));
      expect(visible()).not.toContain(pieceCase.meta.requirements[0]);
      expect(d.body.textContent).not.toContain(pieceCase.meta.requirements[0]);
      expect(visible()).not.toMatch(/מקצועיות|איזו עבודה עדיפה/);
      const firstRadio = d.querySelector("input[type=radio][data-k]") as HTMLInputElement;
      expect(firstRadio.disabled).toBe(true);
      expect((d.getElementById("lock") as HTMLButtonElement).disabled).toBe(true);
      // 2. FORM, still without facts: the eight dimensions per work, preference and publish
      (d.getElementById("seen") as HTMLButtonElement).click();
      const art = [...d.querySelectorAll("article")].find((a) => a.querySelectorAll("fieldset.work").length && a.querySelector("[data-k$='.d.professionalism']"))!;
      const pair = art.getAttribute("data-pair")!;
      for (const dim of DIMENSIONS) expect(art.querySelector(`input[data-k='${pair}.א.d.${dim.key}']`)).toBeTruthy();
      expect(art.querySelector(`input[data-k='${pair}.ב.publish']`)).toBeTruthy();
      expect(visible()).not.toContain(brief(pieceCase.meta.id));
      const pick = (k: string, v: string) => {
        const n = art.querySelector(`input[data-k='${k}'][value='${v}']`) as HTMLInputElement;
        expect(n.disabled).toBe(false);
        n.checked = true;
        n.dispatchEvent(new w.Event("change"));
      };
      pick(`${pair}.א.d.commercial`, "partly");
      pick(`${pair}.ב.d.local`, "yes");
      pick(`${pair}.א.publish`, "fix");
      pick(`${pair}.pref`, "ב");
      const note = art.querySelector(`textarea[data-k='${pair}.א.n.commercial']`) as HTMLTextAreaElement;
      note.value = "המחיר קטן מדי בפינה";
      note.dispatchEvent(new w.Event("input"));
      // the revision question shows each side's earlier output (pictures only)
      expect(art.querySelectorAll(".earlier img.feed").length).toBeGreaterThan(0);
      // 3. lock the pair: its answers freeze, and only now its facts and requirements come in
      (art.querySelector("button.lockpair") as HTMLButtonElement).click();
      expect((art.querySelector(`input[data-k='${pair}.pref'][value='א']`) as HTMLInputElement).disabled).toBe(true);
      expect(note.readOnly).toBe(true);
      expect(art.querySelector(".factsSlot")!.textContent).toMatch(/הדרישות המחייבות/);
      const wrong = art.querySelector(`textarea[data-k='${pair}.א.wrong']`) as HTMLTextAreaElement;
      expect(wrong.readOnly).toBe(false);
      wrong.value = "אין";
      wrong.dispatchEvent(new w.Event("input"));
      const after = art.querySelector(`input[data-k='${pair}.א.publish_after'][value='no']`) as HTMLInputElement;
      after.checked = true;
      after.dispatchEvent(new w.Event("change"));
      // an Italian business's own words are Italian and left to right; the form stays Hebrew
      if (market === "it") expect(art.querySelector(".factsSlot blockquote")!.getAttribute("dir")).toBe("ltr");
      // other pairs still have no facts
      const others = [...d.querySelectorAll("article")].filter((a) => a !== art);
      for (const o of others) expect(o.querySelector(".factsSlot")!.textContent).toBe("");
      // 4. the final lock
      w.confirm = () => true;
      (d.getElementById("lock") as HTMLButtonElement).click();
      expect(wrong.readOnly).toBe(true);
      const sheet = JSON.parse((d.getElementById("sheet") as HTMLTextAreaElement).value);
      expect(sheet.lock).toBe(lockCode(sheet.seal, sheet.judgements));
      expect(sheet.judgements[`${pair}.א.n.commercial`]).toBe("המחיר קטן מדי בפינה");
      expect(Object.keys(sheet.pairLocks)).toEqual([pair]);
      fs.writeFileSync(path.join(tmp, `sheet-${market}.json`), JSON.stringify(sheet));

      // the reveal: arm, cost, time, the designer's notes, the critic and the gate, the dimension counts
      const ok = tsx([path.join(cert, "reveal.mts"), out, path.join(tmp, `sheet-${market}.json`), `--priv=${path.join(tmp, "priv.pem")}`]);
      expect(ok.status, ok.stderr.slice(-800)).toBe(0);
      const rev = JSON.parse(fs.readFileSync(path.join(out, "REVEAL.json"), "utf8"));
      expect(rev.market).toBe(market);
      expect(rev.preferred.baseline + rev.preferred.candidate).toBe(1);
      expect(rev.readiness).toMatch(/owner decides/);
      const row = rev.pairs.find((x: { pair: string }) => x.pair === pair);
      expect(row.blindLocked).toBe(true);
      for (const s of row.sides) {
        expect(["baseline", "candidate"]).toContain(s.arm);
        expect(s.cost).toMatch(/simulated/);
        expect(typeof s.seconds).toBe("number");
        expect(typeof s.designerNotes).toBe("string");
        expect(s.gate.length).toBeGreaterThan(0);
        expect(s.critic[0]).toHaveProperty("verdict");
      }
      const anyCommercial = Object.values(rev.dimensions.commercial as Record<string, { partly: number }>).reduce((n, x) => n + x.partly, 0);
      expect(anyCommercial).toBe(1);
      const revHtml = fs.readFileSync(path.join(out, "REVEAL.html"), "utf8");
      expect(revHtml).toMatch(/שער הקריאות/);
      expect(revHtml).toMatch(/מה המעצבת כתבה לבעל העסק/);

      // a blind answer changed after the facts were opened (and the final lock recomputed to hide it) is refused
      const j2 = { ...sheet.judgements, [`${pair}.pref`]: "א" };
      fs.writeFileSync(path.join(tmp, "bad-blind.json"), JSON.stringify({ ...sheet, judgements: j2, lock: lockCode(sheet.seal, j2) }));
      const bad = tsx([path.join(cert, "reveal.mts"), out, path.join(tmp, "bad-blind.json"), `--priv=${path.join(tmp, "priv.pem")}`]);
      expect(bad.status).toBe(2);
      expect(bad.stderr).toMatch(/blind answer changed after its facts were opened/);
      fs.writeFileSync(path.join(tmp, "bad.json"), JSON.stringify({ ...sheet, judgements: j2 }));
      const bad2 = tsx([path.join(cert, "reveal.mts"), out, path.join(tmp, "bad.json"), `--priv=${path.join(tmp, "priv.pem")}`]);
      expect(bad2.stderr).toMatch(/lock code does not match/);
    });

    it("the leak checks block arm names, money, time, scores, the critic, the gate and file names", () => {
      const html = fs.readFileSync(path.join(out, "blind.html"), "utf8");
      expect(structureLeaks(html.replace(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/g, "x").replace(/<template class="facts">[\s\S]*?<\/template>/g, "").replace(/<div class="reply"[^>]*>[\s\S]*?<\/div>/g, ""))).toEqual([]);
      expect(contentLeaks(html, out)).toEqual([]);
      const ids = fs.readdirSync(path.join(out, "runs"));
      const res = JSON.parse(fs.readFileSync(path.join(out, "runs", ids.find((i) => JSON.parse(fs.readFileSync(path.join(out, "runs", i, "result.json"), "utf8")).review.length)!, "result.json"), "utf8"));
      const inject = (s: string) => html.replace("</main>", `<p>${s}</p></main>`);
      expect(contentLeaks(inject(res.review[0].critic.gap), out).join(" ")).toMatch(/critic text/);
      expect(contentLeaks(inject(res.review[0].file), out).join(" ")).toMatch(/id or file/);
      expect(contentLeaks(inject(res.jobs[0].id), out).join(" ")).toMatch(/id or file/);
      expect(contentLeaks(inject(ids[0]), out).join(" ")).toMatch(/run id/);
      expect(contentLeaks(inject("עלות: $0.92"), out).join(" ")).toMatch(/money/);
      expect(contentLeaks(inject("טקסט חשוב בה לא ייקרא טוב בטלפון"), out).join(" ")).toMatch(/status phrase/);
      expect(contentLeaks(inject("Un testo importante non si legge bene sul telefono"), out).join(" ")).toMatch(/status phrase/);
      expect(contentLeaks(inject("Sul telefono si fa fatica a leggere"), out).join(" ")).toMatch(/status phrase/);
      expect(contentLeaks(inject("fix_first"), out).join(" ")).toMatch(/status word/);
      for (const w of ["candidate", "baseline", "postfix", "TAMAR_GUIDANCE", "12 seconds", "ציון 7", "score", "המבקר", "readability", "טיוטה", "pictures/03.png", "result.json", "opus"]) expect(structureLeaks(`<p>${w}</p>`), w).not.toEqual([]);
      // the structure check itself runs on the built views (every content emptied) and is clean
      const views = [{ pair: "p01", market, kind: "brief", turn: 1, sides: (["א", "ב"] as const).map((label) => ({ label, images: ["x"], reply: "", nothing: false, first: [], prior: ["x"] })), pro: { photo: null, facts: [], brief: "", followup: null, requirements: [] } }];
      expect(pageLeaks(views, { seal: "s".repeat(64), simulated: true, title: "t" })).toEqual([]);
      expect(blindPage(views, { seal: "s".repeat(64), simulated: false, title: "t" })).not.toMatch(/הדמיה בלבד/);
    });
  });
}
