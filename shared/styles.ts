/**
 * The studio's styles for a short video: the owner chooses one by looking at it, and gets a film in it with their own
 * words, colours and pictures. What each one says, and how much of it fits, stands here: the team fills it, the owner
 * corrects it, and server/modules/styles draws it.
 */
export const STYLES = ["circle", "collage", "cinema", "type", "magazine", "chat", "behind", "orbit", "riso", "list", "wash", "crayon", "fold"] as const;
export type StyleKey = (typeof STYLES)[number];

/** Signs that can be drawn on a film (lucide's names). */
export const SIGNS = ["clock", "phone", "message-circle", "calendar", "heart", "map-pin", "sun", "moon", "key", "star", "check", "camera", "scissors", "wrench", "hammer", "paintbrush", "car", "home", "coffee", "utensils", "cake", "gift", "book-open", "graduation-cap", "music", "dumbbell", "leaf", "flower", "paw-print", "baby", "stethoscope", "shield-check", "coins", "receipt", "file-text", "lightbulb", "droplet", "flame", "thermometer", "snowflake", "volume-2", "zap", "truck", "package", "shirt", "glasses", "eye", "smile", "users", "hand", "bike", "mail", "wallet", "percent", "search", "umbrella", "bed", "plane", "laptop", "ruler", "sofa"] as const;
export type Sign = (typeof SIGNS)[number];

/** `most`: letters that still stand large. `sign`: not words but one of the signs. */
export type Field = { most: number; what: string } | { sign: true; what: string };
export type Style = {
  /** Pictures it is made of, fewest and most. */
  pics: readonly [number, number];
  /** Its pictures are taken out of their background; `person`: it is about someone who is filmed or photographed. */
  cut?: true; person?: true;
  /** What it does with its words, for whoever writes them. */
  how: string;
  fields: Record<string, Field>;
};
const END = { most: 34, what: "The last words, over the business's name: what to do now, as one says it" } as const;

/** Most people are gone after three seconds: this stands in the film from its first picture on. */
const WHO = { most: 30, what: "What this is, in the plainest words, for somebody who has never heard of it: the trade, and what is special about it if there is room (a dog groomer who comes to the house; fresh pasta by the harbour). No slogan, and not the name alone" } as const;

