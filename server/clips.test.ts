import { describe, expect, it } from "vitest";
import { captionLines, keepSegments, remapWords, sentences, snap, type Word } from "./modules/studio/clips";

const w = (list: [string, number, number][]): Word[] => list.map(([text, start, end]) => ({ text, start, end }));
const words = w([["היי", 0.2, 0.5], ["כאן", 0.6, 0.9], ["רון.", 1.0, 1.3], ["אממ", 1.5, 1.9], ["מסטודיו", 2.0, 2.6], ["כל", 7.1, 7.3], ["אימון", 7.4, 7.8]]);

describe("video clips", () => {
  it("keeps speech, cuts fillers and long silences, leaves natural pauses", () => {
    const segs = keepSegments(words, 0, 8, "he", true);
    expect(segs.length).toBe(3); // before the filler, after it, after the silence
    expect(segs[0].end).toBeLessThan(1.5);
    expect(segs[1].start).toBeGreaterThan(1.9);
    expect(segs[2].start).toBeGreaterThan(7);
    expect(keepSegments(words, 0, 8, "he", false)).toEqual([{ start: 0, end: 8 }]);
  });
  it("moves word times onto the edited clip", () => {
    const segs = keepSegments(words, 0, 8, "he", true);
    const { words: out, duration } = remapWords(words.filter((x) => x.text !== "אממ"), segs);
    expect(out.map((x) => x.text)).toEqual(["היי", "כאן", "רון.", "מסטודיו", "כל", "אימון"]);
    expect(duration).toBeLessThan(4);
    expect(out[4].start).toBeLessThan(3.5);
  });
  it("captions in short lines, broken at pauses", () => {
    const lines = captionLines(words);
    expect(lines.every((l) => l.length <= 4)).toBe(true);
    expect(lines[lines.length - 1].map((x) => x.text)).toEqual(["כל", "אימון"]);
    // A new sentence starts a new line.
    expect(lines[0].map((x) => x.text)).toEqual(["היי", "כאן", "רון."]);
  });
  it("sentences and word-snapped ranges for the highlight picker", () => {
    expect(sentences(words)[0].text).toBe("היי כאן רון.");
    expect(snap(words, 0.1, 2.7)).toEqual({ start: 0.2, end: 2.6 });
    expect(snap(words, 3, 6)).toBeNull();
  });
});
