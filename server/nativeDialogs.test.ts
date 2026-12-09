import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
  });

describe("no browser pop-ups", () => {
  it("uses our own dialogs, not confirm/alert/prompt (they say 'www.site.com says…' in the phone's language)", () => {
    const root = path.resolve(__dirname, "../client/src");
    const bad = files(root)
      .filter((f) => !f.endsWith(path.join("lib", "dialogs.tsx")))
      .flatMap((f) =>
        readFileSync(f, "utf8")
          .split("\n")
          .map((line, i) => ({ f: path.relative(root, f), i: i + 1, line }))
          .filter(({ line }) => /(^|[^\w.])(window\.)?(confirm|alert|prompt)\(/.test(line.replace(/\/\/.*$/, "")))
      );
    expect(bad.map((b) => `${b.f}:${b.i}`)).toEqual([]);
  });
});
