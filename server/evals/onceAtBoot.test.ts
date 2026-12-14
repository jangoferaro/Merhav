import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ENV } from "../env";
import { maybeRunPrecedenceEval } from "./onceAtBoot";

describe("precedence eval at boot", () => {
  it("does nothing without the variable; does not run twice when a result exists", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "boot-"));
    Object.assign(ENV, { dataDir: dir });
    delete process.env.EVAL_PRECEDENCE_RUN;
    expect(maybeRunPrecedenceEval()).toBe(false);
    process.env.EVAL_PRECEDENCE_RUN = "once";
    fs.mkdirSync(path.join(dir, "evals"));
    fs.writeFileSync(path.join(dir, "evals", "precedence-live-x.json"), "{}");
    expect(maybeRunPrecedenceEval()).toBe(false);
    fs.rmSync(path.join(dir, "evals", "precedence-live-x.json"));
    fs.writeFileSync(path.join(dir, "evals", "precedence.running"), "1"); // a run that stopped mid-way
    expect(maybeRunPrecedenceEval()).toBe(false);
    delete process.env.EVAL_PRECEDENCE_RUN;
  });
});
