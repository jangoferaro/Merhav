/**
 * Studio spot test (spot-1, the owner's real messages): the owner's answer of a design turn, made short, human and
 * true before it is stored and shown. Code only, no model call; the designer's words stay hers wherever they are right.
 *
 *  - internal identifiers never reach the owner: piece/job/direction ids ("pr_41bca6d7…"), picture and asset ids,
 *    the names of the tools ("finish_ad_job") and "round 2";
 *  - one status block: the system's status block is written by code from the records (deliveryLine.ts); a copy the
 *    model wrote from an earlier turn's block is removed, the last block (the code's) stays;
 *  - no promise of a retry nobody scheduled ("אנסה להפיק שוב", "riproverò"): the status block says what the owner can
 *    do now ("continue");
 *  - no advice to change the fixed price in the business details after a price the owner gave for this piece only
 *    (unless the owner asked about the business details themselves);
 *  - no "only the price changed" when the measured layer diff (deliveryLine.ts changesOf) shows more.
 */
import { pricesIn } from "../../precedence";

export type Polish = {
  locale: "he" | "it";
  /** The names of the tools of this turn (never shown to the owner). */
  toolNames?: readonly string[];
  /** The owner's own words of this turn. */
  ownerText?: string;
  /** The delivered piece changed more than its price (measured: deliveryLine.ts changesOf). */
  moreThanPrice?: boolean;
};

