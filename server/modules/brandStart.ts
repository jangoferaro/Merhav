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

/**
 * primary (carries white letters), spark, accent (bright, carries dark letters), ink, paper; and the one real thing they come from.
 * Each is a world, not a pair: one deep colour that owns it, one bright that lives beside it, a spark for the smallest detail,
 * and a paper that is a colour itself. (Measured 2026-12-24: all 29 papers were a shade of white, and the second colour only
 * the first one again, darker or lighter; that is what made different businesses look alike.)
 * The last twelve are pairs of equals, warm against cool, after the taste of the owner of the product (taste.ts, 25 Dec 2026).
 */
const SETS = {
  tomato: ["#C9200F", "#0F6B45", "#FFC629", "#1D0E0B", "#FFE4DC", "a crate of tomatoes at the market: red skin, a green stalk, the yellow price card"],
  "cobalt-pink": ["#1B3FD1", "#FF5A36", "#FFB0D4", "#0C1233", "#FFE3EF", "bubble gum on a cobalt counter, one orange wrapper: fresh, young, a little cheeky"],
  "bottle-pink": ["#0E4A38", "#E8386D", "#FF9DB8", "#0B1F18", "#D6F5E1", "peonies against an old bottle-green shop front: gardens, flowers, sweets"],
  "black-lemon": ["#17171A", "#2F8F56", "#F7E31B", "#111113", "#FFF9BF", "a cut lemon on black slate, with its leaf: direct, fast, sure of itself"],
  "aubergine-mint": ["#4A1B52", "#FF7A59", "#9FEBC9", "#1E0B22", "#DDF9EC", "aubergine and fresh mint by firelight: evening, care, something out of the ordinary"],
  "lagoon-shell": ["#00606E", "#FF6B4A", "#FFB899", "#06252A", "#D6F5F6", "a lagoon with the pink inside of a shell and one coral: sea, skin, calm"],
  "cherry-ice": ["#A80F30", "#2F7BC0", "#8FD3FF", "#26060E", "#DDF2FF", "cherries on crushed ice: cold and sweet, clean, sharp"],
  "night-orange": ["#1D2B64", "#FFD23F", "#FF7A1F", "#0D1430", "#E4E9FF", "a lit window in a blue night: energy, movement, someone still at work"],
  "burgundy-coral": ["#74122F", "#F0A929", "#FF8A70", "#28060F", "#FFE4DE", "red wine, a coral lipstick, a candle: a long dinner"],
  "petrol-butter": ["#11495C", "#E8573A", "#FFD65C", "#0A2029", "#FFF2B8", "butter in an enamel dish on petrol-blue tiles, a red rim: steady and sunny, a kitchen in the morning"],
  "grass-sky": ["#1B7A35", "#FFD02E", "#8CCBFF", "#0B2412", "#DDF0FF", "a football pitch under a clear sky, a yellow card: outdoors, sport, play"],
  "magenta-sun": ["#B80F66", "#FF7A1A", "#FFE04D", "#2A0618", "#FFE0F0", "bougainvillea on a wall at noon: a party, fruit, dancing"],
  "chocolate-pistachio": ["#4B2417", "#E2556F", "#C0E884", "#21100A", "#EAF8CF", "a chocolate bar broken open on pistachio cream, one raspberry: pastry, coffee, wood and leaves"],
  "denim-red": ["#264A86", "#F2A33A", "#FF7663", "#0E1B33", "#DFEBFF", "new denim with its orange stitching and a red label: tools, honest labour"],
  "olive-lilac": ["#4B571C", "#8E5BD6", "#CDB5FF", "#1B200A", "#EEE4FF", "lavender in rows between olive trees: herbs, soap, hills in spring"],
  "teal-tangerine": ["#00695B", "#E0402F", "#FFA126", "#05231F", "#D5F7EC", "tangerines on a sea-green stall: travel, fruit, good humour"],
  "graphite-salmon": ["#2B3035", "#E2472F", "#FFA08C", "#131619", "#FFE6DF", "metal still warm from the furnace, in a workshop whose door is open at dusk"],
  "royal-lemon": ["#0A3FB0", "#FF4F3D", "#FFE82E", "#08183F", "#DFEAFF", "a swimming pool with its yellow and red lane ropes: certainty, order, energy"],
  "red-pink": ["#C20E2C", "#FF8A3D", "#FFB3CB", "#230509", "#FFE3EB", "a red lipstick on pink paper, a spark of orange: love, beauty, sweets, confidence"],
  "navy-mint": ["#12274D", "#FF6F59", "#7DE3BF", "#0A1529", "#D9F8EB", "a navy uniform and mint tiles, a coral button: clean and orderly without being cold"],
  "walnut-sky": ["#5B3413", "#2E8B57", "#92D0F5", "#241305", "#DDF1FC", "a walnut tree against the sky, one green leaf: wood, leather, open air"],
  "plum-apricot": ["#5E2350", "#E0355E", "#FFB56E", "#230B1D", "#FFE0EA", "plums and apricots in one bowl: jam, velvet, music, evening light"],
  "forest-apricot": ["#12402B", "#E4572E", "#FFAD6B", "#0A1F15", "#E1F7D9", "apricots among dark leaves, one already red: orchards, plants, the hour before evening"],
  "raspberry-mint": ["#B02A4C", "#14523C", "#9FE8C8", "#2A0A12", "#FFE2EA", "raspberry sorbet with a leaf of mint: ice cream, skin, spring"],
  "steel-yellow": ["#33556B", "#E8502E", "#FFD23A", "#12202A", "#DCEFF9", "a crane against a steel-blue sky, a red lamp on top: building sites, roofs, boats, things that hold"],
  "black-sky": ["#1A1A1C", "#F2553D", "#7CC4FF", "#121214", "#DCEFFF", "a black roof under a clear sky, one red aerial: print, ice, denim, a razor"],
  "flag-pink": ["#00703C", "#E0306E", "#FFADD0", "#05230F", "#FFE1EE", "a green awning over candy floss: bold and cheerful"],
  "sea-blush": ["#0B6C9E", "#F0563F", "#FFB8CE", "#07202F", "#D9F2FF", "a pink towel by the sea, a red buoy: swimming, soap, babies, clear air"],
  "ember-ice": ["#B83B0A", "#1E4FA3", "#8ECFFF", "#24100A", "#DDF1FF", "a kiln and the water beside it: ovens, ceramics, fire that is minded"],
  "lime-lavender": ["#5B45D6", "#C2185B", "#D3E45F", "#15103A", "#EBE6FF", "young lime leaves with the violet of their shadow, one pink bud: fresh, awake, new"],
  "mango-violet": ["#5A3FE0", "#E0402F", "#FFBE1A", "#140E38", "#F0E6FF", "a cut mango on a violet cloth, a red chilli: loud, generous, on holiday"],
  "raspberry-lemon": ["#C8154B", "#12715C", "#FFF07A", "#2B0612", "#FFE2EA", "lemon curd on raspberries, one leaf: sweets, summer, good humour"],
  "denim-peach": ["#4A5DAA", "#C23B4E", "#F6BDA2", "#101736", "#E4E9FF", "a peach in the pocket of washed denim: easy, warm, a little shy"],
  "teal-candy": ["#01706F", "#D2355F", "#FFC6EC", "#04211F", "#D9F6F2", "pink candy in a teal tin: beauty, sweets, a shop with a bell on its door"],
  "ultramarine-custard": ["#3547CC", "#E2502F", "#FFF0A0", "#0B1140", "#E3E8FF", "custard in an ultramarine bowl: clear, cheerful, sure of itself"],
  "elf-rose": ["#0F6B5B", "#C22A4E", "#FF93A8", "#06231E", "#DBF5EC", "a rose against dark glass-green leaves: flowers, hands, old gardens"],
  "poppy-sky": ["#BF1A42", "#2A4FB5", "#C3D5FF", "#28060F", "#E3ECFF", "a poppy field under a pale sky: open air, courage, spring"],
  "midnight-mint": ["#0B3263", "#E2553C", "#CBFFBA", "#06182F", "#E0FBD8", "mint ice cream by the sea at midnight: cool, exact, awake"],
  "dusk-cerise": ["#34275A", "#F0A02C", "#FF6F91", "#150E28", "#F5E6FF", "the last pink over a town already dark, one lamp: music, night, drinks"],
  "rust-periwinkle": ["#BC3A08", "#2F5FB8", "#B4B8FF", "#260D03", "#E6EAFF", "a rusty boat among periwinkles: bold, odd, remembered"],
  "court-ball": ["#26501B", "#E2468A", "#DDE255", "#0D1C08", "#E6F5D8", "a tennis ball on a green court, a pink towel: play, movement, sun"],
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
  [/אדו(?:ם|מה)|\bross[oa]\b/i, ["tomato", "red-pink", "cherry-ice", "poppy-sky"]],
  [/ורו(?:ד|דה)|פוקסיה|\brosa\b|fucsia/i, ["magenta-sun", "raspberry-mint", "cobalt-pink", "teal-candy", "raspberry-lemon"]],
  [/כחו(?:ל|לה)|\bblu\b/i, ["royal-lemon", "denim-red", "navy-mint", "ultramarine-custard"]],
  [/תכלת|\bazzurr[oa]\b|\bceleste\b/i, ["sea-blush", "grass-sky", "walnut-sky"]],
  [/טורקיז|\bturchese\b/i, ["lagoon-shell", "teal-tangerine"]],
  [/ירו(?:ק|קה)|\bverde\b/i, ["grass-sky", "forest-apricot", "bottle-pink"]],
  [/סגו(?:ל|לה)|לילך|\bviola\b|\blilla\b/i, ["aubergine-mint", "plum-apricot", "olive-lilac", "lime-lavender", "mango-violet"]],
  [/כתו(?:ם|מה)|\barancion[ei]\b/i, ["ember-ice", "night-orange", "teal-tangerine"]],
  [/צהו(?:ב|בה)|\bgiall[oa]\b/i, ["black-lemon", "royal-lemon", "petrol-butter", "mango-violet"]],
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
