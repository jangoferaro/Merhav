/**
 * What the owner says about their page before our designer builds it (server/modules/atelier): the kind of site, which is
 * its voice, and how far its idea may go, in thought and not in effects. They are two different things: a quiet page can
 * hold an idea nobody has seen, and an experience can be a simple one. Not everyone wants to be thrilled: "classic" is for them.
 */
export const LOOKS = ["classic", "minimal", "professional", "experience", "different", "tech"] as const;
export type Look = (typeof LOOKS)[number];
/** 1: a site as people know it in this trade; 2: that, with one surprise; 3: the whole page grows out of one idea; 4: an idea nobody has seen on a website, taken to its end. */
export const FARS = [1, 2, 3, 4] as const;
export type Far = (typeof FARS)[number];
/** `look` "": the designer chooses, by the business. */
export type Wish = { look: Look | ""; far: Far };
export const NO_WISH: Wish = { look: "", far: 3 };
/** Whoever asks for a classic site asks for no surprise at all: how far does not come into it, whatever the slider stood on. */
export const settled = (w: Wish): Wish => (w.look === "classic" ? { ...w, far: 1 } : w);
export const isLook = (x: unknown): x is Look => (LOOKS as readonly unknown[]).includes(x);
export const isFar = (x: unknown): x is Far => (FARS as readonly unknown[]).includes(x);
