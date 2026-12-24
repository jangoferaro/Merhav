/**
 * How a business that joins from now on gets colours and letters of its own.
 *
 * Asked for "a palette", a model gives every small business the same one: cream paper, a brown or a forest green, a
 * mustard detail, and a soft old-style serif. (Measured 2026-12-22: twelve designs for four businesses, twelve cream
 * papers.) So the colour sets here were put together by hand and the faces chosen by eye, and each business is offered
 * a short list of its own: drawn for it, without what the latest new businesses took. The designer decides within it.
 * Kept out on purpose, as the looks a machine falls back on: cream with a serif and a clay red, and near-black with one
 * glaring colour, vermilion or acid green (Anthropic's frontend-design skill lists them; so did our own measurement).
 */
import crypto from "node:crypto";
import { z } from "zod";
import { db } from "../db";
import { ConceptSchema, LAYOUTS, contrast, initialsOf, parseBrandKit, type Concept, type FontId, type Palette } from "../../shared/brandkit";

/**
 * A business that joined from this day on gets all this, and its first page laid out by our designer (siteDesign.ts).
 * Those from before keep what they have and the way it is made, until it is decided to offer it to them too.
 */
export const SINCE = Date.UTC(2026, 11, 22);
export const joinedSince = (ws: string) => ((db().prepare("SELECT created_at FROM workspaces WHERE id = ?").get(ws) as { created_at: number } | undefined)?.created_at ?? 0) >= SINCE;

