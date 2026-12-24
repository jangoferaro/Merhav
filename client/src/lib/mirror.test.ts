import { describe, expect, it } from "vitest";
import { isMirror } from "./mirror";

const picture = (at: (x: number, y: number) => number) => {
  const px = new Uint8ClampedArray(48 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 48; x++) px.fill(at(x, y), (y * 48 + x) * 4, (y * 48 + x) * 4 + 4);
  return px;
};
describe("a film written the other way round than the camera showed it", () => {
  const seen = picture((x, y) => (x < 16 ? 220 : 40) + (y % 7)), turned = picture((x, y) => (x > 31 ? 220 : 40) + (y % 7));
  it("is told from one written as it was seen, also when the person moved a little", () => {
    expect(isMirror([[seen, turned]])).toBe(true);
    expect(isMirror([[seen, seen]])).toBe(false);
    expect(isMirror([[seen, picture((x) => (x > 28 ? 210 : 45))], [seen, turned]])).toBe(true);
    expect(isMirror([[seen, picture((x) => (x < 19 ? 210 : 45))]])).toBe(false);
  });
  it("is not guessed where the picture says nothing", () => {
    const even = picture((x) => Math.abs(x - 23.5) * 5);
    expect(isMirror([[even, even]])).toBe(false);
    expect(isMirror([[seen, picture(() => 0)]])).toBe(false);
    expect(isMirror([])).toBe(false);
  });
});
