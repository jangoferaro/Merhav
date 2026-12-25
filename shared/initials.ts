/**
 * A name made of first letters ("ששכ״ז", "B.A.R."). Whoever reads it sees it at once and asks what it stands for; so do
 * we: the screen asks before anything is drawn, and what the owner has written anywhere is searched for words that begin
 * with those letters, one after the other.
 */

/** Ones that everybody knows, and that say nothing about this business: titles, forms of companies, towns. */
const KNOWN = new Set("בעמ דר עוד רוח אינג חול תא בש פת ראשלצ ארהב צהל תנך זל יור מנכל סמנכל בסד עמ עש עי מס טל אחמ נדלן חבד קמ סמ מחשב srl spa snc sas srls ltd llc inc dott".split(" "));
const FINAL: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f\u0591-\u05c7]/g, "").toLowerCase().replace(/[ךםןףץ]/g, (c) => FINAL[c]);

/** The first letters in a name, when it says itself that it is made of them: a gershayim before its last letter, or points. */
export function lettersIn(name: string): { word: string; letters: string[] } | null {
  for (const word of name.trim().split(/\s+/)) {
    const he = /^([א-ת]+)(?:["״”“]|''|׳׳)([א-ת])$/.exec(word), points = /^(?:\p{L}\.){2,}\p{L}?$/u.test(word) || /^(?:[א-ת][׳'.]){2,}[א-ת]?$/.test(word);
    if (!he && !points) continue;
    const letters = he ? [...plain(he[1] + he[2])] : [...plain(word)].filter((c) => /\p{L}/u.test(c));
    if (letters.length > 1 && letters.length < 9 && !KNOWN.has(he ? he[1] + he[2] : letters.join(""))) return { word, letters };
  }
  return null;
}

/** Small words that a name leaves out. */
const SMALL = new Set("של את עם על או di de del della dei delle da e ed il lo la i gli le per con in a".split(" "));
/**
 * Words the owner wrote that begin with these letters in this order, the most frequent first. Few letters are found by
 * chance in any long text: `sure` is said only of four and more.
 */
export function wordsFor(letters: string[], texts: string[]): { words: string; sure: boolean }[] {
  const found = new Map<string, { words: string; n: number }>();
  if (letters.length < 3) return [];
  for (const line of texts.flatMap((t) => t.split(/[.!?:;\n\r()[\]"״”“]+/))) {
    const w = line.split(/[\s,/|\-–]+/).filter((x) => /\p{L}/u.test(x));
    for (let i = 0; i < w.length; i++) {
      let at = i, k = 0;
      for (; k < letters.length && at < w.length; at++) {
        const x = plain(w[at]).replace(/^[^\p{L}]+/u, "");
        if (x[0] === letters[k] || (k && /^[והב]/.test(x) && x.length > 2 && x[1] === letters[k])) k++;
        else if (!k || !SMALL.has(x)) break;
      }
      const run = w.slice(i, at);
      // A list of single letters is no name, and neither is the short form itself.
      if (k < letters.length || run.some((x) => [...x].filter((c) => /\p{L}/u.test(c)).length < 2 && !SMALL.has(plain(x)))) continue;
      const words = run.join(" "), key = plain(words), was = found.get(key);
      if (was) was.n++; else found.set(key, { words, n: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.n - a.n).slice(0, 3).map((x) => ({ words: x.words, sure: letters.length > 3 }));
}
