import { useSyncExternalStore } from "react";
import { ApiError, api, failureText, noAnswer } from "./api";
import { sending } from "./now";

/**
 * Videos on their way from this device to the studio. A video is large and a phone is seldom left alone: so it goes up a
 * few megabytes at a time, and whatever cuts it off (another page, another app, a locked screen, a lost connection, a new
 * version of ours) it goes on from where it was. Until it is there it is also kept on the device itself, so it goes on
 * even after the window was closed, the next time this person is here. Nobody waits for it on any page.
 */
export const VIDEOS = "/api/studio/videos";
const PART = 4 * 1024 * 1024, WEEK = 7 * 864e5;
/** Larger ones are not copied onto the device once more: they are there already, in its own gallery. */
const COPY = 250 * 1024 * 1024;

type Kept = { id: string; /** Whose, and for which business. */ owner: string; name: string; blob: Blob; auto?: string; flip: boolean; /** Its name on the server, once it has one. */ up: string; made: number };
export type Take = Kept & { part: number; state: "line" | "up" | "waits" | "failed"; why: string; kept: boolean };

let takes: Take[] = [], owner = "";
const watching = new Set<() => void>();
const show = (next: Take[]) => {
  takes = next;
  for (const f of watching) f();
};
const change = (id: string, x: Partial<Take>) => show(takes.map((t) => (t.id === id ? { ...t, ...x } : t)));
const of = (id: string) => takes.find((t) => t.id === id);

// ---- On the device ---------------------------------------------------------------------------

/** What this browser does not keep (a private window, no room) is only in this window: no error, `kept` stays false. */
function shelf<T>(how: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return new Promise((done) => {
    try {
      const open = indexedDB.open("takes", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("takes", { keyPath: "id" });
      open.onerror = () => done(undefined);
      open.onsuccess = () => {
        const d = open.result;
        try {
          const tx = d.transaction("takes", how), r = act(tx.objectStore("takes"));
          tx.oncomplete = () => (d.close(), done(r.result));
          tx.onabort = tx.onerror = () => (d.close(), done(undefined));
        } catch {
          d.close();
          done(undefined);
        }
      };
    } catch {
      done(undefined);
    }
  });
}
const keep = async ({ id, owner, name, blob, auto, flip, up, made }: Kept) => (await shelf("readwrite", (s) => s.put({ id, owner, name, blob, auto, flip, up, made }))) !== undefined;
const forgetIt = (id: string) => shelf("readwrite", (s) => s.delete(id));

// ---- On the way ------------------------------------------------------------------------------

/** One part. It ends also when nothing moves any more: a phone that was asleep often does not say that the connection is gone. */
function send(url: string, body: Blob, far: (sent: number) => void) {
  return new Promise<{ at: number; done?: true }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let guard = 0;
    const still = (s: number) => {
      window.clearTimeout(guard);
      guard = window.setTimeout(() => xhr.abort(), s * 1000);
    };
    const fail = (status: number, said?: unknown) => (window.clearTimeout(guard), reject(new ApiError(failureText(status, typeof said === "string" ? said : undefined), status)));
    xhr.open("PUT", url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", "video/mp4");
    xhr.upload.onprogress = (e) => (still(25), far(e.loaded));
    // All of it is there: after the last part the server looks at the whole video before it answers.
    xhr.upload.onload = () => still(180);
    xhr.onload = () => {
      let data: { at?: number; error?: unknown } = {};
      try {
        data = JSON.parse(xhr.responseText) as typeof data;
      } catch {
        /* a page of the proxy's: the status says it */
      }
      if (xhr.status >= 400 || typeof data.at !== "number") return fail(xhr.status >= 400 ? xhr.status : 502, data.error);
      window.clearTimeout(guard);
      resolve(data as { at: number; done?: true });
    };
    xhr.onerror = xhr.onabort = () => fail(0);
    still(25);
    xhr.send(body);
  });
}
/** A while, or until the connection or the person is back. */
const wait = (ms: number) =>
  new Promise<void>((done) => {
    const back = () => document.visibilityState === "visible" && over();
    const over = () => {
      window.clearTimeout(id);
      window.removeEventListener("online", over);
      document.removeEventListener("visibilitychange", back);
      done();
    };
    const id = window.setTimeout(over, ms);
    window.addEventListener("online", over);
    document.addEventListener("visibilitychange", back);
  });

