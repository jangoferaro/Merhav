/** What an effect returns, React calls when the screen is left. Since Chrome 158 every scroll call returns a promise, so an effect that is only a scroll call broke the page. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../client/src");
const files = (fs.readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));

describe("effects of the screens", () => {
  it("never hand a scroll, focus or play call back to React", () => {
    const found = files.flatMap((f) => [...fs.readFileSync(path.join(SRC, f), "utf8").matchAll(/use(?:Layout)?Effect\(\(\) =>(?!\s*(?:void\b|\{|\())([^\n]*)/g)].filter((m) => /\.(scroll\w*|focus|play)\(/.test(m[1])).map((m) => `${f}: ${m[1]}`));
    expect(files.length).toBeGreaterThan(50);
    expect(found).toEqual([]);
  });
});