/** primary (carries white letters), secondary, accent (bright, carries dark letters), ink, paper; and what the two together say. */
const SETS = {
  tomato: ["#D32718", "#8F1A10", "#FFD23F", "#1D0E0B", "#FFFFFF", "tomato red with butter yellow on white: appetite, noise, a street stall"],
  "cobalt-pink": ["#1B3FD1", "#12298A", "#FFB3D1", "#0C1233", "#F5F7FF", "cobalt blue with bubble-gum pink: fresh, young, a little cheeky"],
  "bottle-pink": ["#0E4A38", "#1C6B53", "#FFA9BE", "#0B1F18", "#F4FAF7", "bottle green with pink: gardens, flowers, sweets, an old shop front repainted"],
  "black-lemon": ["#17171A", "#4A4A52", "#F5E62B", "#111113", "#FFFFFF", "black with lemon yellow on white: direct, fast, sure of itself"],
  "aubergine-mint": ["#4A1B52", "#7A3D84", "#9FEBC9", "#1E0B22", "#FAF7FB", "aubergine with mint: evening, care, something out of the ordinary"],
  "lagoon-shell": ["#00606E", "#0A8593", "#FFBFA3", "#06252A", "#F1FAFB", "deep lagoon with shell pink: sea, water, skin, calm"],
  "cherry-ice": ["#A80F30", "#6E0A20", "#A3D8F7", "#26060E", "#F5FBFE", "cherry red with ice blue: cold and sweet, clean, sharp"],
  "night-orange": ["#1D2B64", "#34479A", "#FF7A1F", "#0D1430", "#F5F6FB", "night blue with orange: a lit window at night, energy, movement"],
  "burgundy-coral": ["#74122F", "#A02A4B", "#FF9279", "#28060F", "#FFF6F5", "burgundy with coral: wine, lipstick, a long dinner"],
  "petrol-butter": ["#11495C", "#23718B", "#FFDB70", "#0A2029", "#F6FAFB", "petrol blue with butter yellow: steady and sunny, a kitchen in the morning"],
  "grass-sky": ["#1B7A35", "#0F5323", "#9BD0FF", "#0B2412", "#FFFFFF", "grass green with sky blue on white: outdoors, sport, play"],
  "magenta-sun": ["#B80F66", "#7C0A45", "#FFE04D", "#2A0618", "#FFF8FC", "magenta with sun yellow: a party, fruit, dancing, a loud market"],
  "chocolate-pistachio": ["#4B2417", "#7A4330", "#C5E892", "#21100A", "#F8FBF3", "dark chocolate with pistachio: pastry, coffee, wood and leaves"],
  "denim-red": ["#264A86", "#4470B8", "#FF5C4D", "#0E1B33", "#F4F7FC", "denim blue with signal red: work clothes, tools, honest labour"],
  "olive-lilac": ["#4B571C", "#707E35", "#D0BAFF", "#1B200A", "#FAF9FF", "olive green with lilac: herbs, soap, hills in spring"],
  "teal-tangerine": ["#00695B", "#0E8C7B", "#FFA640", "#05231F", "#F2FAF8", "sea green with tangerine: travel, fruit, good humour"],
  "graphite-salmon": ["#2B3035", "#565E66", "#FFA593", "#131619", "#F4F5F6", "graphite with salmon: machines and metal, in a workshop whose door is open at dusk"],
  "royal-lemon": ["#0A3FB0", "#3567D6", "#FFEB3B", "#08183F", "#FFFFFF", "royal blue with lemon on white: certainty, order, a school yard"],
  "red-pink": ["#C20E2C", "#860A1F", "#FFBFD0", "#230509", "#FFFFFF", "red with pale pink on white: love, beauty, sweets, confidence"],
  "navy-mint": ["#12274D", "#2C4A82", "#85E0C0", "#0A1529", "#F4FAF8", "navy with mint: clean and orderly without being cold"],
  "walnut-sky": ["#5B3413", "#8A5527", "#9FD5F2", "#241305", "#F6FBFE", "walnut brown with sky blue: wood, leather, open air"],
  "plum-apricot": ["#5E2350", "#8D4379", "#FFBE85", "#230B1D", "#FCF8FB", "plum with apricot: jam, velvet, music, evening light"],
  "forest-apricot": ["#12402B", "#24694A", "#FFB57D", "#0A1F15", "#F6FBF2", "forest green with apricot: orchards, plants, bicycles, the hour before evening"],
  "raspberry-mint": ["#B02A4C", "#7F1F38", "#A9E3C6", "#2A0A12", "#FAFBFA", "raspberry with pale mint: ice cream, skin, spring"],
  "steel-yellow": ["#33556B", "#5480A0", "#FFD84A", "#12202A", "#F4F8FA", "steel blue with yellow: building sites, roofs, boats, things that hold"],
  "black-sky": ["#1A1A1C", "#47474C", "#8CCBFF", "#121214", "#FFFFFF", "black with clear sky blue on white: print, ice, denim, a razor"],
  "flag-pink": ["#00703C", "#00512B", "#FFB7D5", "#05230F", "#FFFFFF", "flag green with candy pink on white: bold and cheerful"],
  "sea-blush": ["#0B6C9E", "#084F76", "#FFC0D2", "#07202F", "#F4FAFD", "sea blue with blush pink: swimming, soap, babies, clear air"],
  "ember-ice": ["#C2410C", "#8A2D08", "#AEDCFF", "#24100A", "#F7FBFE", "burnt orange with ice blue: fire and water, ovens, ceramics"],
} as const satisfies Record<string, readonly [string, string, string, string, string, string]>;
export type ColourSet = keyof typeof SETS;
export const COLOUR_SETS = Object.keys(SETS) as ColourSet[];
export const paletteOfSet = (id: ColourSet): Palette => {
  const [primary, secondary, accent, ink, paper] = SETS[id];
  return { primary, secondary, accent, ink, paper };
};

