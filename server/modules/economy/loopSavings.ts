/**
 * 7D.5-D: two savings inside one agent turn, both code (no judgement, nothing removed from what the model knows).
 *
 * 1. A refused tool input is kept as a draft. The model re-sends only the fields that failed
 *    ({"fix_of": id, "set": {"a.b.0.c": value}}), not the whole input again. In the 7D.5 run the whole concept list
 *    was re-written for two short fields: 1,905 output tokens and about 8,000 tokens written to the cache.
 * 2. A picture already in the conversation is not sent again. The owner's photo went in three times (the request,
 *    use_photo, assess_photo). Only the same file counts as the same picture (see pictureKey).
 */
import crypto from "node:crypto";

export type Draft = { id: string; tool: string; input: Record<string, unknown> };

export function draftStore() {
  const drafts = new Map<string, Draft>();
  let n = 0;
  return {
    keep(tool: string, input: unknown): string | null {
      if (!input || typeof input !== "object" || Array.isArray(input)) return null;
      const id = `fix${++n}`;
      drafts.set(id, { id, tool, input: structuredClone(input as Record<string, unknown>) });
      return id;
    },
    /** The input to run: a fix applied to its draft, or the input as sent. An unknown draft is an error. */
    resolve(tool: string, input: unknown): { input: unknown; draft?: string } | { error: string } {
      if (!input || typeof input !== "object" || !("fix_of" in input)) return { input };
      const { fix_of, set } = input as { fix_of?: unknown; set?: unknown };
      const d = typeof fix_of === "string" ? drafts.get(fix_of) : undefined;
      if (!d || d.tool !== tool) return { error: `No draft "${String(fix_of)}" of ${tool} in this turn: send the whole input.` };
      if (!set || typeof set !== "object" || Array.isArray(set)) return { error: `"set" must be an object of field paths and their new values, e.g. {"directions.2.concept.promise": "..."}` };
      const out = structuredClone(d.input);
      for (const [path, v] of Object.entries(set as Record<string, unknown>)) {
        const err = setPath(out, path, v);
        if (err) return { error: err };
      }
      return { input: out, draft: d.id };
    },
  };
}

/** Sets a dotted path ("a.b.0.c") inside an object; numbers index arrays. Only existing containers are walked. */
export function setPath(obj: Record<string, unknown>, path: string, value: unknown): string | null {
  const keys = path.split(".").filter(Boolean);
  if (!keys.length) return `empty path`;
  if (keys.some((k) => k === "__proto__" || k === "constructor" || k === "prototype")) return `path "${path}" is not allowed`;
  let cur: unknown = obj;
  for (const k of keys.slice(0, -1)) {
    if (!cur || typeof cur !== "object") return `path "${path}" does not exist in the draft`;
    cur = Array.isArray(cur) ? cur[Number(k)] : (cur as Record<string, unknown>)[k];
  }
  if (!cur || typeof cur !== "object") return `path "${path}" does not exist in the draft`;
  const last = keys.at(-1)!;
  if (Array.isArray(cur)) {
    const i = Number(last);
    if (!Number.isInteger(i) || i < 0 || i > cur.length) return `path "${path}": no index ${last}`;
    cur[i] = value;
  } else (cur as Record<string, unknown>)[last] = value;
  return null;
}

/** What the model is told after a refused input: what failed, and the short way to fix only that. */
export const fixHint = (tool: string, id: string) =>
  `\nYour input is kept as draft "${id}". Fix only the fields above: call ${tool} again with {"fix_of": "${id}", "set": {"<field.path>": <new value>}} (each path from the top of your input, list items by number, e.g. directions.2.concept.promise or doc.layers.6.valign). The rest of the draft is kept as it was.`;

/**
 * The same picture is known by the bytes it was made from (sha256 of the stored file), never by how it looks:
 * a look-alike test cannot tell a changed small word from re-encoding noise (measured: a 28 px word change moved a
 * 64x64 thumbnail less than a JPEG re-encode did), and a revised render must never be hidden from the designer.
 * The owner's photo is stored as is (assets are named by the sha256 of their bytes), so the request's photo and
 * the same photo marked by use_photo or assess_photo have the same key.
 */
export const pictureKey = (data: Buffer) => crypto.createHash("sha256").update(data).digest("hex");

const requestImages = (m: unknown, out: string[] = []): string[] => {
  if (Array.isArray(m)) m.forEach((x) => requestImages(x, out));
  else if (m && typeof m === "object") {
    const b = m as { type?: string; source?: { type?: string; data?: string } };
    if (b.type === "image" && b.source?.type === "base64" && typeof b.source.data === "string") out.push(b.source.data);
    else for (const v of Object.values(m)) if (v && typeof v === "object") requestImages(v, out);
  }
  return out;
};

/** Remembers the pictures of a conversation; says which new ones were already shown. */
export function pictureMemory() {
  const known = new Set<string>();
  return {
    /** Learn the pictures already in the messages (the photo the owner sent with the request). */
    learn(messages: unknown) {
      for (const data of requestImages(messages)) known.add(pictureKey(Buffer.from(data, "base64")));
    },
    /** Splits new pictures (with the keys of the files they were made from) into those to send and those already shown. */
    filter<T>(images: T[], keys: (string | undefined)[]): { send: T[]; repeated: number } {
      const send: T[] = [];
      let repeated = 0;
      images.forEach((img, i) => {
        const k = keys[i];
        if (k && known.has(k)) {
          repeated++;
          return;
        }
        if (k) known.add(k);
        send.push(img);
      });
      return { send, repeated };
    },
  };
}
export const REPEATED_NOTE = (n: number) => `(${n === 1 ? "this picture is" : `${n} of these pictures are`} the same file as one already shown above in this conversation: it was not sent again; look at it there)`;
