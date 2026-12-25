/**
 * The director at work, in the background: a conversation that makes the film (method.ts, tools.ts), then someone who has
 * never seen it says what they see, and the director goes over it once more with that in hand. Every word and every
 * second is tried by code (check.ts) before the film is shot, mixed and put into the owner's gallery. Everything is
 * written down after every tool (store.ts), so a restart goes on from there. Held by a purse of its own, like a page.
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { apart } from "../../atWork";
import { db, logActivity, newId, now } from "../../db";
import { UserError } from "../../errors";
import { generateStructured, isBudgetStop } from "../../llm";
import { wsText } from "../../locale";
import { assertAi, assertMedia, workspacePlan } from "../../plans";
import { givenNote } from "../../../shared/profile";
import type { FilmRoom } from "../../../shared/studio";
import { thinking } from "../atelier/brain";
import type { Fault } from "../atelier/browser";
import { canDraw, drawFor } from "../atelier/draw";
import { inTurn } from "../atelier/job";
import { layLogo, saysLogo } from "../atelier/logo";
import { canLift } from "../atelier/lift";
import { NO_FILES, type Picture } from "../atelier/page";
import { aiChoice, dropPicture, factsOf, keepPicture, localeOf, ourOwn, photosOf, pictureData, picturesOf, toldOf } from "../atelier/store";
import { conversation } from "../atelier/talk";
import { saysFaults } from "../atelier/tools";
import { setCap, used, withBudgetScope } from "../economy/budget";
import { ownerEmail, writeToOwner } from "../ownerline";
import { mailConfigured, sendMail } from "../../mailer";
import { getMedia, mediaDir, mediaPath } from "../studio";
import { seeOnce } from "../visual/see";
import { ENV } from "../../env";
import { canDepth, depthOf } from "./depth";
import { FRESH_EYES, method } from "./method";
import { sheet, shoot, type Shot } from "./screen";
import { compose, PIECES } from "./compose";
import { mix } from "./sound";
import { filmsBeingMade, filmsOf, forgetFilms, getFilm, ideasElsewhere, MONTH, newFilm, saveFilm, type Film, type FilmStage } from "./store";
import { filmTools, goOver, musicOf, reelOf, type FilmDesk } from "./tools";
import { getTrack, composerReady, trackPath } from "../studio/music";

/** How long a film may be, in seconds. */
const LONG: [number, number] = [10, 20];

// ---- Whom he works for, and what it may cost ------------------------------------------------------------------------