async function carry(id: string) {
  const first = of(id);
  if (!first || first.owner !== owner) return;
  const size = first.blob.size, bar = sending(first.auto || first.name, VIDEOS, 1, first.kept);
  let at = 0, sure = false, tries = 0, lost = 0;
  change(id, { state: "up", why: "" });
  const far = (sent: number) => {
    const part = Math.min(1, sent / size);
    bar.at(part);
    if (Math.floor(part * 100) !== Math.floor((of(id)?.part ?? 0) * 100)) change(id, { part });
  };
  for (;;) {
    const x = of(id);
    // Given up meanwhile, or someone else sits here now (or another business is open): theirs goes on when they are back.
    if (!x) return bar.gone();
    if (x.owner !== owner) return change(id, { state: "line" }), bar.gone();
    try {
      if (!x.up) {
        const { id: up } = await api<{ id: string }>(`${VIDEOS}/uploads`, { body: { for: x.owner.split(":")[1], name: x.name, size, auto: x.auto, flip: x.flip }, quiet: true });
        change(id, { up });
        if (x.kept) void keep({ ...x, up });
        [at, sure] = [0, true];
        continue;
      }
      const there: { at: number; done?: true } = !sure ? await api<{ at: number; done?: true }>(`${VIDEOS}/uploads/${x.up}`) : await send(`${VIDEOS}/uploads/${x.up}?at=${at}`, x.blob.slice(at, at + PART), (n) => far(at + n));
      if (there.done) break;
      // It was answered, and yet nothing of it stayed: a little later again, not at once and for ever.
      if (sure && there.at <= at) await wait(Math.min(30, 2 ** ++tries) * 1000);
      else if (sure) tries = 0;
      [at, sure] = [there.at, true];
      if (x.state !== "up") change(id, { state: "up" });
      far(at);
    } catch (e) {
      sure = false;
      const status = e instanceof ApiError ? e.status : 0;
      // The server has nothing of it any more (days have passed): from the beginning.
      if (status === 404 && of(id)?.up && lost++ < 2) {
        change(id, { up: "" });
        continue;
      }
      // Signed out, or another business was opened in another window.
      if (status === 401 || (status === 409 && (e as ApiError).body?.other)) return change(id, { state: "line" }), bar.gone();
      if (noAnswer(e) || (status === 500 && tries < 6)) {
        change(id, { state: "waits" });
        bar.at(of(id)?.part ?? 0, 0, true);
        await wait(Math.min(30, 2 ** ++tries) * 1000);
        continue;
      }
      change(id, { state: "failed", why: (e as Error).message });
      return bar.end({ ok: false, error: (e as Error).message });
    }
  }
  show(takes.filter((t) => t.id !== id));
  void forgetIt(id);
  bar.end({ ok: true });
}

let line: Promise<unknown> = Promise.resolve();
const queued = new Set<string>();
/** One after the other, and each in one window only. */
function go(id: string) {
  if (queued.has(id)) return;
  queued.add(id);
  line = line
    .then(() => (navigator.locks ? navigator.locks.request(`take:${id}`, { ifAvailable: true }, (mine) => (mine ? carry(id) : show(takes.filter((t) => t.id !== id)))) : carry(id)))
    .catch((e) => console.error(e))
    .finally(() => queued.delete(id));
}

/** `auto`: a take from the teleprompter, with its title. It is on its way at once, and the person is free to go. */
export async function sendVideo(blob: Blob, name: string, { auto, flip = false }: { auto?: string; flip?: boolean } = {}) {
  const x: Kept = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, owner, name, blob, auto, flip, up: "", made: Date.now() };
  show([...takes, { ...x, part: 0, state: "line", why: "", kept: false }]);
  if (blob.size <= COPY && (await keep(x))) change(x.id, { kept: true });
  go(x.id);
}
export const tryAgain = (id: string) => (change(id, { state: "line", why: "" }), go(id));
export function giveUp(id: string) {
  const x = of(id);
  show(takes.filter((t) => t.id !== id));
  void forgetIt(id);
  if (x?.up) void api(`${VIDEOS}/uploads/${x.up}`, { method: "DELETE", quiet: true }).catch(() => {});
}
/** Someone is here (or has gone: ""): what is theirs and did not get through goes on. */
export function goOnWith(who: string) {
  owner = who;
  if (!who) return;
  for (const t of takes) if (t.owner === who && t.state === "line") go(t.id);
  void shelf<Kept[]>("readonly", (s) => s.getAll() as IDBRequest<Kept[]>).then((all) => {
    for (const k of all ?? []) {
      if (Date.now() - k.made > WEEK) void forgetIt(k.id);
      else if (k.owner === owner && !of(k.id)) {
        show([...takes, { ...k, part: 0, state: "line", why: "", kept: true }]);
        go(k.id);
      }
    }
  });
}

const watch = (f: () => void) => (watching.add(f), () => void watching.delete(f));
/** This person's videos that are not there yet, for the page that shows them. */
export function useTakes() {
  const all = useSyncExternalStore(watch, () => takes, () => takes);
  return all.filter((t) => t.owner === owner);
}
