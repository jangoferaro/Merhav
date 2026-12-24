/** The words of a video as the owner corrects them (modules/studio/clips.ts), and the teleprompter's time (shared/prompter.ts). */
import { describe, expect, it } from "vitest";
import { captionLines, corrected, keepSegments, remapWords, sentences, type Word } from "./modules/studio/clips";
import { naturalSeconds, timeline, wordAt } from "../shared/prompter";

const w = (list: [string, number, number][]): Word[] => list.map(([text, start, end]) => ({ text, start, end }));
const said = w([["היי", 0.2, 0.5], ["כאן", 0.6, 0.9], ["רון.", 1.0, 1.3], ["מסטודיו", 2.0, 2.6], ["לפ", 2.7, 2.9], ["סנתר", 3.0, 3.4], ["בחיפה.", 3.5, 4.0]]);
const on = (x: Word[]) => x.filter((i) => !i.off).map((i) => i.text);

describe("the owner goes over the words", () => {
  it("approved as they are: nothing changes", () => expect(corrected(said, ["היי כאן רון.", "מסטודיו לפ סנתר בחיפה."])).toEqual(said));
  it("a word put right keeps its time; two heard for one become one over the time of both", () => {
    const x = corrected(said, ["היי, כאן רון.", "מהסטודיו לפסנתר בחיפה."]);
    expect(on(x)).toEqual(["היי,", "כאן", "רון.", "מהסטודיו", "לפסנתר", "בחיפה."]);
    expect(x[0]).toEqual({ text: "היי,", start: 0.2, end: 0.5 });
    expect(x[3].start).toBe(2);
    expect(x[4].end).toBeCloseTo(3.4);
    expect(x.every((i, n) => !n || i.start >= x[n - 1].end - 0.001)).toBe(true);
    // Nothing was taken out, so nothing of what is said is cut.
    expect(keepSegments(x, 0, 4.2, "he", false)).toEqual([{ start: 0, end: 4.2 }]);
  });
  it("what is taken out is not in the captions nor in the video, with and without cutting the silences, and comes back when written again", () => {
    const x = corrected(said, ["היי רון.", ""]);
    expect(on(x)).toEqual(["היי", "רון."]);
    expect(sentences(x).map((s) => s.text)).toEqual(["היי רון."]);
    for (const clean of [true, false]) {
      const segs = keepSegments(x, 0, 4.2, "he", clean);
      expect(segs.some((s) => s.start < 0.89 && s.end > 0.61)).toBe(false);
      expect(segs.some((s) => s.start < 3.9 && s.end > 2.1)).toBe(false);
      expect(remapWords(x.filter((i) => !i.off), segs).words.map((i) => i.text)).toEqual(["היי", "רון."]);
    }
    expect(corrected(x, ["היי כאן רון.", "מסטודיו לפ סנתר בחיפה."])).toEqual(said);
  });
  it("a word nobody heard is written in: in the pause, or with the word beside it", () => {
    const x = corrected(said, ["אז היי כאן רון.", "מסטודיו לפ סנתר בחיפה. בואו"]);
    expect(on(x).join(" ")).toBe("אז היי כאן רון. מסטודיו לפ סנתר בחיפה. בואו");
    expect(x.every((i) => i.end > i.start)).toBe(true);
    expect(captionLines(x).flat()).toHaveLength(x.length);
  });
  it("words that are not the ones that were shown are refused", () => expect(() => corrected(said, ["רק שורה אחת"])).toThrow());
});

describe("the teleprompter's time", () => {
  const script = "רוב האנשים מוותרים אחרי שבוע.\n\nהנה הסיבה, והיא פשוטה:\nהם מתחילים מהר מדי.";
  it.each([15, 30, 60])("spreads the words over exactly %i seconds, in order", (s) => {
    const { lines, starts } = timeline(script, s);
    expect(lines.map((l) => l.words.length)).toEqual([5, 4, 4]);
    expect(lines.map((l) => l.first)).toEqual([0, 5, 9]);
    expect(starts).toHaveLength(13);
    expect(starts[0]).toBe(0);
    expect(starts.every((x, i) => !i || x > starts[i - 1])).toBe(true);
    expect(starts[12]).toBeLessThan(s);
    expect(starts[12]).toBeGreaterThan(s * 0.8);
    expect(wordAt(starts, 0)).toBe(0);
    expect(wordAt(starts, s + 5)).toBe(12);
  });
  it("a sentence's end is given its breath", () => {
    const { starts } = timeline("אחת שתיים. שלוש ארבע", 10);
    expect(starts[2] - starts[1]).toBeGreaterThan(starts[1] - starts[0]);
  });
  it("without a text there is only the time", () => expect(timeline(" \n ", 30)).toEqual({ lines: [], starts: [] }));
  it("says how long a text takes at a natural pace", () => expect(naturalSeconds(Array(69).fill("מילה").join(" "))).toBe(30));
});