/** Nobody, unless STUDIO_REEL is set. "own": the platform owner's own business. "paying": whoever is on a plan too. Everybody else has the reel as it was. */
export function filmsOn(ws: string) {
  const to = process.env.STUDIO_REEL ?? "";
  if (!/^(own|paying)$/.test(to)) return false;
  const { plan, trial } = workspacePlan(ws);
  return ourOwn(ws) || (to === "paying" && plan !== "free" && plan !== "personal" && !trial);
}
/** What one film may cost us in dollars, its pictures included. */
const WHOLE = () => Math.min(Number(process.env.REEL_USD) || 2, Number(process.env.BUDGET_TASK_USD) || Infinity);
/** New pictures one film may have made, thrown away ones included. */
const PICTURES = () => Number(process.env.REEL_PICTURES) || 6;
/** Films of one business in 30 days (REEL_MONTH: starter, pro, business), and what all films together may cost in a calendar month. */
const monthly = (ws: string) => {
  const [starter, pro, business] = (process.env.REEL_MONTH || "2,5,12").split(",").map((x) => Number(x) || 0), { plan } = workspacePlan(ws);
  return ourOwn(ws) ? Math.max(starter, pro, business) : (plan === "business" ? business : plan === "pro" ? pro : starter) ?? 0;
};
const EVERYBODY = () => Number(process.env.REEL_ALL_USD ?? 30) || 0;
const taskOf = (f: Pick<Film, "id">) => `film:${f.id}`;
/** A film that is being made holds all it may take. */
const spentByAll = (but = "") => {
  const r = db().prepare("SELECT sum(CASE state WHEN 'settled' THEN cost_usd WHEN 'reserved' THEN est_usd ELSE 0 END) AS usd FROM budget_ledger WHERE month = ? AND task LIKE 'film:%' AND task != ?").get(new Date(now()).toISOString().slice(0, 7), but) as { usd: number | null };
  return filmsBeingMade().filter((f) => taskOf(f) !== but).reduce((n, f) => n + Math.max(0, WHOLE() - used("task", f.ws, { task: taskOf(f) })), r.usd ?? 0);
};
/** Films this business may still ask for now. */
export function filmsLeft(ws: string) {
  if (!filmsOn(ws)) return 0;
  const mine = filmsOf(ws).filter((f) => f.created > now() - MONTH), fell = mine.filter((f) => f.status === "failed").length;
  // Tries that failed are ours, up to three of them.
  if (fell >= 3 || EVERYBODY() - spentByAll() < WHOLE()) return 0;
  return Math.max(0, monthly(ws) - (mine.length - fell));
}
/** What the screen says about it: whether the director makes this business's reels, how many are left, and the one he is at. */
export const filmRoom = (ws: string): FilmRoom => {
  const last = filmsOf(ws)[0];
  return { on: filmsOn(ws), left: filmsLeft(ws), now: last?.status === "making" ? { id: last.id, idea: ideaOf(last.plan) } : null, last: last && last.status !== "making" && last.updated > now() - 86_400_000 ? { id: last.id, ok: last.status === "ready", media: last.media } : null };
};
const ideaOf = (plan: string) => {
  try {
    return String((JSON.parse(plan) as { idea?: string }).idea ?? "").trim();
  } catch {
    return "";
  }
};

// ---- His desk --------------------------------------------------------------------------------------------------------

const STAGE: Record<string, FilmStage> = { plan: "idea", look_up: "idea", listen: "music", compose: "music", score: "music", see_letters: "building", make_picture: "pictures", cut_out: "pictures", touch_up: "pictures", see_picture: "pictures", mark_front: "pictures", write_film: "building", edit_film: "building", look: "looking", hand_in: "trying" };
/** What the stage needs of a picture beside itself lies with it, under a name no tool shows. */
const own = (id: string) => picturesOf(id).filter((p) => !p.name.startsWith("."));