/** Faces for a name and for headlines: the weight they look right in, and where such letters are at home. */
export const FACES: Record<"he" | "it", Partial<Record<FontId, [number, string]>>> = {
  he: {
    rubik: [800, "strong, softly squared: modern, energetic, sure of itself"],
    heebo: [900, "plain and very heavy: direct, no ornament"],
    "secular-one": [400, "solid street-sign letters: garages, kiosks, trades, schools"],
    "suez-one": [400, "heavy print letters: food, crafts, places with history"],
    karantina: [700, "tall and tight, a poster on a wall: bars, music, barbers, gyms"],
    noot: [400, "fat geometric letters of the sixties: ice cream, kiosks, design, vintage"],
    carmelit: [700, "rounded letters of a station sign: transport, clinics, offices, laundries"],
    shuneet: [800, "bouncy and uneven: children, street food, parties"],
    asakim: [400, "wide squared shop-front letters: hardware, builders, car parts"],
    "frank-ruhl-libre": [800, "the Hebrew book letter, heavy: law, teaching, publishing, trust"],
    "noto-serif-hebrew": [800, "a newspaper headline: advisers, wine, culture"],
    "david-libre": [700, "warm and quiet: therapists, teachers, writers"],
    "bona-nova": [700, "elegant pen letters: jewellers, restaurants, weddings"],
    "romm-vilna": [700, "an old printing house: Judaica, antiques, bookbinding, carpentry"],
    bellefair: [400, "very thin and classical: high-end beauty, perfume, brides"],
    fredoka: [600, "round as a balloon: children, pets, toys"],
    "playpen-sans-hebrew": [700, "a felt pen: nurseries, home cooking, tutoring"],
    "gveret-levin": [400, "one person's handwriting: ceramics, flowers, home kitchens"],
    "miriam-libre": [700, "drawn with a ruler: architects, engineers, photographers"],
    "ibm-plex-sans-hebrew": [700, "technical and exact: computers, electricity, laboratories"],
    handjet: [700, "a dotted display board: electronics, games, music"],
  },
  it: {
    anton: [400, "tall, tight, loud: a poster on a wall"],
    "bebas-neue": [400, "tall narrow capitals: workshops, gyms, bars"],
    staatliches: [400, "sturdy poster capitals: studios, printers, breweries"],
    "barlow-condensed": [700, "motorway signs: movers, mechanics, transport, trades"],
    "big-shoulders-display": [800, "narrow industrial letters: metal, building, sport"],
    "archivo-black": [400, "plain and very heavy: direct, no ornament"],
    epilogue: [800, "a clean grotesque with quirks: consultants, studios, shops of today"],
    "bricolage-grotesque": [800, "slightly odd, as if drawn by hand: makers, concept shops, creative people"],
    syne: [800, "very wide and arty: galleries, fashion, photographers, architects"],
    unbounded: [700, "wide and round: technology, sport, young brands"],
    gabarito: [800, "round and friendly: courses, families, services for the home"],
    "lilita-one": [400, "fat and cheerful: street food, parties, children"],
    shrikhand: [400, "fat slanted letters of the seventies: gelato, pizza, music, the seaside"],
    caprasimo: [400, "soft and swollen: bakeries, cafés, pets"],
    calistoga: [400, "warm old shop lettering: diners, barbers, grocers"],
    sansita: [800, "lively packaging letters: food products, delis, markets"],
    "alfa-slab-one": [400, "wood type with square feet: butchers, burgers, hardware"],
    "suez-one": [400, "heavy, calm print letters: food, crafts, places with history"],
    "young-serif": [400, "heavy old-style book letters: bread, fresh pasta, wine, carpentry"],
    vollkorn: [800, "sturdy and honest: farms, bookshops, schools"],
    "dm-serif-display": [400, "high contrast, classic: restaurants, notaries, florists"],
    "abril-fatface": [400, "an old newspaper headline: cocktail bars, events, fashion"],
    "bodoni-moda": [700, "Bodoni, sharp and Italian: tailors, jewellers, ateliers"],
    gloock: [400, "tense display serif: wine bars, restaurants, interiors"],
    "yeseva-one": [400, "round and feminine: beauty, flowers, pastry"],
    marcellus: [400, "letters cut in stone, light: spas, therapists, villas"],
    italiana: [400, "very thin and tall: high-end beauty, weddings, jewellery"],
    limelight: [400, "art deco: cinema, theatre, dance, vintage"],
    fredoka: [600, "round as a balloon: children, pets, toys"],
    "playpen-sans-hebrew": [700, "a felt pen: nurseries, tutoring, homemade things"],
  },
};
/** Calm faces for text; the first is used when the choice is not one of them. */
export const TEXT_FACES: Record<"he" | "it", FontId[]> = {
  he: ["assistant", "heebo", "rubik", "ibm-plex-sans-hebrew", "noto-sans-hebrew", "alef", "miriam-libre", "frank-ruhl-libre", "david-libre", "noto-serif-hebrew"],
  it: ["familjen-grotesk", "dm-sans", "manrope", "epilogue", "ibm-plex-sans-hebrew", "vollkorn", "libertinus-serif"],
};

