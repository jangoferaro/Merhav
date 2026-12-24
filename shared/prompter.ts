/** How fast people speak to a camera: what a script of so many seconds is written by, and what the teleprompter is timed by. */
export const WORDS_A_SECOND = 2.3;

export type Timeline = {
  /** The words line by line; `first`: the number of a line's first word in the whole script. */
  lines: { words: string[]; first: number }[];
  /** The moment each word is to be said, in seconds from the start. */
  starts: number[];
};

const wordsOf = (script: string) => script.split("\n").map((l) => l.split(/\s+/).filter(Boolean));
/** A longer word takes longer, and after a comma, a sentence and a line people breathe. */
const takes = (word: string, last: boolean) => 1 + word.length * 0.25 + (/[.!?…]$/.test(word) ? 1.6 : /[,;:]$/.test(word) ? 0.8 : last ? 0.7 : 0);

/** The script spread over exactly the seconds that were chosen: when each word lights up. */
export function timeline(script: string, seconds: number): Timeline {
  const lines: Timeline["lines"] = [], long: number[] = [];
  for (const words of wordsOf(script)) {
    if (!words.length) continue;
    lines.push({ words, first: long.length });
    words.forEach((w, i) => long.push(takes(w, i === words.length - 1)));
  }
  const all = long.reduce((a, b) => a + b, 0);
  let t = 0;
  return { lines, starts: long.map((x) => { const at = t; t += (x / all) * seconds; return at; }) };
}

/** The word that is due at this moment (the last one stays lit). */
export function wordAt(starts: number[], t: number) {
  let i = -1;
  while (i + 1 < starts.length && starts[i + 1] <= t) i++;
  return i;
}

/** How long it takes to say it without hurrying. */
export const naturalSeconds = (script: string) => Math.round(wordsOf(script).flat().length / WORDS_A_SECOND);
