/**
 * What the owner asked for, told to the designer and to everybody who judges the page: the kind of site, which is its
 * voice, and how far its idea goes, which is a matter of thought (shared/siteLook.ts). Not everyone wants a page one
 * walks through. Without this every page would be pushed to be as loud as the last one that was loved, by its designer
 * and by each critic after them.
 */
import { isLook, LOOKS, type Far, type Look, type Wish } from "../../../shared/siteLook";

export const LOOK_NAME: Record<Look, string> = { classic: "classic", minimal: "minimal", professional: "professional", experience: "an experience", different: "different", tech: "technical" };
export const FAR_NAME: Record<Far, string> = { 1: "familiar", 2: "with one surprise", 3: "bold", 4: "to its end" };

/** The voices, to the designer. */
const VOICE: Record<Look, string> = {
  classic: `Solid and classic, for an owner and for customers who do not want to be thrilled: a site one trusts at the first glance, and that will still look right in ten years. At the top the name and the phone. Then one true picture, large, and one plain line: what is done, for whom, where. Then the services with their prices, a few words about who does it, the hours, the place, WhatsApp. Everything is where everybody looks for it; nothing has to be understood, discovered or waited for, nothing wants to be played with, nothing makes a sound. Few things on it and few colours: a light ground, a dark ink, one deep and quiet colour, used seldom. Letters with a long life behind them, easy to read. The sentences are short, clear and polite, without wit. It is not a still picture either: things arrive softly, a photograph opens a little as one passes, the bar stays at hand. Classic is not old and not careless: the same distances everywhere, a photograph one believes, prices that stand under each other, a button nobody misses. Nobody should say "what an interesting site". They should say "these are serious people", and write.`,
  minimal: `Quiet and exact, with nothing left that could be taken away. One thing on each screen. One typeface, two or three sizes far apart; a ground, an ink, and one colour that appears where it matters. No picture, or one or two, each alone and large. It stands still; one small movement at most, and it says something. What is left is seen by everybody, so it has to be perfect: how large the one word is, where it stands, how two lines meet. Minimal is neither empty nor cold: one thing on it is not forgotten, and the name, the prices, the place, the hours and WhatsApp are all there, small and at once found. The thin grey letters in the middle of a white page that everybody knows are not minimal, they are unfinished.`,
  professional: `People come here to hand someone their home, their health, their money or their rights, and while they read they are checking who it is. They get clear answers in the order in which they would ask: what is done and for whom, what is included, what it costs, how long it takes, what they hold in their hand at the end. The proof is the work itself, shown exactly: a finding, a drawing, something measured, a page of the report. Calm, in order, precise: a grid one can feel, figures that stand under each other, lines made for reading. Little moves, and only to explain. Its character comes from the tools and the marks of this trade, not from a suit: no handshake, no row of icons, nothing about commitment and excellence.`,
  experience: `The visitor goes through something here: a place, a moment of the work, the way from before to after. What the hand and the scroll do is what the page has to say, and at the end they know how it feels to come here. Whoever does not play along still learns everything.`,
  different: `The form itself is not that of a website. Write down what every site has (a bar with links, an opening with a button, parts one under the other, a foot), and find the form this business has in its own world instead: a pile, a map, a drawer, a queue, a receipt, a letter, a timetable. It is strange at first sight and clear at the second, because people know that thing from life, so nobody needs instructions. Odd letters, odd proportions and humour are welcome. Decoration is not.`,
  tech: `A product, a device, an app, or a service that lives on technology. It feels precise, quick and awake. The product's own signal is the picture: what it measures, sends, counts or decides, drawn by code from the real figures you were given; and the thing itself, large, from its true side or cut open, to its real measures. It answers the hand at once, and its numbers have units. Say in one breath what it does for a person, and only then how. It shows technology by how it behaves, not by a costume: no dark ground with a neon colour, no glowing grid, no circuit lines, no screens floating at an angle, no violet gradient, no "smart". A fresh colour nobody expects there, and plain words, do more.`,
};
/** The words on the whole page, and its screens on a phone. */
export const SIZE: Record<Look | "", { words: [number, number]; screens: string; pictures: string }> = {
  "": { words: [90, 200], screens: "Four to six screens on a phone (two or three for a minimal page).", pictures: "four to six carry a page, one or two a minimal one" },
  classic: { words: [90, 200], screens: "Four or five screens on a phone.", pictures: "two to five carry this page, the owner's own before any other" },
  minimal: { words: [40, 90], screens: "Two or three screens on a phone.", pictures: "one or two carry this page, or none" },
  professional: { words: [110, 220], screens: "Four to six screens on a phone.", pictures: "two to four carry this page" },
  experience: { words: [90, 200], screens: "Four to six screens on a phone.", pictures: "four to six carry a page" },
  different: { words: [80, 200], screens: "As many screens on a phone as the form wants, usually three to six.", pictures: "as many as the form wants, usually up to five" },
  tech: { words: [90, 200], screens: "Four to six screens on a phone.", pictures: "two or three carry this page, or none: its own signal is drawn by code" },
};

