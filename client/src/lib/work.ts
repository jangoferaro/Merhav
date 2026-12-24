import { useEffect, useRef, useState } from "react";
import type { MessageKey } from "@shared/i18n";
import type { NowRun } from "@shared/now";
import { api, noAnswer } from "./api";
import { useI18n } from "./i18n";
import { look, told, useNow, workAt } from "./now";

export type Work = {
  busy: boolean;
  error: string | null;
  setError: (e: string | null) => void;
  /** `body` may be a function: what has to be kept or read before it begins, and then what is sent. */
  start: (body?: object | (() => Promise<object>)) => Promise<void>;
  /** It, on the board: how far it is. */
  run?: NowRun;
};

/**
 * Something on a page that takes a while and does not end when the page is left. Asked for here with `start`, it stands
 * at the top of every page until it is over; whoever comes back, also on another device or the next day, finds it still
 * going on (`busy`), and `done` gets what came of it as if they had waited. `path` is the address it is asked at: by that
 * the page knows its own work again. `late`: what came of it is nowhere else (a draft, a suggestion), so it is also
 * taken when it was over before they came back. `shown`: the place it was asked at is on the screen now; while it is not,
 * the bar at the top tells how it ended.
 */
export function useWork<T = unknown>(path: string, done: (answer: T) => unknown, { late = false, shown = true } = {}): Work {
  const { t } = useI18n(), { now } = useNow();
  const [here, setHere] = useState(false), [error, setError] = useState<string | null>(null);
  const me = useRef({ on: true, done, shown, id: "", past: new Set<string>() }).current;
  me.done = done;
  me.shown = shown;
  useEffect(() => ((me.on = true), () => void (me.on = false)), []);
  const known = (id: string) => told.has(id) || me.past.has(id);
  const mind = (id: string) => {
    if (!id) return;
    me.past.add(id);
    if (me.shown) told.take(id);
  };
  const run = now?.running.find((r) => r.path === path && !known(r.id));
  if (run) me.id = run.id;
  const end = here || run ? undefined : now?.done.find((d) => d.path === path && !known(d.id) && (late || !d.ok || d.id === me.id));
  useEffect(() => {
    if (!end) return;
    // Only the last of them counts: what was asked before it is past.
    for (const d of now!.done) if (d.path === path) mind(d.id);
    if (!end.ok) return setError(end.error || t(end.cut ? "now.cut" : (`now.fail.${end.kind}` as MessageKey)));
    setError(null);
    void api<T>(`/api/now/${end.id}`).then((x) => me.on && me.done(x), () => {});
  }, [end?.id]);

  const start = async (body: object | (() => Promise<object>) = {}) => {
    setHere(true);
    setError(null);
    let id = "";
    try {
      const answer = await api<T>(path, { body: typeof body === "function" ? await (body as () => Promise<object>)() : body, work: (x) => (id = x) });
      // They have gone to another page: it is told at the top, and waits here.
      if (!me.on) return;
      mind(id);
      await me.done(answer);
    } catch (e) {
      if (!me.on) return;
      // The connection broke, not the work (a phone that was locked, say): it goes on, and the board tells how it ends.
      if (noAnswer(e) && (await look(), workAt(path, me.id))) return;
      mind(id);
      setError((e as Error).message);
    } finally {
      if (me.on) setHere(false);
    }
  };
  return { busy: here || !!run, error, setError, start, run };
}