function deskOf(f: Film): FilmDesk {
  const { ws, id } = f, at = () => getFilm(ws, id)!, page = { id, ws }, told = toldOf(ws);
  let made = 0, fell = 0;
  const find = (name: string) => picturesOf(id).find((p) => p.name === name), data = (name: string) => { const p = find(name); return p ? pictureData(ws, p.file) : null; };
  const forget = (name: string) => [`.depth ${name}`, `.front ${name}`].forEach((n) => find(n) && dropPicture(page, n));
  const aside = (name: string, png: Buffer, p: Picture) => keepPicture(page, { name, w: p.w, h: p.h, mime: "image/png", origin: p.origin, about: "" }, png);
  return {
    wish: { look: "", far: 3 }, facts: factsOf(ws), told, mayUseOwner: aiChoice(ws) === "me", seconds: LONG,
    given: [f.ask, told?.about, JSON.stringify(told?.content?.brief ?? ""), JSON.stringify(told?.profile ?? "")].join(" "),
    draw: f.draw && canDraw() ? async (d) => (made++ >= PICTURES() ? { ok: false, why: `this film has had its ${PICTURES()} pictures. Go on with the ones you have.` } : drawFor(ws, id, d)) : null,
    files: () => NO_FILES, write: () => {},
    pictures: () => own(id), data,
    keep: (p, d) => (forget(p.name), keepPicture(page, p, d)),
    drop: (name) => (forget(name), dropPicture(page, name)),
    plan: () => at().plan, setPlan: (plan) => saveFilm(id, { plan }),
    film: () => at().film, setFilm: (film) => saveFilm(id, { film }),
    scored: () => at().score, setScore: (score) => saveFilm(id, { score }),
    music: () => at().music.flatMap((track) => { const t = getTrack(ws, track.id), file = t && trackPath(t); return file && fs.existsSync(file) ? [{ track, file }] : []; }),
    pieces: () => Math.max(0, PIECES() - at().music.length - fell),
    compose: composerReady() ? async (a) => {
      const r = await compose(ws, a);
      if (r.ok) saveFilm(id, { music: [...at().music, r.track] });
      else fell++;
      return r;
    } : null,
    setCaption: (caption) => saveFilm(id, { caption }),
    setFront: (name, grey) => aside(`.front ${name}`, grey, find(name)!),
    shots: async () => {
      const film = at().film, out: Shot[] = [];
      for (const p of own(id)) {
        // Only what the film names: how far everything is in a picture takes a second to work out.
        const d = film.includes(p.name) ? data(p.name) : null;
        if (!d) continue;
        out.push({ name: p.name, mime: p.mime, cut: !!p.cut, data: () => d });
        if (p.cut) continue;
        if (!find(`.depth ${p.name}`)) {
          const grey = await depthOf(d);
          if (grey) aside(`.depth ${p.name}`, grey, p);
        }
        for (const n of [`.depth ${p.name}`, `.front ${p.name}`]) {
          const x = data(n);
          if (x) out.push({ name: n, mime: "image/png", cut: false, data: () => x });
        }
      }
      return out;
    },
    show: (image) => seeOnce(ws, image),
  };
}

/** The photos picked for this film, or else all the owner gave for their site; as they are, without what a phone writes into them (where, when). None when they asked for a film without pictures. */
async function layOut(f: Film) {
  const sharp = (await import("sharp")).default, there = new Set(picturesOf(f.id).map((p) => p.media).filter(Boolean)), site = photosOf(f.ws);
  const kinds = { me: "the owner", place: "their place", work: "their work", product: "something they sell" } as const, names = new Set(own(f.id).map((p) => p.name));
  const all = [...f.photos.map((id) => ({ id, kind: site.find((p) => p.id === id)?.kind ?? ("work" as const), about: site.find((p) => p.id === id)?.about ?? "", picked: true })), ...(f.draw && !f.photos.length ? site.map((p) => ({ ...p, picked: false })) : [])].slice(0, 12);
  for (const p of all) {
    const m = getMedia(f.ws, p.id);
    if (!m || there.has(p.id)) continue;
    let n = 1;
    while (names.has(`${p.kind}-${n}`)) n++;
    const name = `${p.kind}-${n}`;
    try {
      const r = await sharp(mediaPath(m)).rotate().resize(2200, 2400, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88, effort: 4 }).toBuffer({ resolveWithObject: true });
      keepPicture(f, { name, w: r.info.width, h: r.info.height, mime: "image/webp", origin: "owner", face: p.kind === "me", sold: p.kind === "product", about: `${p.picked ? "picked by the owner for this film" : kinds[p.kind]}${p.about ? `: ${p.about}` : ""}` }, r.data, p.id);
      names.add(name);
    } catch (e) {
      console.warn("[film] photo:", f.ws, (e as Error).message);
    }
  }
}

// ---- What he is told -------------------------------------------------------------------------------------------------

