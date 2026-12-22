/**
 * Hebrew fonts beyond Google's, from the Open Siddur Project font pack (github.com/aharonium/fonts):
 * only open licences that allow use on websites and in images (OFL, GPL with the font exception).
 * The files live in server/fonts/extra (WOFF2), with their licences. Generated from fonts.json there.
 */
type Cat = "serif" | "sans" | "display" | "hand" | "mono";
const x = (name: string, cat: Cat, weights: number[], id: string) => ({ pkg: "local", id, name, cat, weights, subsets: ["hebrew"] as ("hebrew" | "latin")[], local: true as const });

/**
 * Latin display faces for Italy, and three for its texts (all OFL, from Fontsource's Latin files; licences beside them):
 * what a sign, a menu or a poster is set in, so a new business does not end up in the same soft serif as every other.
 */
const l = (name: string, cat: Cat, weights: number[], id: string) => ({ pkg: "local", id, name, cat, weights, subsets: ["latin"] as ("hebrew" | "latin")[], local: true as const });
export const LATIN_FACES = {
  "alfa-slab-one": l("Alfa Slab One", "display", [400], "alfa-slab-one"),
  "abril-fatface": l("Abril Fatface", "display", [400], "abril-fatface"),
  "archivo-black": l("Archivo Black", "display", [400], "archivo-black"),
  "barlow-condensed": l("Barlow Condensed", "display", [700], "barlow-condensed"),
  "big-shoulders-display": l("Big Shoulders Display", "display", [800], "big-shoulders-display"),
  "bodoni-moda": l("Bodoni Moda", "display", [700], "bodoni-moda"),
  "bricolage-grotesque": l("Bricolage Grotesque", "display", [800], "bricolage-grotesque"),
  "calistoga": l("Calistoga", "display", [400], "calistoga"),
  "caprasimo": l("Caprasimo", "display", [400], "caprasimo"),
  "gabarito": l("Gabarito", "display", [800], "gabarito"),
  "gloock": l("Gloock", "display", [400], "gloock"),
  "italiana": l("Italiana", "display", [400], "italiana"),
  "lilita-one": l("Lilita One", "display", [400], "lilita-one"),
  "limelight": l("Limelight", "display", [400], "limelight"),
  "marcellus": l("Marcellus", "display", [400], "marcellus"),
  "sansita": l("Sansita", "display", [800], "sansita"),
  "shrikhand": l("Shrikhand", "display", [400], "shrikhand"),
  "staatliches": l("Staatliches", "display", [400], "staatliches"),
  "syne": l("Syne", "display", [800], "syne"),
  "unbounded": l("Unbounded", "display", [700], "unbounded"),
  "yeseva-one": l("Yeseva One", "display", [400], "yeseva-one"),
  "young-serif": l("Young Serif", "display", [400], "young-serif"),
  "vollkorn": l("Vollkorn", "serif", [400, 600, 800], "vollkorn"),
  "epilogue": l("Epilogue", "sans", [400, 600, 800], "epilogue"),
  "familjen-grotesk": l("Familjen Grotesk", "sans", [400, 600, 700], "familjen-grotesk"),
} as const;

export const EXTRA_FONTS = {
  "carmelit": x("Carmelit", "sans", [400, 700], "carmelit"),
  "noot": x("Noot", "display", [400], "noot"),
  "ptil-narrow": x("Ptil Narrow", "sans", [400, 500], "ptil-narrow"),
  "ptil-wide": x("Ptil Wide", "sans", [400, 500], "ptil-wide"),
  "looks-like-spht": x("Looks Like Spht", "display", [400], "looks-like-spht"),
  "squarish-sans": x("Squarish Sans", "sans", [400], "squarish-sans"),
  "pfennig": x("Pfennig", "sans", [500, 700], "pfennig"),
  "migdal-haemeq": x("Migdal Haemeq", "display", [500], "migdal-haemeq"),
  "miri": x("Miri", "hand", [500], "miri"),
  "retro-perspective": x("Retro Perspective", "display", [400], "retro-perspective"),
  "stopmotion": x("Stopmotion", "display", [400], "stopmotion"),
  "felix007": x("Felix007", "sans", [400], "felix007"),
  "romm-vilna": x("Romm Vilna", "serif", [400, 700], "romm-vilna"),
  "nesher-gadol": x("Nesher Gadol", "display", [400], "nesher-gadol"),
  "nesher-katon": x("Nesher Katon", "display", [400], "nesher-katon"),
  "yehoash-esther": x("Yehoash Esther", "serif", [400], "yehoash-esther"),
  "carmela": x("Carmela", "serif", [400, 700], "carmela"),
  "asakim": x("Asakim", "display", [400], "asakim"),
  "dragon": x("Dragon", "display", [400], "dragon"),
  "nehama": x("Nehama", "hand", [400], "nehama"),
  "paskol": x("Paskol", "display", [700], "paskol"),
  "nachlaot": x("Nachlaot", "hand", [400], "nachlaot"),
  "refoyl": x("Refoyl", "hand", [500], "refoyl"),
  "mashkit": x("Mashkit", "display", [500], "mashkit"),
  "stam-ashkenaz": x("Stam Ashkenaz", "serif", [500], "stam-ashkenaz"),
  "stam-sefarad": x("Stam Sefarad", "serif", [500], "stam-sefarad"),
  "reuben": x("Reuben", "display", [400], "reuben"),
  "hadasim": x("Hadasim", "serif", [400, 700], "hadasim"),
  "simple-clm": x("Simple CLM", "sans", [400, 700], "simple-clm"),
  "makabi": x("Makabi", "serif", [600], "makabi"),
  "shmulik": x("Shmulik", "hand", [400], "shmulik"),
  "shuneet": x("Shuneet", "sans", [300, 400, 500, 600, 700, 800], "shuneet"),
  "hatkafa": x("Hatkafa", "display", [400], "hatkafa"),
  "linux-biolinum": x("Linux Biolinum", "sans", [400, 700], "linux-biolinum"),
  "shofar": x("Shofar", "serif", [500, 600], "shofar"),
  "keter-yg": x("Keter YG", "serif", [500, 700], "keter-yg"),
  "firago": x("FiraGO", "sans", [400, 700], "firago"),
  "shlomo": x("Shlomo", "serif", [400, 700], "shlomo"),
  "shlomo-stam": x("Shlomo Stam", "serif", [400], "shlomo-stam"),
  "dyslexia-hebrew": x("Dyslexia Hebrew", "sans", [400], "dyslexia-hebrew"),
  ...LATIN_FACES,
} as const;
