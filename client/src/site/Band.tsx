import { useId, type ReactNode } from "react";
import { contrast, luminance, mix } from "@shared/brandkit";
import type { SiteBand } from "@shared/site";
import { cn } from "../components/ui";

/**
 * A band drawn from the business's own world, in its own colours: piano keys for a piano teacher, the stripes of a
 * barber's pole, the cut edge of fresh pasta. Our designer picks it (or none). Every one is drawn here, as geometry:
 * no clip art, no picture to load. It is 120 high and runs across the page; a wider screen simply shows more of it.
 */
export type BandColours = { field: string; spot: string; ink: string; paper: string; below: string };
type Drawing = { w: number; bg: string; tile: ReactNode; over?: ReactNode; turn?: string };

/** Those that hang from above belong at the top of a page; the rest run where its opening ends. */
export const HANGS = new Set<SiteBand>(["awning", "bunting", "comb", "keys"]);

/** Those that go on in the colour above them: what stands on the opening's edge would hang in the air over them. */
export const FLOWS = new Set<SiteBand>(["scallops", "arches", "suns", "peaks", "fence"]);

const row = (n: number, f: (i: number) => ReactNode) => Array.from({ length: n }, (_, i) => f(i));

/** `glow`: the business's colour that is seen on its darkest one. */
const DRAW: Record<Exclude<SiteBand, "none">, (c: BandColours & { above: string; glow: string }) => Drawing> = {
  // Eight white keys to an octave's seven, the black ones in twos and threes, and one chord being held.
  keys: ({ ink, spot }) => {
    const white = "#FFFFFF";
    const blacks = (x: number) => [1, 2, 4, 5, 6].map((k) => <rect key={k} x={x + k * 56 - 17} y={-6} width={34} height={80} rx={4} fill={ink} />);
    return {
      w: 392,
      bg: white,
      tile: <>{row(7, (i) => <rect key={i} x={i * 56 + 1.25} y={-8} width={53.5} height={122} rx={5} fill={white} stroke={ink} strokeWidth={2.5} />)}{blacks(0)}</>,
      over: <>{[0, 2, 4].map((k) => <rect key={k} x={1960 + k * 56 + 1.25} y={-8} width={53.5} height={122} rx={5} fill={spot} stroke={ink} strokeWidth={2.5} />)}{blacks(1960)}</>,
    };
  },
  bars: ({ ink, glow, paper }) => {
    const hs = [26, 48, 74, 40, 92, 60, 30, 70, 100, 54, 34, 82, 46, 64, 24, 58, 88, 42, 68, 36];
    return { w: 480, bg: ink, tile: row(20, (i) => <rect key={i} x={i * 24 + 5} y={60 - hs[i] / 2} width={14} height={hs[i]} rx={7} fill={i % 5 === 3 ? paper : glow} />) };
  },
  pole: ({ field, spot, paper, ink, above }) => {
    const s = [spot, paper, above === field ? ink : field, paper];
    return { w: 192, bg: paper, turn: "skewX(-32)", tile: row(4, (i) => <rect key={i} x={i * 48} y={0} width={48.5} height={120} fill={s[i]} />) };
  },
  comb: ({ spot, above }) => ({ w: 26, bg: above, tile: <><rect x={0} y={0} width={26.5} height={34} fill={spot} /><rect x={5} y={20} width={14} height={88} rx={7} fill={spot} /></> }),
  awning: ({ spot, paper, ink, above }) => {
    const b = above === paper ? ink : paper;
    return { w: 144, bg: above, tile: row(2, (i) => <path key={i} d={`M${i * 72} 0H${i * 72 + 72}V74A36 36 0 0 1 ${i * 72} 74Z`} fill={i ? b : spot} />) };
  },
  // Dough is light, whatever the colours: the lighter of the two is the ribbon, on the first ground it shows on.
  pasta: ({ field, spot, below, ink }) => {
    const [dough, other] = luminance(field) > luminance(spot) ? [field, spot] : [spot, field];
    return {
      w: 36,
      bg: [below, other].find((x) => contrast(x, dough) >= 1.8) ?? ink,
      tile: <><path d="M0 26 Q9 8 18 26 T36 26 V94 Q27 112 18 94 T0 94Z" fill={dough} /><path d="M0 44 Q9 34 18 44 T36 44 M0 76 Q9 86 18 76 T36 76" fill="none" stroke={mix(dough, ink, 0.22)} strokeWidth={3} /></>,
    };
  },
  scallops: ({ field, spot, below }) => ({
    w: 104,
    bg: below,
    tile: <>{[[58, spot, 0], [30, mix(field, spot, 0.5), 52], [2, field, 0]].map(([y, c, x]) => [-104, 0, 104].map((dx) => <circle key={`${y}${dx}`} cx={52 + Number(x) + dx} cy={Number(y)} r={54} fill={c as string} />))}</>,
  }),
  waves: ({ field, spot, below }) => ({
    w: 200,
    bg: below,
    tile: [18, 48, 78, 108].map((y, i) => <path key={y} d={`M-50 ${y} q50 -26 100 0 t100 0 t100 0`} fill="none" stroke={i % 2 ? spot : field} strokeWidth={15} />),
  }),
  cloth: ({ field, paper }) => {
    const t = mix(paper, field, 0.5);
    return { w: 80, bg: paper, tile: <><rect x={0} y={0} width={40} height={120} fill={t} />{[0, 80].map((y) => <rect key={y} x={0} y={y} width={80} height={40} fill={t} />)}{[0, 80].map((y) => <rect key={y} x={0} y={y} width={40} height={40} fill={field} />)}</> };
  },
  tiles: ({ field, spot, paper }) => {
    const corner = ["M0 0H60A60 60 0 0 1 0 60Z", "M60 0V60A60 60 0 0 1 0 0Z", "M60 60H0A60 60 0 0 1 60 0Z", "M0 60V0A60 60 0 0 1 60 60Z"];
    return { w: 240, bg: paper, tile: row(8, (i) => <path key={i} transform={`translate(${(i % 4) * 60} ${i < 4 ? 0 : 60})`} d={corner[[2, 3, 0, 1, 1, 0, 3, 2][i]]} fill={i % 3 === 1 ? spot : field} />) };
  },
  suns: ({ field, spot, below, above }) => {
    const rays = above === field ? below : field;
    return { w: 280, bg: above === field ? field : below, tile: <>{row(7, (i) => { const a = Math.PI * (1 - (i + 1) / 8), c = Math.cos(a), s = Math.sin(a); return <line key={i} x1={140 + c * 66} y1={122 - s * 66} x2={140 + c * 104} y2={122 - s * 104} stroke={rays} strokeWidth={9} strokeLinecap="round" />; })}<circle cx={140} cy={122} r={50} fill={spot} /></> };
  },
  stitch: ({ spot, ink }) => ({
    w: 48,
    bg: spot,
    tile: <>{[26, 94].map((y) => <line key={y} x1={7} x2={35} y1={y} y2={y} stroke={ink} strokeWidth={6} strokeLinecap="round" />)}<path d="M9 48 33 72M33 48 9 72" stroke={ink} strokeWidth={6} strokeLinecap="round" /></>,
  }),
  ruler: ({ spot, ink }) => ({
    w: 220,
    bg: spot,
    tile: row(10, (i) => <line key={i} x1={i * 22 + 11} x2={i * 22 + 11} y1={0} y2={i === 0 ? 78 : i === 5 ? 58 : 36} stroke={ink} strokeWidth={4} />),
  }),
  leaves: ({ field, spot, paper }) => {
    const bg = mix(paper, field, 0.12);
    const leaf = "M0 0C8 -30 40 -52 74 -52C74 -18 52 14 20 18C10 19 3 12 0 0Z";
    return { w: 184, bg, tile: <>{[[10, 86, 0, field], [102, 34, 180, spot]].map(([x, y, r, c]) => <g key={x as number} transform={`translate(${x} ${y})${r ? " scale(1 -1)" : ""}`}><path d={leaf} fill={c as string} /><path d="M8 8C24 -8 40 -24 60 -40" stroke={bg} strokeWidth={4} fill="none" strokeLinecap="round" /></g>)}</> };
  },
  bricks: ({ field, spot, below }) => ({
    w: 336,
    bg: below,
    tile: row(3, (r) => row(4, (i) => <rect key={`${r}${i}`} x={i * 112 - (r % 2 ? 56 : 0) + 4} y={r * 40 + 4} width={104} height={32} rx={2} fill={`${r}${i}` === "11" || `${r}${i}` === "22" ? spot : field} />)),
  }),
  road: ({ ink, glow, paper }) => ({
    w: 210,
    bg: ink,
    tile: <><rect x={0} y={14} width={210} height={5} fill={paper} /><rect x={0} y={101} width={210} height={5} fill={paper} /><rect x={35} y={53} width={140} height={14} fill={glow} /></>,
  }),
  bubbles: ({ field, spot, below }) => ({
    w: 460,
    bg: below,
    tile: [[40, 74, 34, 0], [104, 34, 18, 1], [140, 88, 12, 0], [196, 58, 42, 1], [262, 22, 12, 0], [286, 88, 24, 0], [340, 44, 26, 2], [388, 98, 12, 1], [418, 34, 20, 0]].map(([x, y, r, k]) => (k === 2 ? <circle key={x} cx={x} cy={y} r={r - 4} fill="none" stroke={field} strokeWidth={8} /> : <circle key={x} cx={x} cy={y} r={r} fill={k ? spot : field} />)),
  }),
  arches: ({ field, below }) => ({ w: 132, bg: field, tile: <path d="M18 121V66A48 48 0 0 1 114 66V121Z" fill={below} /> }),
  bunting: ({ spot, paper, ink, above }) => {
    const b = above === paper ? ink : paper;
    return { w: 192, bg: above, tile: <>{row(2, (i) => <path key={i} d={`M${i * 96 + 8} 14H${i * 96 + 88}L${i * 96 + 48} 104Z`} fill={i ? b : spot} />)}<rect x={0} y={10} width={192} height={6} fill={b} /></> };
  },
  windows: ({ ink, glow, paper }) => {
    const dark = mix(ink, paper, 0.12);
    return { w: 384, bg: ink, tile: row(16, (i) => <rect key={i} x={(i % 8) * 48 + 9} y={i < 8 ? 14 : 66} width={30} height={40} fill={[1, 4, 6, 8, 11, 12].includes(i) ? glow : dark} />) };
  },
  film: ({ ink, paper, field, spot }) => ({
    w: 240,
    bg: ink,
    tile: <>{row(8, (i) => [8, 98].map((y) => <rect key={`${i}${y}`} x={i * 30 + 7} y={y} width={16} height={14} rx={3} fill={paper} />))}<rect x={6} y={30} width={108} height={60} rx={3} fill={field} /><rect x={126} y={30} width={108} height={60} rx={3} fill={spot} /></>,
  }),
  spines: ({ field, spot, ink, paper }) => {
    const books: [number, number, string][] = [[34, 96, field], [22, 82, spot], [44, 104, ink], [26, 90, field], [18, 74, spot], [38, 100, field], [30, 86, ink], [24, 106, spot], [40, 92, field], [20, 80, ink], [34, 98, spot]];
    let x = 0;
    const tile = books.map(([w, h, c], i) => { const at = x; x += w + 3; return <g key={i}><rect x={at} y={120 - h} width={w} height={h} fill={c} /><rect x={at} y={120 - h + 14} width={w} height={5} fill={mix(c, paper, 0.55)} /></g>; });
    return { w: x, bg: mix(paper, field, 0.12), tile };
  },
  peaks: ({ field, spot, below, above }) => ({ w: 320, bg: above === field ? field : mix(below, field, 0.14), tile: <><path d="M-20 121 80 26 180 121Z M140 121 262 10 384 121Z M-180 121 -58 10 64 121Z" fill={spot} /><path d="M60 121 160 48 260 121Z M-100 121 0 66 80 121Z M220 121 320 66 420 121Z" fill={above === field ? below : field} /></> }),
  fence: ({ field, below, spot, above }) => {
    const wood = above === field ? below : field;
    return { w: 60, bg: above === field ? field : below, tile: <><rect x={0} y={70} width={60} height={12} fill={spot} /><path d="M12 121V38L30 16 48 38V121Z" fill={wood} /></> };
  },
  herringbone: ({ field, spot, paper }) => {
    const light = mix(field, paper, 0.72);
    return { w: 120, bg: field, tile: row(6, (i) => <g key={i}><path d={`M0 ${i * 40 - 60}L60 ${i * 40}V${i * 40 + 20}L0 ${i * 40 - 40}Z`} fill={i % 3 ? light : spot} /><path d={`M120 ${i * 40 - 60}L60 ${i * 40}V${i * 40 + 20}L120 ${i * 40 - 40}Z`} fill={i % 3 === 1 ? spot : light} /></g>) };
  },
};

/** `above`: the surface it hangs from or runs under; `below` (in colours): the one that follows it. */
export function Band({ kind, colours, above, className }: { kind: SiteBand; colours: BandColours; above: string; className?: string }) {
  const id = `b${useId().replace(/[^\w-]/g, "")}`;
  if (kind === "none") return null;
  const spot = colours.spot === colours.paper ? colours.ink : colours.spot;
  const glow = [spot, colours.field, colours.paper].find((x) => contrast(x, colours.ink) >= 3) ?? colours.paper;
  const d = DRAW[kind]({ ...colours, spot, above, glow });
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 4000 120" preserveAspectRatio="xMidYMid slice" className={cn("block h-[clamp(3.5rem,7.5vw,7rem)] w-full", className)} data-band={kind}>
      <defs>
        <pattern id={id} width={d.w} height={120} patternUnits="userSpaceOnUse" patternTransform={d.turn}>{d.tile}</pattern>
      </defs>
      <rect width={4000} height={120} fill={d.bg} />
      <rect width={4000} height={120} fill={`url(#${id})`} />
      {d.over}
    </svg>
  );
}
