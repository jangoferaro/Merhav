import { heard, type Heard } from "../atWork";
import { db, newId, now } from "../db";
import type { LoopEvent } from "../llm";
import { named } from "../../shared/gallery";
import type { LastTalk, Now, NowDone, NowKind, NowLine, NowNext, NowRun, NowWait, NowWorker } from "../../shared/now";
import { hideAccessSecrets } from "./accessSecrets";
import { bizPaymentsOn } from "./bizPaymentsSwitch";
import { pdb } from "./payments";
import { alone, firstThings, moved, onFilm, onLogo, onPoster, onSite, stepOf, type Hand } from "./steps";

/**
 * What is happening for a business, in one place: the team at work, whoever asked for it (on the screen, on WhatsApp, on
 * the phone, a routine), what is being made, what waits for the owner, what goes up next and when, and what ended lately.
 * The bar at the top of every page and the live office both read it, so whoever leaves a page and comes back finds the
 * work where it stands.
 *
 * Work in progress is kept in memory: it lives as long as the work itself, and a restart ends both. How it ended is
 * written down for a day, with the answer for whoever asked. Everything else is read from where it is already written.
 */

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** What is over stays in memory this long (the office shows who did what); a customer's talk goes on for a moment after each answer. */
const KEPT = 2 * HOUR, LINGER = 20e3;
/** What fails at once never began (a limit that is used up, an answer that is missing): the page it was asked on says why. */
const BEGAN = 2e3;
const MOST = 14, TEXT = 24_000;
/** When the system started this time: what was begun before is not in memory any more. */
const STARTED = now();

type Run = Omit<NowRun, "who" | "mine" | "text" | "log" | "workers"> & {
  workers: Hand[];
  ws: string;
  agent: string;
  /** The person who asked for it on the screen, when one did. */
  by: string;
  /** The owner's talk with the team, or their mail read for them: staff see that someone works, not on what. */
  private: boolean;
  text: string;
  log: NowLine[];
};
const board = new Map<string, Run[]>();

/** Asked for by the owner as a rule: when nobody wrote down who it was, its end is news for them. */
const OWNERS = new Set<NowKind>(["import", "starter", "check", "training", "twin", "broadcast", "call", "callback"]);

/** Who does what in a talk is told by the agents themselves (`event`); in a piece of work by its steps (`hear`). */
const TALKS = new Set<NowKind>(["talk", "customer", "routine", "brain"]);

/** Only for tests: an empty board. `restart`: what is written down stays, as when the system starts again. */
export const clearBoard = (restart = false) => (board.clear(), restart || db().exec("DELETE FROM works"));
/** Writing it down is for later: it never stands in the way of the work itself. */
const note = (sql: string, ...args: (string | number)[]) => {
  try {
    db().prepare(sql).run(...args);
  } catch (e) {
    console.error("now (works):", (e as Error).message);
  }
};