/** How far, to the designer. */
const REACH: Record<Far, string> = {
  1: `They want a site as people know it in this trade, clean, and at home in it from the first second: name, what, a picture, prices, hours, where, WhatsApp, each where one expects it, read from the top down. No idea that has to be understood, nothing to discover, no scene that follows the scroll. That is no template: it is the best site of its kind in this town, and one sees why in the letters, in the photograph, in the exact words, in the colours and in the air between things.`,
  2: `A site as people know it, and one thing on it does not behave as expected, once: a laundry's headline that is creased until the hand goes over it; a translator's page with a single word left in the other language. That turn says what is special here and stands on the first screen. It is the only one: everything else is familiar and calm, so that it is seen.`,
  3: `The whole page grows out of one idea, from the first screen to the last.`,
  4: `An idea nobody has seen on a website, taken as far as it goes. The visitor does not read about this business, they are in it. Do not start from pages you have seen, the ones that won prizes least of all: start from the work, and ask what a page could be if nobody had ever made one. What is scrolling here? What is a finger? What does the page do while nobody touches it? Then do not stop at the first good answer: the second and the third turn of the same idea are what makes it this one. And the further it goes, the plainer are the facts: who, what, where and how much are found within seconds by someone who does not play along, and WhatsApp is always in reach.`,
};

/** What was chosen, for the designer's method: a part of its own, right after the bar it is held to. */
export function askedFor({ look, far }: Wish) {
  return `WHAT THE OWNER ASKED FOR
The owner looked at a few kinds of site and at four steps of how far its idea may go, and chose. The kind is the voice. The step is how far the thinking goes, not how much moves. Both are a promise: a good page of another kind is not what they asked for.
${look ? `The kind: ${LOOK_NAME[look]}. ${VOICE[look]}` : `The kind: they left it to you. Think of who comes to this business and in what state: someone who looks for quiet, someone who has to trust, someone who wants to feel how it is there, someone who is tired of what everybody has, someone who buys a thing that has to work. Choose one of these, name it in the plan (\`kind\`), and keep it like a promise:
${LOOKS.filter((l) => l !== "classic").map((l) => `- ${LOOK_NAME[l]} (${l}): ${VOICE[l]}`).join("\n")}`}
How far: ${far} of 4, ${FAR_NAME[far]}. ${REACH[far]}`;
}

/** The same, short, for whoever judges the page: a quiet one is not asked to be loud. */
export function judgedAs({ look, far }: Wish) {
  const kind = look
    ? { classic: "a solid, classic site for people who do not want to be thrilled: everything where one looks for it, few things, few colours, soft and small movement, nothing to play with and no sound", minimal: "a minimal site: quiet, exact, few words, nothing that could be taken away", professional: "a professional site: calm, in order, clear answers, and the work itself as the proof", experience: "a site one goes through, not one that is only read", different: "a site whose form is not that of a website, and still clear at once", tech: "a technical site: precise, quick, and the product's own signal as the picture" }[look]
    : "";
  const reach = { 1: "a site as people know it in this trade, with no idea that has to be understood: what makes it good is how well everything on it is made", 2: "a familiar site with one single surprise, and calm around it", 3: "a page that grows out of one idea", 4: "an idea nobody has seen on a website, taken as far as it goes" }[far];
  return `What the owner asked for, and what it is judged as: ${kind ? `${kind}; and ` : ""}${reach}. Whatever you would change makes it the best of this kind. Do not push it to become another kind, nor louder or quieter than that. If it is not what they asked for, that is the first thing to say.`;
}

/** The kind the designer named in the plan, where the owner left it to them. */
export function kindOf(plan: string): Look | "" {
  try {
    const { kind } = JSON.parse(plan) as { kind?: unknown };
    return isLook(kind) ? kind : "";
  } catch {
    return "";
  }
}
/** What this page is judged as: what the owner asked for, or, where they left the kind open, what the designer chose. */
export const asBuilt = (w: Wish, plan: string): Wish => ({ ...w, look: w.look || kindOf(plan) });

/** Said when the second round begins. */
export const BRAVER = ({ look, far }: Wish) => (far === 1 ? "Be more exact, not louder and not fuller." : look === "minimal" ? "Rather take away than add." : "Be braver, not fuller.");