function brief(f: Film, d: FilmDesk) {
  const x = d.facts, t = d.told, b = t?.content.brief, said = (k: string, v?: string) => (v?.trim() ? `${k}: ${v.trim()}\n` : ""), photos = d.pictures().filter((p) => p.origin === "owner");
  return `THE BUSINESS
${said("Name", x.name)}${said("About, in the owner's words", t?.about)}${t ? said("Not a shop", givenNote(t.profile)) : ""}${said("Their story", b?.story)}${said("What people say or fear", b?.praise)}${said("What is different here", b?.different)}${said("A small thing they always do", b?.detail)}${said("Where", [x.address, x.area].filter(Boolean).join(" | "))}${said("Hours", x.hours)}${said("Phone", x.phone)}Services:
${x.services.map((s) => `  - ${[s.name, s.price || "no price told", s.duration, s.notes].filter(Boolean).join(" | ")}`).join("\n") || "  none told"}
${photos.length ? `Photos the owner sent (see_picture shows them, up to nine at once): ${photos.map((p) => `${p.name} (${p.about}, ${p.w}x${p.h})`).join(", ")}.` : "The owner sent no photos: nobody in a picture may be taken for the owner."}
New pictures: ${d.draw ? `yes, up to ${PICTURES()} in all.` : "no."}${saysLogo(f.ws, d.pictures(), "film")}

WHAT THE OWNER WANTS THE FILM TO BE ABOUT, IN THEIR OWN WORDS:
"${f.ask}"
It comes before your own taste; how it is done is yours.`;
}
function asLeft(f: Film, d: FilmDesk) {
  const p = getFilm(f.ws, f.id)!;
  return `THE DESK, AS IT IS NOW
Your plan:
${p.plan || "(none yet)"}

Music: ${p.score ? JSON.stringify(p.score) : "(none laid yet)"}${p.music.length ? `\nWritten for this film: ${p.music.map((t) => `${t.id} (${t.says})`).join("; ")}` : ""}

Pictures: ${d.pictures().map((x) => `${x.name} (${x.w}x${x.h}, ${{ owner: "the owner's photo", trimmed: "the owner's photo, cut out or touched up", drawn: "made for this film", "from-owner": "made out of the owner's photo", brand: "the logo" }[x.origin]}${x.cut ? ", cut out" : ""}${picturesOf(f.id).some((q) => q.name === `.front ${x.name}`) ? ", who stands in front is marked" : ""})`).join(", ") || "none"}

The film:
${p.film || "(nothing written yet)"}`;
}

// ---- Someone who has never seen it -----------------------------------------------------------------------------------

const Eyes = z.object({ stop: z.string(), story: z.string(), moment: z.string().describe("or empty"), wow: z.number().describe("1 to 10"), bored: z.string().describe("or empty"), broken: z.array(z.string()), machine: z.array(z.string()), words: z.array(z.string()), change: z.array(z.string()) });
export type FilmEyes = z.infer<typeof Eyes>;
async function freshEyes(f: Film, d: FilmDesk): Promise<FilmEyes> {
  const r = await reelOf(d), n = 30, half = (from: number) => (s: number) => Array.from({ length: n / 2 }, (_, i) => ((from + i) * (s - 0.2)) / (n - 1));
  const sheets = [await sheet(r, half(0), { across: 5 }), await sheet(r, half(n / 2), { across: 5 })].map((x) => ({ mime: "image/jpeg" as const, data: x.jpg.toString("base64") }));
  return thinking((model) => generateStructured({ workspaceId: f.ws, feature: "film:eyes", model, schema: Eyes, system: FRESH_EYES(d.facts.locale), prompt: `${n} moments of the film, from its first frame to its last; the second sheet goes on where the first ends.`, images: sheets, effort: "medium", task: "long", maxTokens: 12_000, minTokens: 6_000 }));
}
export const saysEyes = (e: FilmEyes) => `Someone who had never seen the film, nor your plan, looked at it:
Would it have stopped them: ${e.stop}
What happens in it, as they see it: ${e.story}
The moment they would show a friend: ${e.moment || "none"}
How good it is: ${e.wow} of 10
${e.bored.trim() ? `Where they were bored: ${e.bored}\n` : ""}${(["broken", "machine", "words", "change"] as const).filter((k) => e[k].length).map((k) => `${{ broken: "Looks like an accident", machine: "Looks made by a machine, or taken from a template", words: "Words", change: "What would lift it most" }[k]}:\n${e[k].map((x) => `- ${x}`).join("\n")}`).join("\n")}`;

