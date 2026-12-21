/**
 * 7D.11: independent text blocks that sit too close to each other.
 *
 * The 7D.10 Harsit fix moved the call to action 30 px and left 5 px between it and the brand name (25 px before).
 * Nothing measured it: the overlap check only fires when ink touches. Here the gap between two text blocks is
 * measured on their ink and compared with what the blocks need, by:
 *   - type size: the gap is read against the smaller of the two sizes (a 34 px line next to 40 px type);
 *   - role: two parts of one message (a headline and its subline) may sit closer than two separate units
 *     (the brand, a price, a phone number, the call to action): those must read as separate things;
 *   - the size the ad is seen at: in a phone feed a 1080 px canvas is about 390 CSS px wide, so a gap under
 *     ~4 CSS px reads as touching whatever the type size.
 * Intended tight typography is not a fault: text layers the designer declared as one unit (intent.lockups)
 * and the runs of one text layer are never measured against each other. Overlaps are the overlap check's.
 */
export type SpacingBox = { x0: number; x1: number; y0: number; y1: number };
export type TextBlock = { id: string; text: string; size: number; ink: SpacingBox };
export type SpacingRole = "brand" | "info" | "message";
export type SpacingFinding = { a: string; b: string; gap: number; need: number; touching: number; axis: "vertical" | "horizontal"; roles: [SpacingRole, SpacingRole]; detail: string; severity: "block" | "warn" };

/** A phone feed shows the canvas about this many CSS px wide. */
export const FEED_CSS_WIDTH = 390;
/** Under this many CSS px at feed size, two blocks read as touching. */
export const TOUCH_CSS = 4;
/** Gap needed, as a share of the smaller type size: parts of one message, and separate units. */
export const ROLE_GAP = { message: 0.3, separate: 0.5 } as const;

const INFO = /\d|₪|€|\$|%|@|www\.|https?:/i;
const BRANDISH = /brand|logo|wordmark|marchio|מותג/i;
/** Layers named as a separate unit (a call to action, a price, a contact line). */
const UNIT = /cta|button|action|price|prezzo|phone|contact|contatt|מחיר/i;
const norm = (s: string) => s.replace(/[\s"'״׳.,·:!?־–-]+/g, "").toLocaleLowerCase();

export function roleOf(b: TextBlock, brandName?: string): SpacingRole {
  if (brandName && norm(brandName) && (norm(b.text) === norm(brandName) || (norm(b.text).includes(norm(brandName)) && b.text.trim().split(/\s+/).length <= 3))) return "brand";
  if (BRANDISH.test(b.id)) return "brand";
  if (INFO.test(b.text) || UNIT.test(b.id)) return "info";
  return "message";
}

/**
 * Pairs of text blocks that are closer than they need to be.
 * canvasW: the canvas width in the same pixels as the boxes. lockups: groups of block ids meant to sit tight.
 */
export function textSpacing(blocks: TextBlock[], opts: { canvasW: number; brandName?: string; lockups?: string[][] }): SpacingFinding[] {
  const out: SpacingFinding[] = [];
  const touching = (TOUCH_CSS * opts.canvasW) / FEED_CSS_WIDTH;
  const together = (a: string, b: string) => (opts.lockups ?? []).some((g) => g.includes(a) && g.includes(b));
  const live = blocks.filter((b) => b.text.trim() && b.ink.x1 > b.ink.x0 && b.ink.y1 > b.ink.y0);
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i], b = live[j];
      if (a.id === b.id || together(a.id, b.id)) continue;
      const xo = Math.min(a.ink.x1, b.ink.x1) - Math.max(a.ink.x0, b.ink.x0);
      const yo = Math.min(a.ink.y1, b.ink.y1) - Math.max(a.ink.y0, b.ink.y0);
      if (xo > 0 && yo > 0) continue; // ink on ink: the overlap check's
      let gap: number, axis: SpacingFinding["axis"];
      if (xo > 0) [gap, axis] = [-yo, "vertical"];
      else if (yo > 0) [gap, axis] = [-xo, "horizontal"];
      else continue; // diagonal neighbours: not read as one line or one column
      const roles: [SpacingRole, SpacingRole] = [roleOf(a, opts.brandName), roleOf(b, opts.brandName)];
      const separate = roles[0] !== "message" || roles[1] !== "message";
      const need = Math.max((separate ? ROLE_GAP.separate : ROLE_GAP.message) * Math.min(a.size, b.size), touching);
      if (gap >= need) continue;
      const cssGap = (gap * FEED_CSS_WIDTH) / opts.canvasW;
      out.push({
        a: a.id,
        b: b.id,
        gap: Math.round(gap),
        need: Math.round(need),
        touching: Math.round(touching),
        axis,
        roles,
        severity: gap < touching ? "block" : "warn",
        detail: `"${a.text.slice(0, 24)}" (${roles[0]}) and "${b.text.slice(0, 24)}" (${roles[1]}) are ${Math.round(gap)}px apart ${axis === "vertical" ? "one above the other" : "side by side"}; ${separate ? "separate units" : "parts of one message"} at ${Math.round(Math.min(a.size, b.size))}px type need ${Math.round(need)}px${gap < touching ? ` (about ${cssGap.toFixed(1)} CSS px in a phone feed: reads as touching)` : ""}. If they are meant as one unit, declare them in intent.lockups`,
      });
    }
  return out;
}
