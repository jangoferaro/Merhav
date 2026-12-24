/**
 * What is happening for a business right now, as the screens get it (GET /api/now): the bar at the top of every page
 * and the live office. The words are the screen's (shared/i18n, "now.*"); here is only what they are made of.
 */

/** Work of the team, a piece being made, or something the system does by itself. */
export const NOW_KINDS = [
  "talk", "brain", "customer", "routine",
  "site", "siteChange", "logo", "brand", "image", "post", "posts", "video", "clips", "training", "twin", "music", "copy", "article",
  "app", "team", "launch", "import", "setup", "starter", "google", "check", "languages", "profile", "doc", "voice", "brief", "publish", "broadcast", "call", "callback",
] as const;
export type NowKind = (typeof NOW_KINDS)[number];

export type NowWorker = { id: string; name: string; avatar: string; state: "working" | "done" | "failed"; /** What they were asked for, and what they do about it this moment (a tool's name). */ task: string; tool: string };
/** A line of the office's log: a task handed on, or a colleague who is through with theirs. */
export type NowLine = { at: number; what: "handed" | "done" | "failed"; from: string; to: string; task: string };

export type NowRun = {
  id: string;
  kind: NowKind;
  /** Whose desk it is on (their name and picture in the office). */
  who: { id: string; name: string; avatar: string } | null;
  /** Asked for by the person who is looking; and the address it was asked at, so the page it was asked on knows it again. */
  mine: boolean;
  path: string;
  /** The owner's own words, or the name of the piece. Empty when it says nothing, or is not this person's to read. */
  title: string;
  /** How far it is: a stage of its own ("building"), or a tool the team is using. */
  stage: string;
  tool: string;
  channel: string;
  since: number;
  /** Set when it is over: it stays on the board for a while, so whoever comes back sees how it ended. */
  ended: number;
  ok: boolean;
  href: string;
  workers: NowWorker[];
  conversation: string;
  /** Only for the office and an agent's own page (?talk=1): the answer so far, and what went on on the way. */
  text?: string;
  log?: NowLine[];
};

export type NowWait = { kind: "site" | "logo" | "people" | "outbox" | "bookings" | "payments" | "decisions" | "reviews" | "question"; n: number; href: string };
export type NowNext = { kind: "post" | "video" | "call" | "callback" | "routine"; title: string; at: number; href: string; where: string[] };
export type NowDone = { id: string; kind: NowKind; who: string; mine: boolean; path: string; title: string; at: number; ok: boolean; href: string; /** Why not, for whoever asked; and whether a restart cut it off in the middle. */ error?: string; cut?: boolean };

export type Now = { at: number; /** How many work for the business (none: the team has not been set up yet). */ team: number; running: NowRun[]; waiting: NowWait[]; next: NowNext[]; done: NowDone[] };

/** The last talk with one agent on the screen (GET /api/agents/:id/talk), as it stands this moment. */
export type LastTalk = {
  id: string;
  messages: { role: "user" | "assistant"; text: string; tools: string[] }[];
  /** When something was last said in it, and whether the next words go on with it (or begin a new one). */
  at: number;
  open: boolean;
  /** Asked and not answered yet; why not, when something went wrong; and whether a restart cut the answer off. */
  asking: string;
  error: string;
  cut: boolean;
  /** Who is on it now, or was. */
  run: NowRun | null;
};