export type Begin = { kind: NowKind; by?: string; agent?: string; title?: string; channel?: string; conversation?: string; private?: boolean; /** When it is not to be seen where its kind usually is. */ href?: string; /** The address it was asked at. */ path?: string; /** Work that no page waits for has a name of its own: what a restart cut off goes on under the same one, and it is told also when it failed at once. */ id?: string };
export type OnBoard = ReturnType<typeof begin>;
/** Puts a piece of work on the board. `event` and `hear` tell it what the team is doing, `end` that it is over. */
export function begin(ws: string, w: Begin) {
  const before = w.id ? (db().prepare("SELECT user_id FROM works WHERE id = ? AND workspace_id = ?").get(w.id, ws) as { user_id: string } | undefined)?.user_id : "";
  const run: Run = {
    id: w.id ?? newId(), ws, kind: w.kind, by: w.by ?? before ?? "", agent: w.agent ?? "", title: line(w.title ?? ""), stage: w.kind === "talk" || w.kind === "customer" ? "office.reading" : "", tool: "", channel: w.channel ?? "", since: now(), ended: 0, ok: true,
    workers: [], conversation: w.conversation ?? "", private: !!w.private, href: w.href ?? "", path: w.path ?? "", text: "", log: [],
  };
  const all = board.get(ws) ?? [];
  // A customer's next message is the same talk going on, not one more of them.
  const rest = all.filter((r) => !(r.ended && ((r.kind === "customer" && run.kind === "customer" && r.conversation === run.conversation) || now() - r.ended > KEPT)));
  const over = rest.filter((r) => r.ended);
  board.set(ws, [run, ...rest.filter((r) => !r.ended || over.indexOf(r) < MOST)]);
  if (run.kind !== "customer") {
    note("DELETE FROM works WHERE workspace_id = ? AND began_at < ?", ws, run.since - DAY);
    note("INSERT INTO works (id, workspace_id, user_id, kind, agent, private, title, path, href, began_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, href = excluded.href, began_at = excluded.began_at, ended_at = 0, ok = 0, error = ''", run.id, ws, run.by, run.kind, run.agent, run.private ? 1 : 0, run.title, run.path, run.href, run.since);
  }
  const gone = () => {
    board.set(ws, (board.get(ws) ?? []).filter((r) => r !== run));
    if (run.kind !== "customer") note("DELETE FROM works WHERE id = ?", run.id);
  };
  const worker = (id: string) => run.workers.find((x) => x.id === id);
  return {
    id: run.id,
    event(e: LoopEvent) {
      if (e.type === "text") {
        run.tool = "";
        run.stage = "office.writing";
        if (run.text.length < TEXT) run.text += e.delta;
      } else if (e.type === "tool") {
        run.stage = "";
        if (e.name !== "delegate_task" && e.name !== "ask_teammate") run.tool = e.name;
      } else if (e.type === "agent_start") {
        run.tool = "";
        const w = worker(e.agentId), next = { state: "working" as const, task: line(e.task, 400), tool: "", does: "" };
        if (w) Object.assign(w, next);
        else run.workers.push({ id: e.agentId, name: e.name, avatar: "", ...next });
        run.log = [...run.log, { at: now(), what: "handed" as const, from: name(ws, e.parentId), to: e.name, task: line(e.task, 200) }].slice(-40);
      } else if (e.type === "agent_tool") {
        const w = worker(e.agentId);
        if (w) Object.assign(w, { tool: e.tool, does: "" });
      } else if (e.type === "agent_done") {
        const w = worker(e.agentId);
        if (w) Object.assign(w, { state: e.ok ? "done" : "failed", tool: "", does: "" });
        run.log = [...run.log, { at: now(), what: e.ok ? ("done" as const) : ("failed" as const), from: w?.name ?? "", to: "", task: "" }].slice(-40);
      }
    },
    /** What is being done, from the very place where it is done (atWork.ts). In a talk: inside the tool someone uses. */
    hear(h: Heard) {
      if (run.ended) return;
      if (!TALKS.has(run.kind)) return void Object.assign(run, h.part ? { part: h.part, workers: [] } : { workers: moved(run.workers, h) });
      const does = h.step ? stepOf(h.step)?.[1] : "";
      if (does === undefined || h.part) return;
      if (h.who) Object.assign(worker(h.who) ?? {}, { does });
      else if (run.tool) run.stage = does;
    },
    /** Nobody wants it any more: nothing is told about it. */
    gone,
    /** `href`: the very thing that was made. `answer`: what the page that asked got, kept for whoever did not wait there; `error`: why not, in their words. */
    end(ok: boolean, { href = "", answer = "", error = "" } = {}) {
      run.ended = now();
      if (href) run.href = href;
      run.ok = ok;
      run.tool = "";
      run.workers = run.workers.filter((w) => w.state !== "next");
      for (const w of run.workers) if (w.state === "working") Object.assign(w, { state: ok ? "done" : "failed", tool: "" });
      if (!ok && !w.id && run.ended - run.since < BEGAN) return gone();
      if (run.kind === "customer") return;
      note("UPDATE works SET ended_at = ?, ok = ?, href = ?, error = ?, answer = ? WHERE id = ?", run.ended, ok ? 1 : 0, run.href, error, run.by ? answer : "", run.id);
    },
  };
}

