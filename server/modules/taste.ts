/**
 * What the owner of the product finds good to look at (their pictures of 25 Dec 2026: colours, gradients, photographs), as rules a maker can work by.
 * Measured on the 22 pairs of colours among them: they stand apart in hue far more than in light (contrast 1.4 to 11, half
 * of them under 3.2; distance in OKLab .24 to .65), one is nearly always warm and the other cool, and each is shown as the
 * whole ground under the other. Every maker had been told the opposite: that two strong colours fight.
 */
export const PAIR = `Two living colours that are equals can carry a whole brand: apart in hue more than in light, one warm and one cool, both full, none of them greyed. The test is to turn them round: each is the whole ground under the other, and both ways are good. They lie flat and wall to wall with a hard edge, and nothing beige, grey or dusty comes between them. The lighter may be so pale that it takes the place of white, the deeper so full that it takes the place of black.`;
export const GRADIENT = `A gradient worth looking at is light on something that folds: four or five hues in the order in which they turn into each other (a deep blue, a clear blue, lavender, pink, coral, crimson), soft along one side of each fold and crisp along the other, as if petals, bent paper or curved glass stood there out of focus. Two colours fading across a rectangle is not that.
Or it is a horizon: three colours and no more, the deep one at one end, the fullest in the middle, swelling into the others in one slow slanting wave (never a straight band), and the pale one, a cream or a lime, taking the last third, where dark words stand quietly. Blue, coral, cream; cherry, grapefruit, cream; hot pink, pink, chartreuse; night blue, mint, sand, orange. What lies between two of them stays clean: mixed in OKLab, and where they pass through grey a third colour is put between them.
Or it is a sun: one large flat disc whose rim alone burns, through a third colour, into the ground (orange through yellow into blue), on the fine grain of printed paper, with a row of plain shapes under it.`;
export const DRAWN = `drawn by hand with wax crayon or a thick felt pen on paper: three or four full colours used against nature (a yellow face with a pink shadow, a green shirt with a blue edge), uneven strokes, the grain of the paper showing through, much empty paper around`;

/** Colour in a photograph comes from its light, not from a filter. */
export const LIT = `lit by colour: one low, strong light from the side in a full warm colour (coral, red, orange), every shadow and the sky in its opposite (blue, teal), so that a plain wall, a door or a tool becomes the picture; one subject, straight on, much sky or empty wall around it, real surfaces with their cracks and grain`;

/** How the pair is held to: at least this far apart to the eye, and enough in light that one who does not see the hues still sees the shape. */
export const PAIR_APART = 0.22, PAIR_LIGHT = 2;