// Round 3: the Italian header with CREATIVE_FREEDOM on (deliveryLine.ts IT_FREE) is recognised too.
const HEADS = ["סטטוס מהמערכת:", "Stato dal sistema:", "Aggiornamento dal sistema:"];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every status block but the last (the code's): the header line and its "- " lines. */
function oneStatusBlock(text: string): string {
  const lines = text.split("\n");
  const starts = lines
    .map((l, i) => (HEADS.includes(l.trim()) ? i : -1))
    .filter((i) => i >= 0);
  if (starts.length < 2) return text;
  const drop = new Set<number>();
  for (const s of starts.slice(0, -1)) {
    drop.add(s);
    for (let i = s + 1; i < lines.length && /^\s*-\s/.test(lines[i]); i++)
      drop.add(i);
  }
  return lines.filter((_, i) => !drop.has(i)).join("\n");
}

const ID = [
  /\s?[([]\s*(?:pr|aj|dd|fix)_[0-9a-f][0-9a-f-]*(?:…|\.\.\.)?\s*[)\]]/gi,
  /\b(?:pr|aj|dd)_[0-9a-f]{6,}[0-9a-f-]*(?:…|\.\.\.)?/gi,
  /\s?\(?\b(?:media:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b\)?/gi,
  /\s?\(?\b[0-9a-f]{24}\b\)?/g,
  /\s?\(?\bround\s\d+\b\)?/gi,
];
function noIds(text: string, toolNames: readonly string[]): string {
  let t = text;
  for (const re of ID) t = t.replace(re, "");
  const names = toolNames.filter((n) => /_/.test(n));
  if (names.length)
    t = t.replace(
      new RegExp(
        String.raw`\s?[(\`]?\b(?:${names.map(esc).join("|")})\b[)\`]?`,
        "g",
      ),
      "",
    );
  return t;
}

// A retry promised in the first person, with nothing scheduled to do it.
const RETRY = {
  he: /(?:^|\s)(?:אנסה|אנסֶה|אפיק שוב|אפתח שוב|אחזור (?:אלייך|אליך)|אמשיך לנסות)(?=[\s,.:])/,
  it: /\b(?:riprover[òo]|prover[òo] (?:di nuovo|ancora|a ri)|ci riprovo|lo rifar[òo]|la rifar[òo]|ritenter[òo])(?=[\s,.:;!?]|$)/i,
};
// Advice to change the business details' price (the profile).
const DETAILS = {
  he: /פרטי העסק|בפרופיל|הפרופיל|מחירון|הגדרות העסק/,
  it: /dati dell['’]attivit|scheda (?:dell['’]attivit|del)|profilo|dettagli dell['’]attivit|listino/i,
};
const UPDATE = {
  he: /לעדכן|עדכני|עדכן|לשנות|לתקן/,
  it: /aggiorn|cambi|modific|corregg/i,
};
const PRICE_WORD = { he: /מחיר|₪/, it: /prezzo|€/i };
const DETAIL_CLAUSE = {
  he: /,?\s*ו(?:ל)?עדכ(?:ן|ני|נו)?\s+את\s+המחיר\s+(?:גם\s+)?ב(?:פרטי העסק|פרופיל)/g,
  it: /,?\s*e\s+(?:di\s+)?aggiorna(?:re)?\s+(?:anche\s+)?il\s+prezzo\s+(?:nei|nella|nel)\s+(?:dati|scheda|profilo|dettagli|listino)[^.,;]*/gi,
};
// "The only change is the price" (said of a piece that changed more).
const ONLY_PRICE = {
  he: [
    /(ו?)השינוי היחיד (?:הוא|היה) המחיר/g,
    /(ו?)(?:שיניתי|שונה|השתנה) רק (?:את )?המחיר/g,
    /(ו?)רק המחיר (?:השתנה|שונה)/g,
  ],
  it: [
    /()l['’]unica (?:modifica|cosa cambiata|differenza) è il prezzo/gi,
    /()(?:ho cambiato|cambia|è cambiato) solo il prezzo/gi,
    /()solo il prezzo è cambiato/gi,
  ],
};
const ONLY_PRICE_SAID = { he: "$1המחיר עודכן", it: "il prezzo è aggiornato" };

/** Sentences of a line (kept with their own end mark). */
const sentences = (line: string) => line.match(/[^.!?]+[.!?]*\s*/g) ?? [line];

export function polishOwnerText(text: string, o: Polish): string {
  const L = o.locale;
  let t = oneStatusBlock(text);
  t = noIds(t, o.toolNames ?? []);
  const owner = o.ownerText ?? "";
  // A one-off price the owner gave here, and they did not ask about the business details: no profile advice.
  const oneOff = pricesIn(owner).length > 0 && !DETAILS[L].test(owner);
  const out: string[] = [];
  for (const raw of t.split("\n")) {
    if (HEADS.includes(raw.trim()) || /^\s*-\s/.test(raw)) {
      out.push(raw); // the status block and lists are the code's or the designer's facts: kept as written
      continue;
    }
    let line = raw;
    if (oneOff) line = line.replace(DETAIL_CLAUSE[L], "");
    if (o.moreThanPrice)
      for (const re of ONLY_PRICE[L])
        line = line.replace(re, ONLY_PRICE_SAID[L]);
    const kept = sentences(line)
      .map((s) => {
        // "the story was not made: I will try again" keeps what is true and drops the promise
        if (!RETRY[L].test(s)) return s;
        const m = s.match(/^(.*?)[:;,]\s+([^:;,]*)$/);
        return m && !RETRY[L].test(m[1]) && RETRY[L].test(m[2])
          ? `${m[1]}.${/\s$/.test(s) ? " " : ""}`
          : "";
      })
      .filter((s) => {
        if (!s) return false;
        if (
          oneOff &&
          DETAILS[L].test(s) &&
          (UPDATE[L].test(s) || /עדיין|ancora/i.test(s)) &&
          (PRICE_WORD[L].test(s) || /שם|lì|li\b/.test(s))
        )
          return false;
        if (
          oneOff &&
          UPDATE[L].test(s) &&
          /^\s*(?:כדאי לעדכן שם|conviene aggiornarlo lì|aggiornalo lì)/i.test(s)
        )
          return false;
        return true;
      });
    line = kept.join("").replace(/\s+$/, "");
    // a line left with only its bold label ("**חשוב לפני פרסום:**") goes too
    if (line.trim() !== raw.trim() && /^\s*\*\*[^*]+\*\*\s*$/.test(line)) line = "";
    if (raw.trim() && !line.trim()) continue;
    out.push(line);
  }
  return out
    .join("\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,;:!?])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