// ---- The work --------------------------------------------------------------------------------------------------------

class Stopped extends Error {}
const STEPS = { build: 70, again: 40, repair: 15 } as const, UNTIL = { build: 0.62, repair: 0.7, again: 0.95, last: 1 } as const;
const has = (f: Fault[], ...levels: Fault["level"][]) => f.some((x) => levels.includes(x.level)), flaws = (f: Fault[]) => f.filter((x) => x.level === "fix").length;
const tried = async (d: FilmDesk): Promise<Fault[]> => {
  if (!d.film().trim()) return [{ level: "stop", what: "there is no film yet" }];
  try {
    return await goOver(d);
  } catch (e) {
    return [{ level: "stop", what: `it does not run: ${(e as Error).message}` }];
  }
};
/** What there is to show when the work has ended: broken, or left in the middle with more flaws than the version before it, it is that version. */
async function standing(f: Film, d: FilmDesk, whole: boolean, found?: Fault[]): Promise<Fault[]> {
  const faults = found ?? (await tried(d)), p = getFilm(f.ws, f.id);
  if (!p?.stood || !(has(faults, "stop") || (!whole && flaws(faults) > flaws(p.faults)))) return faults;
  saveFilm(f.id, { film: p.stood.film, score: p.stood.score });
  return tried(d);
}

async function make(f: Film) {
  const { ws, id } = f, purse = WHOLE();
  // Cut off while it was being shot: only that is left.
  if (f.stage === "shooting") return finish(f, deskOf(f), f.faults);
  // Once there is a plan the photos are there, but for those the director put away.
  if (!f.plan) await layOut(f).then(() => layLogo(f));
  const d = Object.assign(deskOf(f), { lift: await canLift() }), gone = () => used("task", ws, { task: taskOf(f) }) / purse;
  let round: FilmStage | null = null, last = "";
  const tools = inTurn(filmTools(d), (name) => {
    if (!getFilm(ws, id)) throw new Stopped("the film was deleted");
    last = name;
    if (STAGE[name]) saveFilm(id, { stage: round ?? STAGE[name] });
  });
  const system = method({ locale: d.facts.locale, seconds: LONG, pictures: !!d.draw, ownerPhotos: d.pictures().some((p) => p.origin === "owner"), mayUseOwner: d.mayUseOwner, depth: canDepth(), lift: !!d.lift, music: !!d.compose, used: ideasElsewhere(ws, d.facts.locale), room: "What you may still spend is told to you after every answer, your thinking counted in. Ask for several things in one answer where they do not wait for each other." });
  const talk = (part: keyof typeof STEPS, o: { say: string; until: number; first?: boolean }) =>
    conversation({
      ws, feature: "film:make", system, tools, purse, gone, until: o.until, last: () => last, steps: STEPS[part], effort: part === "repair" ? "medium" : "high", open: `${brief(f, d)}\n\n${o.say}`, first: !!o.first,
      desk: (sat) => `${asLeft(f, d)}\n\n${sat ? "All of this is your own work. You got up for a moment, and what you saw and thought before is no longer in front of you: look at the film, then go on with what is asked above." : "Now do what is asked above."}`,
    });
  const settle = async (share: number, ...levels: Fault["level"][]) => {
    let faults = await tried(d);
    for (let i = 0; i < 2 && has(faults, ...levels) && gone() < share; i++) {
      if ((await talk("repair", { until: share, say: `THE FILM WAS GONE OVER BEFORE IT IS SHOWN TO THE OWNER, AND THIS WAS FOUND:\n${saysFaults(faults)}\n\nPut it right without losing what the film is. Look at what you changed, then hand_in.` })) === null) break;
      faults = await tried(d);
    }
    return faults;
  };
  const start = getFilm(ws, id);
  if (!start) throw new Stopped("the film was deleted");
  if (!start.eyes) {
    const going = !!(start.plan || start.film);
    await talk("build", { first: !going, until: UNTIL.build, say: going ? "You were interrupted in the middle of this film. Go on from here until hand_in says everything works and you would sign it." : "Make this business's film. You are finished when hand_in says everything works and you would sign it." });
    if (!d.film().trim()) throw new Error("the director ended without a film");
    const faults = await settle(UNTIL.repair, "stop"), p = getFilm(ws, id)!;
    saveFilm(id, { faults, ...(has(faults, "stop") ? {} : { stood: { film: p.film, score: p.score } }) });
  }
  round = "eyes";
  saveFilm(id, { stage: "eyes" });
  const before = getFilm(ws, id)!;
  let eyes = before.eyes ? (JSON.parse(before.eyes) as FilmEyes) : null;
  if (!eyes && !has(before.faults, "stop")) {
    eyes = await freshEyes(f, d).catch((e) => {
      if (!isBudgetStop(e)) console.warn("[film] eyes:", ws, (e as Error).message);
      return null;
    });
    if (eyes) saveFilm(id, { eyes: JSON.stringify(eyes) });
  }
  let faults: Fault[];
  if (eyes) {
    round = "again";
    const left = before.faults.filter((x) => x.level !== "note");
    const whole = await talk("again", { until: UNTIL.again, say: `${saysEyes(eyes)}${left.length ? `\n\nAND WHEN THE FILM WAS GONE OVER, THIS WAS FOUND (put it right in the same round):\n${saysFaults(left)}` : ""}\n\nOne more round. They saw what a viewer sees: where they did not understand, the film did not say it. Put right first, all in one answer, what an edit puts right. Then take the one or two things that would lift the film most, and be braver there than you were. Look again, then hand_in.` }).catch((e) => {
      if (!isBudgetStop(e)) throw e;
      return false;
    });
    faults = await standing(f, d, !!whole, await settle(UNTIL.last, "stop", "fix"));
  } else faults = await standing(f, d, true, await settle(UNTIL.last, "stop", "fix"));
  await finish(f, d, faults);
}