/** A colour the owner may have named as theirs, and the sets it leads: those are always on the list. */
const NAMED: [RegExp, ColourSet[]][] = [
  [/אדו(?:ם|מה)|\bross[oa]\b/i, ["tomato", "red-pink", "cherry-ice"]],
  [/ורו(?:ד|דה)|פוקסיה|\brosa\b|fucsia/i, ["magenta-sun", "raspberry-mint", "cobalt-pink"]],
  [/כחו(?:ל|לה)|\bblu\b/i, ["royal-lemon", "denim-red", "navy-mint"]],
  [/תכלת|\bazzurr[oa]\b|\bceleste\b/i, ["sea-blush", "grass-sky", "walnut-sky"]],
  [/טורקיז|\bturchese\b/i, ["lagoon-shell", "teal-tangerine"]],
  [/ירו(?:ק|קה)|\bverde\b/i, ["grass-sky", "forest-apricot", "bottle-pink"]],
  [/סגו(?:ל|לה)|לילך|\bviola\b|\blilla\b/i, ["aubergine-mint", "plum-apricot", "olive-lilac"]],
  [/כתו(?:ם|מה)|\barancion[ei]\b/i, ["ember-ice", "night-orange", "teal-tangerine"]],
  [/צהו(?:ב|בה)|\bgiall[oa]\b/i, ["black-lemon", "royal-lemon", "petrol-butter"]],
  [/שחו(?:ר|רה)|\bner[oa]\b/i, ["black-sky", "black-lemon", "graphite-salmon"]],
  [/בורדו|\bbordeaux\b/i, ["burgundy-coral", "cherry-ice"]],
  [/צבע[^.]{0,12} חום|\bmarrone\b/i, ["walnut-sky", "chocolate-pistachio"]],
];

export type Offer = { sets: ColourSet[]; faces: FontId[] };
/**
 * This business's own short list: different from its neighbours', without what the newest ones wear. Asked for more
 * ideas (`before`: the designs it was shown), it is drawn again without those.
 */
export function offerFor(ws: string, m: "he" | "it", of: { about?: string; before?: Concept[] } = {}): Offer {
  const before = of.before ?? [];
  const near = (db().prepare("SELECT brand_kit FROM workspaces WHERE id != ? AND created_at >= ? AND brand_kit != '{}' ORDER BY created_at DESC LIMIT 14").all(ws, SINCE) as { brand_kit: string }[]).map((r) => parseBrandKit(r.brand_kit));
  const worn = new Set(near.map((k) => k.palette?.primary.toUpperCase()));
  const letters = new Set<string>(near.slice(0, 6).map((k) => k.font));
  for (const c of before) {
    worn.add(c.palette.primary.toUpperCase());
    letters.add(c.font);
  }
  const round = before.map((c) => c.font).join("+");
  const at = (id: string) => crypto.createHash("sha256").update(`${ws}:${round}:${id}`).digest("hex");
  const draw = <T extends string>(ids: T[], n: number) => ids.map((id) => [at(id), id] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, n).map((x) => x[1]);
  const named = NAMED.filter(([word]) => word.test(of.about ?? "")).flatMap(([, ids]) => ids);
  return {
    sets: [...new Set([...named, ...draw(COLOUR_SETS.filter((id) => !worn.has(SETS[id][0])), 9)])].slice(0, 12),
    faces: draw((Object.keys(FACES[m]) as FontId[]).filter((id) => !letters.has(id)), 13),
  };
}