/** The same around one piece of work: on the board from its start to its end, also when whoever asked has gone elsewhere. */
export async function during<T>(ws: string, w: Begin, work: () => Promise<T> | T): Promise<T> {
  const b = begin(ws, w);
  try {
    const out = await heard(b.hear, async () => work());
    b.end(true);
    return out;
  } catch (e) {
    b.end(false);
    throw e;
  }
}

/** Work that is written down elsewhere as going on (a website that is read, the first things of a new business): who does what about it, as long as it goes on here. */
const along = new Map<string, { workers: Hand[] }>();
export async function follow<T>(ws: string, kind: NowKind, work: () => Promise<T>): Promise<T> {
  const id = `${ws}:${kind}`, it = { workers: [] as Hand[] };
  along.set(id, it);
  try {
    return await heard((h) => void (it.workers = moved(it.workers, h)), work);
  } finally {
    if (along.get(id) === it) along.delete(id);
  }
}

/** Something that goes on by itself for a long time, here or elsewhere (a website that is read, a call, a digital twin in training), is over: told at the top like everything else. */
export function ended(ws: string, w: Begin, ok: boolean, error = "") {
  const t = now();
  note("DELETE FROM works WHERE workspace_id = ? AND began_at < ?", ws, t - DAY);
  note("INSERT INTO works (id, workspace_id, user_id, kind, agent, private, title, href, began_at, ended_at, ok, error) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", newId(), ws, w.by ?? "", w.kind, w.agent ?? "", w.private ? 1 : 0, line(w.title ?? ""), w.href ?? "", t, t, ok ? 1 : 0, error);
}

/** What someone was given for what they asked, for a day: the page they asked it on takes it from here when they did not wait there. */
export const answerFor = (ws: string, id: string, user: string): unknown => {
  const r = db().prepare("SELECT answer FROM works WHERE id = ? AND workspace_id = ? AND user_id = ? AND user_id <> '' AND ok = 1 AND answer <> ''").get(id, ws, user) as { answer: string } | undefined;
  return r && JSON.parse(r.answer);
};

