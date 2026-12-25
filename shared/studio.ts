/** The studio's screen and the server speak of the same things: what is made there, out of what. */
export const FORMATS = ["post", "story", "reel"] as const;
export type Format = (typeof FORMATS)[number];

/** Whose picture is on it: one of the business's, a new one the team draws, or none. */
export type Picture = "mine" | "new" | "none";
export type Asked = { format: Format; topic: string; picture: Picture; photoIds: string[]; /** What the new picture should show, in the owner's words. */ wish?: string };

export type Scene = { headline: string; sub: string };
/** Everything a piece says. */
export type Words = { setup?: string; headline: string; sub: string; cta: string; caption: string; hashtags: string[]; scenes: Scene[]; music?: string };
/** What a piece was made of, kept with it (media.meta.parts). */
export type Parts = Words & { photoIds: string[]; color?: string; accent?: string };

/** A correction of the same piece is no new piece in the month's count, up to this many versions. */
export const VERSIONS = 10;

/** What the studio knows of our director's films: whether he makes this business's short videos, how many are left this month, the one he is at, and the last one. */
export type FilmRoom = { on: boolean; left: number; now: { id: string; idea: string } | null; last: { id: string; ok: boolean; media: string } | null };
/** Photos the owner may pick for one film. */
export const FILM_PHOTOS = 9;

/** And of our designer's posts and stories: whether she makes this business's, how many are left this month, the ones she is at, the last one of each kind, and the pieces (media) she can still change. */
export type Still = Exclude<Format, "reel">;
export type PosterRoom = { on: boolean; left: number; now: { id: string; format: Still; idea: string; /** The piece it is a change of. */ of: string }[]; last: { id: string; format: Still; ok: boolean; media: string; of: string }[]; open: string[] };
/** Photos the owner may pick for one of them. */
export const POSTER_PHOTOS = 4;

/** An idea for the next piece: what it is called, what the owner would write to have it made, and what in their business it comes from. */
export type Idea = { title: string; ask: string; why: string };
/** Whether the team suggests ideas to this business, how often it may still be asked today, and the last ones, with what they were for. */
export type IdeaRoom = { on: boolean; left: number; format: Format; list: Idea[] };