export const OwnDesign = z.object({
  names: z.array(z.string()).describe("1-3 short names for the logo: the business's real name first, shortened only if long. Never invent a new brand name."),
  taglines: z.array(z.string()).describe("3 short taglines, 2-5 words, concrete and plain, in the business's language, only from what is known about it. No clichés, no 'excellence', no 'passion', no 'the best'."),
  concepts: z
    .array(
      z.object({
        title: z.string().describe("2-3 words naming the direction, in the business's language"),
        why: z.string().describe("ONE plain sentence, max 20 words, in the business's language, that teaches what this design tells customers and why it fits this business. Addressed in plural in Hebrew, with tu in Italian. No jargon, no flattery."),
        colours: z.string().describe("id of a colour set from the list"),
        face: z.string().describe("id of the face for the name, from the list"),
        text: z.string().describe("id of the face for text, from the list"),
        layout: z.enum(LAYOUTS),
        tagline: z.string().describe("the tagline for this design, or empty"),
      })
    )
    .describe("exactly 3 designs, genuinely different from each other: three colour sets, three faces, different layouts. Best first."),
});

export const ownSystem = (m: "he" | "it", offer: Offer, family: (id: FontId) => string) => `You are the identity designer of small businesses${m === "he" ? " in Israel. Write in Hebrew" : " in Italy. Write in Italian"}. You decide; the owner only picks.

- A logo identifies, it does not explain: simple, distinctive, readable at 16px, in one colour and reversed. Start from type: the name set well in the right letters is most of the logo.
- This business stands in a street full of small businesses, and its colours and letters have to be its own: true of its work, its material, its hour of the day or its place, and not what its trade usually wears. If the owner named a colour of theirs, take the set closest to it.
- Colours: each design takes one of the sets below, by id. They were put together by hand and are offered to this business only.
- Letters: each design takes one of the faces below for the name, by id, and one calm face for text. A long name (over 14 letters) wants plainer or narrower letters; a short one can be expressive.
- Layouts: wordmark = the name alone; dot = the name with a full stop in the bright colour (modern); monogram = initial in a circle + name (good for profile pictures); stacked = initial above the name; line = the name over a fine rule with the tagline (crafts); badge = the name in a frame (trades, food).

Colour sets:
${offer.sets.map((id) => `- ${id}: ${SETS[id][5]}`).join("\n")}

Faces for the name:
${offer.faces.map((id) => `- ${id} (${family(id)}): ${FACES[m][id]![1]}`).join("\n")}

Faces for text: ${TEXT_FACES[m].map((id) => `${id} (${family(id)})`).join(", ")}`;

/** The designs as they can be used: what is not on the list is replaced from it, and no two share colours or letters. */
export function ownConcepts(raw: z.infer<typeof OwnDesign>["concepts"], offer: Offer, m: "he" | "it", name: string): Concept[] {
  const sets = [...offer.sets], faces = [...offer.faces];
  const take = <T extends string>(from: T[], want: string) => from.splice(Math.max(0, from.indexOf(want as T)), 1)[0];
  return raw.slice(0, 3).flatMap((c) => {
    const set = take(sets, c.colours), font = take(faces, c.face);
    if (!set || !font) return [];
    const palette = paletteOfSet(set);
    let layout = c.layout;
    if ((layout === "monogram" || layout === "stacked") && !initialsOf(name)) layout = "wordmark";
    // The full stop is drawn in the bright colour: on paper it has to be seen.
    if (layout === "dot" && contrast(palette.accent, palette.paper) < 1.5) layout = "wordmark";
    return [ConceptSchema.parse({ title: c.title.slice(0, 40), why: c.why.slice(0, 220), font, weight: FACES[m][font]![0], bodyFont: TEXT_FACES[m].includes(c.text as FontId) ? c.text : TEXT_FACES[m][0], layout, palette, tagline: c.tagline.slice(0, 60) })];
  });
}
