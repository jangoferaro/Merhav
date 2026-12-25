/**
 * The music of a film: what the composer is told, what came back as it is measured, and what it costs. The composer is a
 * stand-in here; the music it gives back is made of numbers, so what is measured can be compared with what is there.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tune } from "./tests/fixtures/tune";

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createUserWithWorkspace } = await import("./auth");
const { FIRM, measure } = await import("./modules/reel/measure");
const { compose, opensAt, partsOf, secondsOfAsk, wrongIn } = await import("./modules/reel/compose");
const { lay } = await import("./modules/reel/sound");
const { setMusicFetch } = await import("./modules/studio/music");
type Ask = Parameters<typeof partsOf>[0];

const ASK: Ask = { name: "Two rooms", bpm: 120, sound: ["UK garage, today's club version", "dry rimshot shuffle", "round sub bass", "E minor", "small dark room"], never: ["claps"], parts: [{ name: "Tension", bars: 4, plays: ["only a rimshot and a held bass note"], never: ["full drums"] }, { name: "Drop", bars: 5, plays: ["full drums and bass at once"], opens: true }] };
const sent: { url: string; key: string; body: { model_id: string; prompt?: string; composition_plan: { chunks: { text: string; duration_ms: number; positive_styles: string[]; negative_styles: string[] }[] } } }[] = [];
let answers: (() => Response)[] = [];
const good = () => new Response(new Uint8Array(tune({ bpm: 120, bars: 9, opens: 4 })));
const no = (status: number, body: object) => () => new Response(JSON.stringify(body), { status });
const ledger = (ws: string) => db().prepare("SELECT state, est_usd, cost_usd, send_state FROM budget_ledger WHERE workspace_id = ? ORDER BY at, rowid").all(ws) as { state: string; est_usd: number; cost_usd: number; send_state: string }[];
let n = 0;
const business = () => createUserWithWorkspace(`tune${++n}@example.com`, "Dana", "Zx9!kwpq-Lomt", "האופניים של דפנה", "he", { verified: true }).workspaceId;
beforeEach(() => {
  sent.length = 0;
  answers = [];
  vi.stubEnv("REEL_ELEVENLABS_KEY", "films-only");
  setMusicFetch((async (url: string, init: RequestInit) => (sent.push({ url, key: (init.headers as Record<string, string>)["xi-api-key"], body: JSON.parse(String(init.body)) }), (answers.shift() ?? good)())) as never);
});
afterAll(() => (setMusicFetch(null), vi.unstubAllEnvs()));

describe("what is there, as it is measured", () => {
  const of = async (t: Parameters<typeof tune>[0], o: Parameters<typeof measure>[1]) => {
    const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "tune-")), "a.wav");
    fs.writeFileSync(f, tune(t));
    return measure(f, o).finally(() => fs.rmSync(path.dirname(f), { recursive: true }));
  };
  it("the tempo, the beats and the moment it breaks out, even a little beside what was asked", async () => {
    const step = 60 / 112.4, r = await of({ bpm: 112.4, bars: 10, opens: 4, lead: 0.13 }, { bpm: 114, opens: 8.4 });
    expect(r.bpm).toBeCloseTo(112.4, 0);
    expect(Math.abs(r.drop! - (0.13 + 16 * step))).toBeLessThan(0.03);
    expect(r.grip).toBeGreaterThan(FIRM);
    const laid = lay({ ...r, id: "a", says: "", loud: -14 }, 14, { lands: 7 });
    if ("why" in laid) throw new Error(laid.why);
    expect(laid.beats.drop).toBeCloseTo(7, 2);
  });
  it("one that goes evenly has no such moment, nor has one that was asked for it and did not", async () => {
    const even = await of({ bpm: 96, bars: 8 }, { bpm: 96, opens: null });
    expect([even.drop, Math.round(even.bpm)]).toEqual([null, 96]);
    expect((await of({ bpm: 96, bars: 8 }, { bpm: 96, opens: 10 })).drop).toBeNull();
  });
});

describe("having it written", () => {
  it("in parts of whole bars, the genre in the first, never a voice; and it is paid for by the second", async () => {
    const ws = business(), r = await compose(ws, ASK);
    if (!r.ok) throw new Error(r.why);
    const { url, body } = sent[0], [a, b] = body.composition_plan.chunks;
    expect(url).toContain("/v1/music?output_format=mp3_48000_192");
    expect(sent[0].key).toBe("films-only");
    expect([body.model_id, body.prompt, a.text, a.duration_ms, b.duration_ms]).toEqual(["music_v2_5", undefined, "[Tension]", 8000, 10_000]);
    expect(a.positive_styles).toEqual(expect.arrayContaining([ASK.sound[0], "120 BPM", "instrumental only"]));
    expect(b.positive_styles).not.toContain(ASK.sound[0]);
    for (const c of [a, b]) expect(c.negative_styles).toEqual(expect.arrayContaining(["vocals", "lyrics", "claps"]));
    expect([r.asked, Math.round(r.track.bpm)]).toEqual([8, 120]);
    expect(r.track.drop).toBeCloseTo(8, 1);
    expect(ledger(ws)).toMatchObject([{ state: "settled", cost_usd: 0.045 }]);
    expect(db().prepare("SELECT count(*) AS n FROM music_tracks WHERE workspace_id = ?").get(ws)).toEqual({ n: 1 });
  });
  it("asks for the usual file when the finer one is not in the plan", async () => {
    answers = [no(403, { detail: { message: "output_format mp3_48000_192 needs a larger plan" } }), good];
    expect((await compose(business(), ASK)).ok).toBe(true);
    expect(sent.map((s) => s.url.split("=")[1])).toEqual(["mp3_48000_192", "mp3_44100_128"]);
  });
  it("words that are refused cost nothing and are told apart from an account that may not", async () => {
    const ws = business();
    answers = [no(400, { detail: { status: "bad_composition_plan" } })];
    expect(await compose(ws, ASK)).toMatchObject({ ok: false, why: expect.stringContaining("refuses these words") });
    answers = [no(401, { detail: { status: "invalid_api_key" } })];
    expect(await compose(ws, ASK)).toMatchObject({ ok: false, why: expect.stringContaining("no composer at the moment") });
    answers = [no(429, {})];
    expect(await compose(ws, ASK)).toMatchObject({ ok: false, why: expect.stringContaining("busy") });
    expect(ledger(ws).map((x) => [x.state, x.cost_usd])).toEqual([["released", 0], ["released", 0], ["released", 0]]);
  });
  it("a service that broke off may have been paid: it stays counted. What came back silent is not used", async () => {
    const ws = business();
    answers = [no(503, {})];
    expect(await compose(ws, ASK)).toMatchObject({ ok: false, why: expect.stringContaining("did not answer") });
    expect(ledger(ws)).toMatchObject([{ state: "settled", send_state: "unknown", cost_usd: 0.045 }]);
    answers = [() => new Response(new Uint8Array(48_044).fill(0, 44))];
    expect(await compose(ws, ASK)).toMatchObject({ ok: false, why: expect.stringContaining("cannot be used") });
  });
  it("what cannot be asked for is said before it is paid for", () => {
    expect([secondsOfAsk(ASK), opensAt(ASK), wrongIn(ASK)]).toEqual([18, 8, ""]);
    expect(wrongIn({ ...ASK, parts: [{ ...ASK.parts[0], bars: 1 }, ASK.parts[1]] })).toContain("3 s at least");
    expect(wrongIn({ ...ASK, parts: [ASK.parts[1]] })).toContain("something before it");
    expect(wrongIn({ ...ASK, parts: [ASK.parts[0], { ...ASK.parts[1], bars: 30 }] })).toContain("ring out");
    expect(partsOf({ ...ASK, sound: ["in the style of Burial", "sub bass"] })[0].positive_styles.join()).not.toContain("Burial");
  });
});