/** What a person wrote, without the notes the system adds for the team: about the photos in it, about the piece it is about. */
export const ownWords = (s: string) => s.replace(/\n?\[(?:The owner's photo|From the gallery)[^\]]*\]?/g, "");
/** One line of it. */
function line(s: string, most = 120) {
  const t = ownWords(s).replace(/\s+/g, " ").trim();
  return t.length > most ? `${t.slice(0, most - 1).trimEnd()}…` : t;
}
const name = (ws: string, id: string) => (db().prepare("SELECT name FROM agents WHERE id = ? AND workspace_id = ?").get(id, ws) as { name: string } | undefined)?.name ?? "";

/** Whose desk a piece of work is on, when no talk with an agent started it and nobody has begun yet. */
const DESK: Partial<Record<NowKind, string>> = {
  site: "designer", siteChange: "designer", logo: "designer", brand: "designer", image: "designer", post: "designer", posts: "designer", video: "creative", moments: "creative", clips: "creative", training: "creative", twin: "creative", music: "creative", ideas: "creative",
  copy: "copywriter", article: "seo", google: "seo", launch: "cso", check: "quality", publish: "social", broadcast: "email", starter: "ceo", setup: "ceo", brief: "ceo", team: "hr", app: "coo", import: "research", languages: "copywriter", profile: "ceo", doc: "kb", callback: "frontdesk",
};
/** Where it can be seen. */
const PLACE: Record<NowKind, string> = {
  talk: "/office", brain: "/brain", customer: "/inbox", routine: "/agents", site: "/site", siteChange: "/site", logo: "/brand", brand: "/brand", image: "/gallery", post: "/gallery", posts: "/gallery?kind=posts", video: "/studio#video", moments: "/studio#video", clips: "/gallery",
  training: "/studio#video", twin: "/studio#video", music: "/gallery", ideas: "/studio", copy: "/studio", article: "/blog", app: "/apps", team: "/agents", launch: "/launch", import: "/site", setup: "/welcome", starter: "/dashboard", google: "/google-kit", check: "/site",
  languages: "/site", profile: "/business", doc: "/brain", voice: "/settings#voice", brief: "/dashboard", publish: "/social", broadcast: "/social#message", call: "/settings#assistant", callback: "/inbox",
};

type Person = { id: string; name: string; avatar: string; catalog_key: string | null; paused: string };
type Who = { owner: boolean; user?: string; /** The office or an agent's own page is open: the answer so far and the log go along. */ talk?: boolean; /** The owner's open decisions (behind a flag; counted by the route). */ decisions?: number };

/** One business's board through the eyes of one person: staff see that the team is at work for the owner, not on what. */
function eyes(ws: string, who: Who) {
  const team = db().prepare("SELECT id, name, avatar, catalog_key, paused FROM agents WHERE workspace_id = ?").all(ws) as Person[];
  const personal = (db().prepare("SELECT kind FROM workspaces WHERE id = ?").get(ws) as { kind: string } | undefined)?.kind === "personal";
  const ceo = team.find((a) => a.catalog_key === "ceo")?.id;
  const desk = (kind: NowKind, id = "") => {
    const a = team.find((x) => x.id === id) ?? team.find((x) => DESK[kind] && x.catalog_key === DESK[kind]);
    return a ? { id: a.id, name: a.name, avatar: a.avatar } : null;
  };
  const place = (kind: NowKind, agent = "") => {
    if (personal && (kind === "talk" || kind === "call" || kind === "routine")) return "/assistant";
    return (kind === "talk" && agent && agent !== ceo) || (kind === "routine" && agent) ? `/agents/${agent}` : PLACE[kind];
  };
  /** By the names they have in this business. Whoever was let go or sent to rest is not seen at work: then only what is done is told. */
  const hands = (list: Hand[], hide = false): NowWorker[] =>
    list.map(({ job, lane: _l, ...w }) => {
      const a = team.find((x) => (job ? x.catalog_key === job && !x.paused : x.id === w.id));
      return { ...w, ...(a && { id: a.id, name: a.name, avatar: a.avatar }), ...(hide && { task: "" }) };
    });
  const busy = (on: NowWorker[]) => {
    const w = on.find((x) => x.state === "working" && x.id);
    return w && { id: w.id, name: w.name, avatar: w.avatar };
  };
  const seen = (r: Run): NowRun => {
    // What someone else said to the team is between them; a piece made for the business is there for all who work in it.
    const said = r.kind === "talk" || r.kind === "brain", hide = !who.owner && (r.private || (said && !!r.by && r.by !== who.user)), own = !!r.by && r.by === who.user, workers = hands(r.workers, hide);
    return {
      id: r.id, kind: r.kind, who: (!TALKS.has(r.kind) && busy(workers)) || desk(r.kind, r.agent), mine: r.by ? own : who.owner && (OWNERS.has(r.kind) || (r.kind === "talk" && r.private)), path: own ? r.path : "", title: hide ? "" : r.title, stage: r.stage, tool: r.tool, channel: r.channel, since: r.since, ended: r.ended, ok: r.ok,
      href: r.href || (r.kind === "customer" && r.conversation ? `/inbox/${r.conversation}` : place(r.kind, r.agent)),
      workers, ...(r.part && { part: r.part }),
      conversation: hide ? "" : r.conversation,
      ...(who.talk && !hide && { text: who.owner ? r.text : hideAccessSecrets(ws, r.text), log: r.log }),
    };
  };
  return { team: team.length, desk, busy, hands, place, seen };
}

export function whatsNow(ws: string, who: Who): Now {
  const t = now(), day = t - DAY;
  /** Each place is read by itself: one that cannot be read must not take the others with it. */
  const rows = <T,>(place: string, sql: string, ...args: (string | number)[]): T[] => {
    try {
      return db().prepare(sql).all(ws, ...args) as T[];
    } catch (e) {
      console.error(`now (${place}):`, (e as Error).message);
      return [];
    }
  };
  const count = (place: string, sql: string, ...args: (string | number)[]) => rows<{ n: number }>(place, sql, ...args)[0]?.n ?? 0;
  const { team, desk, busy, hands, place, seen } = eyes(ws, who);
  /** Something that is written down as going on, in the same shape as what runs in memory. */
  const going = (kind: NowKind, id: string, since: number, on: Hand[], x: Partial<NowRun> = {}): NowRun => {
    const workers = hands(on);
    return { id, kind, who: busy(workers) ?? desk(kind), mine: false, path: "", title: "", stage: "", tool: "", channel: "", since, ended: 0, ok: true, href: place(kind), workers, conversation: "", ...x };
  };

  // The team, and what is being made for someone who pressed a button.
  const running = (board.get(ws) ?? []).filter((r) => !r.ended || (r.kind === "customer" && t - r.ended < LINGER)).map((r) => seen({ ...r, ended: 0 }));

  // The site our designer builds (it goes on for most of an hour, and through a restart).
  type Page = { id: string; status: string; stage: string; ask: string; seen: number; created_at: number; updated_at: number };
  const site = rows<Page>("site", "SELECT id, status, stage, ask, seen, created_at, updated_at FROM site_pages WHERE workspace_id = ? AND status IN ('making','ready','live','failed') ORDER BY version DESC LIMIT 6");
  for (const p of site) if (p.status === "making") running.push(going(p.ask ? "siteChange" : "site", p.id, p.created_at, onSite(p.stage), { title: line(p.ask) }));

  // The film our director makes, the same way.
  type FilmRow = { id: string; status: string; stage: string; ask: string; media_id: string; created_at: number; updated_at: number };
  const films = rows<FilmRow>("films", "SELECT id, status, stage, ask, media_id, created_at, updated_at FROM films WHERE workspace_id = ? AND updated_at > ? ORDER BY created_at DESC LIMIT 6", day);
  for (const f of films) if (f.status === "making") running.push(going("clips", f.id, f.created_at, onFilm(f.stage), { title: line(f.ask), href: "/studio#reel" }));

  // The posts and stories she makes one by one.
  type PosterRow = FilmRow & { format: string; from_id: string };
  const posters = rows<PosterRow>("posters", "SELECT id, status, stage, format, from_id, ask, media_id, created_at, updated_at FROM posters WHERE workspace_id = ? AND updated_at > ? ORDER BY created_at DESC LIMIT 12", day);
  for (const p of posters) if (p.status === "making") running.push(going("post", p.id, p.created_at, onPoster(p.stage, !!p.from_id), { title: line(p.ask), href: `/studio#${p.format}` }));

  // The logo our designer draws.
  type LogoRow = { id: string; from_id: string; status: string; stage: string; ask: string; chosen: number; seen: number; created_at: number; updated_at: number };
  const logos = rows<LogoRow>("logos", "SELECT id, from_id, status, stage, ask, chosen, seen, created_at, updated_at FROM logos WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 4");
  for (const l of logos) if (l.status === "making") running.push(going("logo", l.id, l.created_at, onLogo(l.stage, !!l.from_id), { title: line(l.ask) }));

  // What the system goes on with by itself once it was started; after a restart too.
  type Job = { id: string; title: string; at: number };
  const live = (kind: NowKind) => along.get(`${ws}:${kind}`)?.workers ?? [];
  const jobs = (kind: NowKind, sql: string, since: number, x: Partial<NowRun> = {}) => {
    for (const r of rows<Job>(kind, sql, since)) running.push(going(kind, r.id ?? kind, r.at, live(kind), { title: line(r.title ?? ""), ...x }));
  };
  for (const r of rows<{ stage: string; at: number }>("setup", "SELECT stage, started_at AS at FROM onboarding_jobs WHERE workspace_id = ? AND status = 'running' AND started_at > ?", day))
    running.push(going("setup", "setup", r.at, [], { stage: r.stage && `welcome.stage.${r.stage}` }));
  for (const r of rows<{ parts: string; at: number }>("starter", `SELECT parts, updated_at AS at FROM starter_kits WHERE workspace_id = ? AND parts LIKE '%"running"%' AND updated_at > ?`, day))
    running.push(going("starter", "starter", r.at, firstThings(JSON.parse(r.parts) as Record<string, string>, live("starter"))));
  jobs("import", "SELECT 'import' AS id, url AS title, started_at AS at FROM site_imports WHERE workspace_id = ? AND status = 'running' AND started_at > ?", day);
  // It ends with a restart, and nothing writes that down: after half an hour nobody is on it any more.
  jobs("check", "SELECT 'check' AS id, '' AS title, updated_at AS at FROM site_checks WHERE workspace_id = ? AND status = 'running' AND updated_at > ?", t - HOUR / 2);
  jobs("training", "SELECT 'training' AS id, '' AS title, created_at AS at FROM twin_replicas WHERE workspace_id = ? AND status = 'training' AND created_at > ?", day, { stage: "now.stage.training", path: "/api/twin/training" });
  jobs("twin", "SELECT id, script AS title, created_at AS at FROM twin_videos WHERE workspace_id = ? AND status = 'generating' AND created_at > ?", day);

  // What goes out to people: posts, a message to all customers, calls.
  type Post = { id: string; media_id: string; caption: string; targets: string; status: string; publish_at: number; kind: string | null; title: string | null };
  /** A post is known by its name, or by its first words; it is led to where it can be seen. */
  const titled = (p: Post) => line(named((p.title ?? "").replace(/ \(\d+\/\d+\)$/, "")) || p.caption);
  const shown = (p: Post) => (p.kind ? `/gallery?see=media:${p.media_id}` : "/social");
  const posts = rows<Post>("posts", "SELECT p.id, p.media_id, p.caption, p.targets, p.status, p.publish_at, m.kind, m.title FROM social_posts p LEFT JOIN media m ON m.id = p.media_id WHERE p.workspace_id = ? AND p.publish_at > ? ORDER BY p.publish_at LIMIT 60", day);
  for (const p of posts) if (p.status === "publishing" && t - p.publish_at < HOUR) running.push(going("publish", p.id, p.publish_at, alone("publish"), { title: titled(p) }));
  for (const b of rows<{ id: string; body: string; status: string; created_at: number }>("broadcasts", "SELECT id, body, status, created_at FROM broadcasts WHERE workspace_id = ? AND status IN ('pending','sending') ORDER BY created_at LIMIT 5"))
    running.push(going("broadcast", b.id, b.created_at, b.status === "pending" ? [] : alone("broadcast"), { title: line(b.body), stage: b.status === "pending" ? "now.stage.approval" : "" }));
  type Call = { id: string; to_name: string; goal: string; status: string; due_at: number; question: string; answer: string | null };
  const calls = who.owner ? rows<Call>("calls", "SELECT id, to_name, goal, status, due_at, question, answer FROM errands WHERE workspace_id = ? AND status IN ('queued','calling') ORDER BY due_at LIMIT 10") : [];
  for (const c of calls) if (c.status === "calling") running.push(going("call", c.id, c.due_at, [], { title: line(c.to_name || c.goal) }));

  const waiting = ([
    { kind: "question", n: calls.filter((c) => c.status === "calling" && c.question && c.answer === null).length, href: place("call") },
    { kind: "site", n: site.some((p) => p.status === "ready" && !p.seen) ? 1 : 0, href: "/site" },
    { kind: "logo", n: who.owner && logos[0]?.status === "ready" && logos[0].chosen === -1 && !logos[0].seen && t - logos[0].updated_at < 7 * 24 * HOUR ? 1 : 0, href: "/brand" },
    { kind: "transcript", n: count("transcripts", "SELECT count(*) AS n FROM videos WHERE workspace_id = ? AND status = 'check'"), href: "/studio#video" },
    { kind: "people", n: count("people", "SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND mode = 'human'"), href: "/inbox" },
    { kind: "bookings", n: count("bookings", "SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND status = 'pending' AND starts_at > ?", t), href: "/calendar" },
    { kind: "payments", n: who.owner && bizPaymentsOn() && pdb() ? count("payments", "SELECT count(*) AS n FROM biz_pay_requests WHERE workspace_id = ? AND claim <> '' AND cancelled = 0") : 0, href: "/payments" },
    { kind: "outbox", n: count("outbox", "SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND status IN ('pending','failed')"), href: "/outbox" },
    { kind: "reviews", n: count("reviews", "SELECT count(*) AS n FROM review_drafts WHERE workspace_id = ? AND status = 'drafted'"), href: "/social#reviews" },
    { kind: "decisions", n: (who.owner && who.decisions) || 0, href: "/decisions" },
  ] satisfies NowWait[]).filter((w) => w.n > 0);

  const next: NowNext[] = posts.filter((p) => p.status === "scheduled" || (p.status === "ready" && p.publish_at > t)).map((p) => ({ kind: p.kind === "video" ? "video" : "post", title: titled(p), at: p.publish_at, href: shown(p), where: places(p.targets) }));
  if (who.owner) {
    for (const c of calls) if (c.status === "queued") next.push({ kind: "call", title: line(c.to_name || c.goal), at: c.due_at, href: place("call"), where: [] });
    for (const c of rows<{ name: string; phone: string; due_at: number }>("callbacks", "SELECT name, phone, due_at FROM lead_callbacks WHERE workspace_id = ? AND status = 'queued' ORDER BY due_at LIMIT 5"))
      next.push({ kind: "callback", title: c.name || c.phone, at: c.due_at, href: "/inbox", where: [] });
    // A routine says what the owner wants done: for their eyes only.
    for (const r of rows<{ agent_id: string; name: string; next_run_at: number }>("routines", "SELECT agent_id, name, next_run_at FROM routines WHERE workspace_id = ? AND enabled = 1 ORDER BY next_run_at LIMIT 5"))
      next.push({ kind: "routine", title: line(r.name), at: r.next_run_at, href: place("routine", r.agent_id), where: [] });
  }

  // What is over, as it was written down. Begun before this start of the system and never ended: the restart cut it off.
  type Work = { id: string; user_id: string; kind: NowKind; agent: string; private: number; title: string; path: string; href: string; began_at: number; ended_at: number; ok: number; error: string };
  const works = rows<Work>("works", "SELECT id, user_id, kind, agent, private, title, path, href, began_at, ended_at, ok, error FROM works WHERE workspace_id = ? AND began_at > ? AND (ended_at > 0 OR began_at < ?) ORDER BY began_at DESC LIMIT 60", day, STARTED).filter((w) => who.owner || w.kind !== "call");
  const done: NowDone[] = works.map((w) => {
    const r = seen({ ...w, ws, by: w.user_id, private: !!w.private, since: w.began_at, ended: w.ended_at || STARTED, ok: !!w.ok, stage: "", tool: "", channel: "", workers: [], conversation: "", text: "", log: [] });
    return { id: r.id, kind: r.kind, who: r.who?.name ?? "", mine: r.mine, path: r.path, title: r.title, at: r.ended, ok: r.ok, href: r.href, ...(r.mine && w.error && { error: w.error }), ...(!w.ended_at && { cut: true }) };
  });
  const other = { who: "", mine: false, path: "" };
  for (const p of posts) if (p.status === "published" || p.status === "failed") done.push({ ...other, id: p.id, kind: "publish", title: titled(p), at: p.publish_at, ok: p.status === "published", href: p.status === "published" ? shown(p) : "/social" });
  for (const p of site) if (p.status !== "making" && p.updated_at > day) done.push({ ...other, id: `${p.id}:${p.status}`, kind: p.ask ? "siteChange" : "site", title: line(p.ask), at: p.updated_at, ok: p.status !== "failed", href: "/site" });
  for (const f of films) if (f.status !== "making") done.push({ ...other, id: `${f.id}:${f.status}`, kind: "clips", title: line(f.ask), at: f.updated_at, ok: f.status === "ready", href: f.media_id ? `/gallery?see=media:${f.media_id}` : "/studio#reel" });
  for (const p of posters) if (p.status !== "making") done.push({ ...other, id: `${p.id}:${p.status}`, kind: "post", title: line(p.ask), at: p.updated_at, ok: p.status === "ready", href: p.media_id ? `/gallery?see=media:${p.media_id}` : `/studio#${p.format}` });
  for (const l of logos) if (l.status !== "making" && l.updated_at > day) done.push({ ...other, id: `${l.id}:${l.status}`, kind: "logo", title: line(l.ask), at: l.updated_at, ok: l.status === "ready", href: "/brand" });
  // What this person asked for is all there, however much went on since; of the rest the newest.
  done.sort((a, b) => b.at - a.at);
  const rest = done.filter((d) => !d.mine).slice(0, 8);

  return {
    at: t,
    team,
    // The owner's own request first, then whatever began last.
    running: running.sort((a, b) => Number(b.kind === "talk") - Number(a.kind === "talk") || b.since - a.since),
    waiting,
    next: next.sort((a, b) => a.at - b.at).slice(0, 6),
    done: done.filter((d) => d.mine || rest.includes(d)).slice(0, 24),
  };
}
const places = (json: string): string[] => {
  try {
    const list = JSON.parse(json) as unknown;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

// ---- A talk with the team on the screen ------------------------------------------------------

/** Written down when it is asked, and struck out when it is answered: a page that was left, or a restart, loses nothing. */
export const asks = (ws: string, conversation: string, user: string, words: string) =>
  db().prepare("INSERT INTO talks (conversation_id, workspace_id, user_id, asking, asked_at, error) VALUES (?,?,?,?,?,'') ON CONFLICT(conversation_id) DO UPDATE SET asking = excluded.asking, asked_at = excluded.asked_at, error = ''").run(conversation, ws, user, words, now());
export const answered = (conversation: string, words: string) => db().prepare("UPDATE talks SET asking = '', error = '' WHERE conversation_id = ? AND asking = ?").run(conversation, words);
export const notAnswered = (conversation: string, words: string, why: string) => db().prepare("UPDATE talks SET error = ? WHERE conversation_id = ? AND asking = ?").run(why, conversation, words);

/**
 * The last talk this person had with one agent (or with the business brain: null) on the screen: it stands there again when they come back. It goes on for
 * a day, like the one on WhatsApp, as long as it is not a very long one; after that it is still there to read, and the
 * next words begin a new one.
 */
export function lastTalk(ws: string, agent: string | null, user: string, owner: boolean): Omit<LastTalk, "messages"> | null {
  const c = db().prepare(
    `SELECT c.id, max(c.updated_at, coalesce(t.asked_at, 0)) AS at, coalesce(t.asking, '') AS asking, coalesce(t.asked_at, 0) AS asked_at, coalesce(t.error, '') AS error, (SELECT count(*) FROM messages m WHERE m.conversation_id = c.id) AS n
     FROM conversations c LEFT JOIN talks t ON t.conversation_id = c.id
     WHERE c.workspace_id = ? AND c.agent_id IS ? AND c.kind = ? AND c.channel = 'web' AND c.updated_at > ? AND (t.user_id = ? ${owner ? "OR (t.user_id IS NULL AND c.owner_private = 1)" : "AND c.owner_private = 0"})
     ORDER BY at DESC LIMIT 1`
  ).get(ws, agent, agent ? "agent" : "brain", now() - 30 * DAY, user) as { id: string; at: number; asking: string; asked_at: number; error: string; n: number } | undefined;
  if (!c || (!c.n && !c.asking)) return null;
  const run = (board.get(ws) ?? []).find((r) => r.conversation === c.id);
  return {
    id: c.id, at: c.at, open: now() - c.at < DAY && c.n < LONG, asking: c.asking, error: c.error,
    // Asked before this start of the system, and nobody is on it: the answer was cut off in the middle.
    cut: !!c.asking && !c.error && c.asked_at < STARTED && !(run && !run.ended),
    run: run ? eyes(ws, { owner, user, talk: true }).seen(run) : null,
  };
}
/** Messages in a talk (tools counted) after which the next words begin a new one: the whole of it is read again at every answer. */
const LONG = 80;

/** The owner has opened what waited for them: it stays where it is until they decide, and the bar stops calling. */
export const SEEN = { logo: "logos", site: "site_pages" } as const;
export const markSeen = (ws: string, kind: keyof typeof SEEN, id: string) => db().prepare(`UPDATE ${SEEN[kind]} SET seen = 1 WHERE id = ? AND workspace_id = ? AND status = 'ready'`).run(id, ws).changes > 0;
