import { db, newId, now, tx, logActivity } from "../db";
import { hideAccessSecrets } from "./accessSecrets";
import { assertRoom } from "../plans";
import { wsText } from "../locale";

/** Splits text into ~900-character chunks on paragraph / sentence boundaries. */
export function chunkText(text: string, size = 900): string[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!clean) return [];
  const paras = clean.split(/\n\s*\n/);
  const chunks: string[] = [];
  let cur = "";
  const flush = () => {
    if (cur.trim()) chunks.push(cur.trim());
    cur = "";
  };
  for (const p of paras) {
    if (p.length > size) {
      flush();
      const sentences = p.split(/(?<=[.!?。\n])\s+/);
      for (const s of sentences) {
        if ((cur + " " + s).length > size) flush();
        if (s.length > size) {
          for (let i = 0; i < s.length; i += size) chunks.push(s.slice(i, i + size));
        } else cur += (cur ? " " : "") + s;
      }
      flush();
    } else {
      if ((cur + "\n\n" + p).length > size) flush();
      cur += (cur ? "\n\n" : "") + p;
    }
  }
  flush();
  return chunks;
}

export function addDocument(workspaceId: string, title: string, content: string, source = "text", byOwner = true) {
  assertRoom(workspaceId, "docs");
  const d = db();
  const id = newId();
  const chunks = chunkText(content);
  tx(d, () => {
    d.prepare("INSERT INTO docs (id, workspace_id, title, source, content, created_at, by_owner) VALUES (?,?,?,?,?,?,?)").run(
      id,
      workspaceId,
      title.slice(0, 200),
      source,
      content,
      now(),
      byOwner ? 1 : 0
    );
    const ins = d.prepare("INSERT INTO chunks (doc_id, workspace_id, idx, text) VALUES (?,?,?,?)");
    const fts = d.prepare("INSERT INTO chunks_fts (text, chunk_id, workspace_id) VALUES (?,?,?)");
    chunks.forEach((c, i) => {
      const r = ins.run(id, workspaceId, i, `${title}\n${c}`);
      fts.run(`${title}\n${c}`, Number(r.lastInsertRowid), workspaceId);
    });
  });
  logActivity(workspaceId, "brain", wsText(workspaceId, "activity.docAdded", { title }), { docId: id, chunks: chunks.length });
  return { id, chunks: chunks.length };
}

/** Replaces a document's text and re-indexes it (used when the owner fills in [placeholders]). */
export function replaceDocumentContent(workspaceId: string, docId: string, content: string) {
  const d = db();
  const doc = d.prepare("SELECT title FROM docs WHERE id = ? AND workspace_id = ?").get(docId, workspaceId) as { title: string } | undefined;
  if (!doc) return;
  tx(d, () => {
    const ids = d.prepare("SELECT id FROM chunks WHERE doc_id = ?").all(docId) as { id: number }[];
    const del = d.prepare("DELETE FROM chunks_fts WHERE chunk_id = ?");
    for (const { id } of ids) del.run(id);
    d.prepare("DELETE FROM chunks WHERE doc_id = ?").run(docId);
    d.prepare("UPDATE docs SET content = ? WHERE id = ?").run(content, docId);
    const ins = d.prepare("INSERT INTO chunks (doc_id, workspace_id, idx, text) VALUES (?,?,?,?)");
    const fts = d.prepare("INSERT INTO chunks_fts (text, chunk_id, workspace_id) VALUES (?,?,?)");
    chunkText(content).forEach((c, i) => {
      const r = ins.run(docId, workspaceId, i, `${doc.title}\n${c}`);
      fts.run(`${doc.title}\n${c}`, Number(r.lastInsertRowid), workspaceId);
    });
  });
}

export function deleteDocument(workspaceId: string, docId: string) {
  const d = db();
  tx(d, () => {
    const ids = d.prepare("SELECT id FROM chunks WHERE doc_id = ? AND workspace_id = ?").all(docId, workspaceId) as {
      id: number;
    }[];
    const del = d.prepare("DELETE FROM chunks_fts WHERE chunk_id = ?");
    for (const { id } of ids) del.run(id);
    d.prepare("DELETE FROM docs WHERE id = ? AND workspace_id = ?").run(docId, workspaceId);
  });
}

const HEB_PREFIX = /^[והבכלמש]{1,2}(?=[֐-׿]{3,})/;

/** Builds a forgiving FTS5 query: any of the words, Hebrew prefixes stripped, prefix match. */
export function buildFtsQuery(query: string): string | null {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2);
  const terms = new Set<string>();
  for (const w of words) {
    terms.add(`"${w}"*`);
    const stripped = w.replace(HEB_PREFIX, "");
    if (stripped !== w) terms.add(`"${stripped}"*`);
  }
  return terms.size ? [...terms].slice(0, 24).join(" OR ") : null;
}

export type SearchHit = { chunkId: number; docId: string; title: string; text: string; outside: number };

// Written up from the owner's own meetings and calls (other clients, proposals): the team's, never a customer's.
const INTERNAL_SOURCES = ["recording"];

// Entry codes (key box, door, gate, alarm, Wi-Fi password) never reach a customer through search: the owner sends them
// personally to a confirmed guest. Only the value after the keyword is hidden; the rest of the text stays.
const ACCESS_CODE = /((?:קוד|סיסמ[הא]|\b(?:code|codice|pin|password|passcode)\b)[^\d\n]{0,24}?)(\d[\d\s#*-]{2,11}\d|\d{3,})/giu;
export function hideAccessCodes(text: string): string {
  return text.replace(ACCESS_CODE, (_m, lead: string) => `${lead}[***]`);
}

export function searchKnowledge(workspaceId: string, query: string, limit = 6, opts: { customer?: boolean } = {}): SearchHit[] {
  const q = buildFtsQuery(query);
  if (!q) return [];
  const hits = searchRows(workspaceId, q, limit, opts);
  return opts.customer ? hits.map((h) => ({ ...h, text: hideAccessSecrets(workspaceId, h.text) })) : hits;
}

function searchRows(workspaceId: string, q: string, limit: number, opts: { customer?: boolean }): SearchHit[] {
  return db()
    .prepare(
      `SELECT c.id AS chunkId, c.doc_id AS docId, d.title AS title, c.text AS text,
       (d.source IN ('recording','website') OR d.by_owner = 0) AS outside
       FROM chunks_fts f JOIN chunks c ON c.id = f.chunk_id JOIN docs d ON d.id = c.doc_id
       WHERE chunks_fts MATCH ? AND f.workspace_id = ? ${opts.customer ? `AND d.source NOT IN (${INTERNAL_SOURCES.map((s) => `'${s}'`).join(",")})` : ""}
       ORDER BY bm25(chunks_fts) LIMIT ?`
    )
    .all(q, workspaceId, limit) as SearchHit[];
}

export function listDocuments(workspaceId: string) {
  return db()
    .prepare(
      `SELECT d.id, d.title, d.source, d.created_at, length(d.content) AS size,
       (SELECT count(*) FROM chunks c WHERE c.doc_id = d.id) AS chunks
       FROM docs d WHERE d.workspace_id = ? ORDER BY d.created_at DESC`
    )
    .all(workspaceId);
}