async function finish(f: Film, d: FilmDesk, faults: Fault[]) {
  const { ws, id } = f, p = getFilm(ws, id);
  if (!p) return;
  if (has(faults, "stop")) {
    console.error("[film] it does not stand:", ws, id, faults.filter((x) => x.level === "stop").map((x) => x.what).join(" | ").slice(0, 800));
    return fail(f, faults);
  }
  for (const x of faults.filter((x) => x.level === "fix")) console.warn("[film] left in it:", ws, id, x.what);
  saveFilm(id, { stage: "shooting", faults });
  const file = `${newId()}.mp4`, out = path.join(mediaDir(ws), file), silent = `${out}.silent.mp4`;
  try {
    const { told } = await shoot(await reelOf(d), silent), music = musicOf(d, p.score?.score ?? null), sound = await mix(silent, out, told.seconds, p.score?.score ?? null, told.sounds, music);
    if (!getFilm(ws, id)) return void fs.rmSync(out, { force: true });
    const media = newId(), title = (ideaOf(p.plan) || p.ask).slice(0, 120);
    db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,'video',?,'video/mp4',?,?,?,?,?)")
      .run(media, ws, file, fs.statSync(out).size, title, p.caption, JSON.stringify({ format: "reel", film: id, seconds: told.seconds, sound, ...(music ? { music: music.track.id } : {}), aiPictures: d.pictures().some((x) => (x.origin === "drawn" || x.origin === "from-owner") && p.film.includes(x.name)) }), now());
    saveFilm(id, { status: "ready", stage: "", media });
    for (const x of picturesOf(id)) dropPicture(f, x.name);
    logActivity(ws, "studio", wsText(ws, "activity.videoCreated", { title: title.slice(0, 60) }), { id: media });
    await tellOwner(ws, music ? "ready" : "mute", media);
  } catch (e) {
    fs.rmSync(out, { force: true });
    throw e;
  } finally {
    fs.rmSync(silent, { force: true });
  }
}
async function fail(f: Film, faults: Fault[]) {
  saveFilm(f.id, { status: "failed", stage: "", faults });
  for (const x of picturesOf(f.id)) dropPicture(f, x.name);
  logActivity(f.ws, "studio", wsText(f.ws, "film.activity.failed"), { film: f.id });
  await tellOwner(f.ws, "failed");
}
/** Where they are: in their WhatsApp conversation with the team, or else by mail. Never throws. */
async function tellOwner(ws: string, news: "ready" | "mute" | "failed", media = "") {
  try {
    const link = `${ENV.publicUrl}${news !== "failed" ? `/gallery?see=media:${media}` : "/studio#reel"}`, text = wsText(ws, `film.tell.${news}`, { link });
    if (await writeToOwner(ws, "studio", text, { recorded: true })) return;
    const to = ownerEmail(ws);
    if (to && mailConfigured()) await sendMail({ to, subject: wsText(ws, "film.tell.subject"), text });
  } catch (e) {
    console.error("[film] telling the owner:", ws, (e as Error).message);
  }
}

