import { fmtDateTime } from "@shared/i18n";
import { getLocale, t } from "./i18n";
import { asked, poke, sending } from "./now";

export class ApiError extends Error {
  /** 7D.16-M4: `body` is the server's JSON answer (e.g. a code that asks the screen for a confirmation). */
  constructor(message: string, public status: number, public errors?: string[], public body?: Record<string, unknown>) {
    super(message);
  }
}

/** Nobody said how it ended: the connection broke, or something between us and the server answered in its place. */
export const noAnswer = (e: unknown) => e instanceof ApiError && [0, 502, 503, 504].includes(e.status);

/**
 * 7D.14-T5: what the person reads when the request itself failed: no connection (the browser's own
 * "Failed to fetch" was shown in English) or the server not answering (a proxy's 502/503/504 page).
 */
export function failureText(status: number, serverError?: string) {
  if (serverError) return serverError;
  if (status === 0) return t("common.offline");
  if (status === 502 || status === 503 || status === 504) return t("common.unavailable");
  return t("common.error", { status });
}

/**
 * The server says nobody is signed in on this device any more (signed out elsewhere, a new password, a month without a
 * visit). lib/auth.tsx is told, makes sure, and shows the sign-in page; it used to look like a screen that never ends.
 */
let signedOut = () => {};
export const whenSignedOut = (f: () => void) => void (signedOut = f);
/** A wrong password at the door is a 401 too, and says nothing about who is signed in. */
const noticeSignedOut = (status: number, path: string) => status === 401 && !path.startsWith("/api/auth/login") && signedOut();

/** `work`: hears the name the work has on the server's board, when it is there (lib/work.ts). `quiet`: the page asks by itself, nobody pressed anything. */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; work?: (id: string) => void; quiet?: boolean } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  // Whatever makes or changes something shows in the bar at the top of the page, wherever the person goes meanwhile (components/NowBar.tsx).
  const answered = method === "GET" || opts.quiet ? undefined : asked(path, !!opts.work);
  let work = "";
  try {
    const res = await fetch(path, {
      method,
      headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
    }).catch(() => {
      throw new ApiError(failureText(0), 0);
    });
    work = res.headers.get("X-Work") ?? "";
    if (work) opts.work?.(work);
    const data = await res.json().catch(() => ({}));
    noticeSignedOut(res.status, path);
    if (!res.ok) throw new ApiError(failureText(res.status, typeof data.error === "string" ? data.error : undefined), res.status, data.errors, data);
    answered?.({ ok: true, work });
    return data as T;
  } catch (e) {
    answered?.({ ok: false, work, error: (e as Error).message, broken: noAnswer(e) });
    throw e;
  }
}

/** A whole file as it is (too large for JSON). It goes on when the person moves to another page; the bar at the top says how far it is. */
export function sendFile<T = unknown>(path: string, file: Blob, name: string, headers: Record<string, string> = {}): Promise<T> {
  const up = sending(name, path);
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fail = (status: number, said?: unknown) => {
      const e = new ApiError(failureText(status, typeof said === "string" ? said : undefined), status);
      up.end({ ok: false, error: e.message, broken: noAnswer(e) });
      reject(e);
    };
    xhr.open("POST", path);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && up.at(e.loaded / e.total);
    xhr.onload = () => {
      let data: { error?: unknown } = {};
      try {
        data = JSON.parse(xhr.responseText) as typeof data;
      } catch {
        /* a page of the proxy's: the status says it */
      }
      noticeSignedOut(xhr.status, path);
      if (xhr.status >= 400) return fail(xhr.status, data.error);
      up.end({ ok: true });
      resolve(data as T);
    };
    xhr.onerror = () => fail(0);
    xhr.send(file);
  });
}
/** Several files, one after the other: the bar says how many are there. What went up before one failed stays. */
export async function sendEach<T>(files: File[], path: string, one: (f: File) => Promise<T>): Promise<T[]> {
  const up = sending(files.length > 1 ? t("now.file.many", { n: files.length }) : files[0]?.name ?? "", path, files.length), there: T[] = [];
  try {
    for (const f of files) {
      there.push(await one(f));
      up.at(there.length / files.length, there.length);
    }
    up.end({ ok: true });
    return there;
  } catch (e) {
    up.end({ ok: false, error: (e as Error).message });
    throw Object.assign(e as Error, { there });
  }
}

export type StreamEvent =
  | { type: "conversation"; id: string }
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; input: unknown }
  | { type: "tool_result"; name: string; ok: boolean; preview: string }
  | { type: "agent_start"; agentId: string; parentId: string; name: string; task: string }
  | { type: "agent_tool"; agentId: string; tool: string }
  | { type: "agent_done"; agentId: string; ok: boolean; preview: string }
  | { type: "done" }
  | { type: "error"; error: string };

/** POSTs JSON and reads the server-sent-events reply. */
export async function stream(path: string, body: unknown, onEvent: (e: StreamEvent) => void) {
  const answered = asked();
  try {
    await streaming(path, body, (e) => {
      if (e.type !== "text" && e.type !== "tool_result") poke();
      onEvent(e);
    });
  } finally {
    answered();
  }
}
async function streaming(path: string, body: unknown, onEvent: (e: StreamEvent) => void) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
  });
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    noticeSignedOut(res.status, path);
    throw new ApiError(failureText(res.status, typeof data.error === "string" ? data.error : undefined), res.status);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (line) onEvent(JSON.parse(line.slice(6)));
    }
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

/** Short date and time in the current locale. */
export const fmtDate = (time: number) => fmtDateTime(getLocale(), time);

/** Minimal CSV parser (quoted fields, commas, newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") row.push(field), (field = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field), rows.push(row), (row = []), (field = "");
    } else field += c;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim()));
}

export function toCsv(rows: (string | number | boolean | null | undefined)[][]): string {
  return rows
    .map((r) => r.map((v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(","))
    .join("\n");
}

export function download(filename: string, content: string, type = "text/csv;charset=utf-8") {
  const blob = new Blob(["﻿" + content], { type });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
