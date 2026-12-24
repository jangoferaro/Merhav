import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { doing, known } from "../shared/doing";
import { hasKey } from "../shared/i18n";
import { NOW_KINDS } from "../shared/now";

/** Every tool an agent can be given, as the code defines it: `name: "x", description:` next to each other. */
const tools = () => {
  const files = (fs.readdirSync(path.resolve(__dirname, "modules"), { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const found = new Set<string>();
  for (const f of files) {
    const text = fs.readFileSync(path.resolve(__dirname, "modules", f), "utf8");
    for (const m of text.matchAll(/name: "([a-z]+(?:_[a-z]+)*)",\s*(?:\/\/[^\n]*\n\s*)*description:/g)) found.add(m[1]);
    for (const m of text.matchAll(/\bentry\("([a-z_]+)"/g)) found.add(m[1]);
  }
  return [...found].sort();
};

describe("what an agent is doing, in words", () => {
  it("no tool shows on a screen under the system's own name", () => {
    const all = tools();
    expect(all.length).toBeGreaterThan(100);
    // The designer of websites works by herself, on a page with stages of its own (sitePage.stage.*).
    expect(all.filter((t) => !known(t))).toEqual([]);
    for (const t of [...all, "nobody_named_this"]) expect(hasKey(doing(t)), t).toBe(true);
  });

  it("every kind of work has its words: while it goes on, when it is ready, when it did not work out", () => {
    for (const k of [...NOW_KINDS, "request"]) for (const s of ["run", "done", "fail"]) expect(hasKey(`now.${s}.${k}`), `${s} ${k}`).toBe(true);
  });
});