// ---- In the background -----------------------------------------------------------------------------------------------

const TRIES = 3, jobs = new Map<string, Promise<void>>();
/** One film at a time on this server: it opens several browsers. */
let queue: Promise<unknown> = Promise.resolve();
export const filmDone = (id: string) => jobs.get(id) ?? Promise.resolve();

function start(f: Film) {
  if (jobs.has(f.id)) return;
  const job = apart(() => {
    const mine = queue.then(async () => {
      const p = getFilm(f.ws, f.id);
      if (!p || p.status !== "making") return;
      try {
        saveFilm(p.id, { tries: p.tries + 1 });
        setCap("task", taskOf(p), WHOLE(), "film");
        await withBudgetScope({ task: taskOf(p) }, () => make(p));
        console.log(`[film] ${p.id}: $${used("task", p.ws, { task: taskOf(p) }).toFixed(2)}`);
      } catch (e) {
        if (e instanceof Stopped) return;
        console.error("[film]", p.ws, p.id, (e as Error).message);
        // Stopped by its budget, or by a fault of ours: if what stands works it is shot, otherwise it is not.
        const q = getFilm(p.ws, p.id);
        if (!q || q.status !== "making") return;
        const d = deskOf(q);
        await (!q.film.trim() ? Promise.reject(e) : q.stage === "shooting" ? finish(q, d, q.faults) : standing(q, d, false).then((faults) => finish(q, d, faults))).catch((x: Error) => fail(q, [{ level: "stop", what: x.message }]));
      } finally {
        setCap("task", taskOf(p), null);
      }
    });
    queue = mine.catch(() => {});
    return mine;
  }).finally(() => jobs.delete(f.id));
  jobs.set(f.id, job);
}

/** The owner's press. */
export function makeFilm(ws: string, o: { ask: string; photos: string[]; draw: boolean }): Film {
  if (!filmsOn(ws)) throw new UserError("err.notFound", undefined, 404);
  assertAi(ws);
  assertMedia(ws);
  if (filmsOf(ws).some((f) => f.status === "making")) throw new UserError("film.err.busy", undefined, 409);
  if (!filmsLeft(ws)) throw new UserError("film.err.month", undefined, 402);
  if (o.photos.some((id) => getMedia(ws, id)?.kind !== "upload")) throw new UserError("err.notFound", undefined, 404);
  forgetFilms(ws);
  const f = newFilm(ws, { ...o, ask: o.ask.trim().slice(0, 2000) });
  start(f);
  return f;
}
/** After a restart: a film that was being made goes on; one that fell three times is given up, and says so. */
export function resumeFilms() {
  const usd = spentByAll();
  if (usd) console.log(`[film] this month, all of them: $${usd.toFixed(2)}`);
  const cut = filmsBeingMade();
  for (const f of cut) f.tries < TRIES ? start(f) : void fail(f, [{ level: "stop", what: "started three times and never finished" }]);
  return cut.length;
}
