import { describe, expect, it } from "vitest";
import { signature } from "./modules/studio/sfx";

describe("Sonic signature", () => {
  it("is the same for a business every time, and differs between businesses", () => {
    expect(signature("ws-a")).toEqual(signature("ws-a"));
    const all = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(signature(`ws-${i}`))));
    expect(all.size).toBeGreaterThan(30);
  });

  it("sings: pentatonic, small steps, lands on the root or the fifth", () => {
    for (let i = 0; i < 200; i++) {
      const { notes, root } = signature(`b${i}`);
      for (const n of notes) expect([0, 2, 4, 7, 9, 12, 14, 16]).toContain(n.midi - root);
      expect([0, 7, 12]).toContain(notes.at(-1)!.midi - root);
      for (let k = 1; k < notes.length; k++) expect(Math.abs(notes[k].midi - notes[k - 1].midi)).toBeLessThanOrEqual(9);
      expect(notes.map((n) => n.t)).toEqual([...notes.map((n) => n.t)].sort((a, b) => a - b));
    }
  });
});