export const STYLE: Record<StyleKey, Style> = {
  circle: {
    pics: [0, 1], cut: true,
    how: "One circle goes through three sentences and becomes what each is about. Each sentence begins in a small light line and lands on one or two huge words. Together the three are one thought: the moment the customer knows, what changes, how it ends.",
    fields: {
      who: WHO,
      a1: { most: 26, what: "First sentence, its small beginning" }, a2: { most: 14, what: "First sentence, the huge words it lands on" }, i1: { sign: true, what: "What the circle is in the first sentence" },
      b1: { most: 26, what: "Second sentence, its small beginning" }, b2: { most: 14, what: "Second sentence, its huge words" }, i2: { sign: true, what: "What the circle is in the second sentence (behind the picture when there is one)" },
      c1: { most: 26, what: "Third sentence, its small beginning" }, c2: { most: 14, what: "Third sentence, its huge words" }, i3: { sign: true, what: "What the circle is in the third sentence" }, end: END,
    },
  },
  behind: {
    pics: [1, 1], cut: true, person: true,
    how: "Three single words, each as tall as the wall, stand one after the other behind the person. They are what this person would shout across the room, in the order of one short sentence.",
    fields: { who: WHO, w1: { most: 7, what: "The first word" }, w2: { most: 7, what: "The second word" }, w3: { most: 8, what: "The third word, the point" }, cap1: { most: 30, what: "A small line under the third word: begins what it means" }, cap2: { most: 28, what: "The line that goes on from it" }, end: END },
  },
  collage: {
    pics: [1, 5], cut: true,
    how: "Things cut out of photographs are laid down one by one with strips of torn paper. The first strip names the thing, the second says the one fact that makes people come.",
    fields: { who: WHO, w1: { most: 15, what: "The first strip, one to three words" }, w2: { most: 24, what: "The second strip" }, end: END },
  },
  crayon: {
    pics: [1, 1], cut: true,
    how: "Somebody writes over a photograph with a crayon: what everybody says or fears, crossed out with one stroke, and above it what is true here. It has humour and never laughs at anybody.",
    fields: { who: WHO, no: { most: 14, what: "What is crossed out: what people say, fear or are tired of" }, yes: { most: 14, what: "What is written instead of it" }, last: { most: 12, what: "Two or three words beside the picture, said with a smile" }, i1: { sign: true, what: "The little drawing beside them" }, end: END },
  },
  cinema: {
    pics: [1, 1],
    how: "One photograph in the dark. A line, the light goes on, and a second line. It reads like the first page of a good book: quiet, concrete, no selling.",
    fields: { who: WHO, l1: { most: 44, what: "In the dark: a small true moment, an hour, a habit" }, l2: { most: 48, what: "In the light: what comes of it" }, end: END },
  },
  type: {
    pics: [0, 0],
    how: "Words only. Three words of one question push one another out of the frame, a breath, one word beats all over the screen, and then the point is made in a whole sentence.",
    fields: { who: WHO, q1: { most: 6, what: "First word of the question" }, q2: { most: 7, what: "Its second word" }, q3: { most: 8, what: "Its third word, with the question mark if it is one" }, pause: { most: 22, what: "The breath: two or three quiet words" }, beat: { most: 9, what: "One word that beats: the answer" }, title: { most: 34, what: "The point, in a sentence of three to seven words" }, sub: { most: 56, what: "The fact that makes it true" }, end: END },
  },
  magazine: {
    pics: [2, 3], cut: true,
    how: "A magazine of this business: every photograph is a new cover under the same masthead. The cover lines are what an editor would write about such a thing: dry, specific, a little witty.",
    fields: { who: WHO, head: { most: 7, what: "The masthead: one word, a name for a magazine about this trade" }, h1: { most: 30, what: "Cover line of the first picture" }, h2: { most: 30, what: "Cover line of the second picture" }, h3: { most: 30, what: "Cover line of the third picture (empty when there are two)" }, end: END },
  },
  orbit: {
    pics: [2, 7], cut: true,
    how: "What they sell turns around one word. The word is what all of it has in common, the line below what one can do about it.",
    fields: { who: WHO, word: { most: 9, what: "The word in the middle" }, sub: { most: 50, what: "The line below, when it slows down" }, end: END },
  },
  wash: {
    pics: [2, 2],
    how: "The same place or thing before the work and after it, and a brush goes over the screen between them. Under the first picture stands what this is, under the second the one line that is written about it.",
    fields: { who: WHO, sub: { most: 40, what: "Under the finished work: what was done, or how long it took if that was told" }, end: END },
  },
  chat: {
    pics: [0, 0],
    how: "A customer and the business write to each other, short and as people write, and what comes of it floods the screen in two huge words. The customer has no name.",
    fields: { who: WHO, q: { most: 40, what: "The customer asks something people really ask here" }, a: { most: 48, what: "The business answers, with what is true here" }, r: { most: 24, what: "The customer, glad or decided" }, ok: { most: 16, what: "The business, one or two words" }, big1: { most: 7, what: "The first huge word" }, big2: { most: 7, what: "The second: the two together are what the customer got" }, sub: { most: 46, what: "The line below them" }, end: END },
  },
  list: {
    pics: [0, 0],
    how: "Three things anyone would want to know from somebody who knows the trade, one after the other along one line. Real advice, that helps also whoever never comes.",
    fields: { who: WHO, title: { most: 40, what: "What the three things are" }, i1: { most: 26, what: "The first" }, s1: { sign: true, what: "Its sign" }, i2: { most: 26, what: "The second" }, s2: { sign: true, what: "Its sign" }, i3: { most: 26, what: "The third" }, s3: { sign: true, what: "Its sign" }, end: END },
  },
  riso: {
    pics: [1, 1], cut: true,
    how: "A photograph printed in two inks, with one word above it and one or two below. Together they are a poster one would hang on a wall.",
    fields: { who: WHO, w1: { most: 7, what: "The word above" }, w2: { most: 9, what: "The words below, which turn it" }, end: END },
  },
  fold: {
    pics: [0, 0],
    how: "Colour that folds and breathes, and three quiet words or pairs of words, one at a time, like somebody who takes a breath. Then one line.",
    fields: { who: WHO, w1: { most: 11, what: "First" }, w2: { most: 11, what: "Second" }, w3: { most: 11, what: "Third, where it comes to rest" }, sub: { most: 54, what: "The line below the third" }, end: END },
  },
};
/** What a film in a style says, by the names of its fields; a sign is named by its own name. */
export type StyleWords = Record<string, string>;
export const isSign = (f: Field): f is { sign: true; what: string } => "sign" in f;

/** Whether this business has the styles, and how many films in them it may still ask for today. */
export type StyleRoom = { on: boolean; left: number };
/** What a film in a style was made of, kept with it (media.meta.style). */
export type StyleParts = { key: StyleKey; words: StyleWords; pics: { id: string; person?: boolean; box?: [number, number, number, number] }[]; look: number };
