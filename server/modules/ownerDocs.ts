import { inflateRawSync } from "node:zlib";
import { workspaceLocale, wsText } from "../locale";
import { fmtDay } from "../../shared/i18n";
import { assertAi, assertRoom, countAiReply } from "../plans";
import { pdfToText } from "../llm";
import { rateLimit } from "../auth";

/**
 * A file the owner sends their CEO on WhatsApp (a price list, a menu, a brochure): read, kept in the
 * team's knowledge, and used to fill in the business details. PDF, Word (.docx) and plain text.
 */

export const DOC_MIMES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "text/csv": "csv",
};

/** One file out of a zip (a .docx is a zip), without a zip library: the central directory, then the entry. */
export function unzipEntry(zip: Buffer, name: string): Buffer | null {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let k = 0; k < count && p + 46 <= zip.length; k++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const entry = zip.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    if (entry === name) {
      if (zip.readUInt32LE(local) !== 0x04034b50) return null;
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const raw = zip.subarray(start, start + size);
      if (method === 0) return Buffer.from(raw);
      // A word document is small: never inflate past 20 MB (a zip bomb).
      return method === 8 ? inflateRawSync(raw, { maxOutputLength: 20 * 1024 * 1024 }) : null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

/** The text of a .docx: paragraphs on their own lines, table cells apart. */
export function docxText(data: Buffer) {
  const xml = unzipEntry(data, "word/document.xml")?.toString("utf8");
  if (!xml) return "";
  return xml
    .replace(/<w:tab\/>/g, "\t")
    // A table row on one line: "service | price".
    .replace(/<\/w:p>\s*<\/w:tc>/g, "</w:tc>")
    .replace(/<\/w:tc>\s*<\/w:tr>/g, "\n")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<w:br\/>|<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The file's text, or throws a clear error for the owner. */
export async function documentText(ws: string, ext: string, data: Buffer) {
  if (ext === "pdf") {
    assertAi(ws);
    if (!rateLimit(`pdf:${ws}`, 20, 3600e3)) throw new Error(wsText(ws, "err.tooManyAttempts"));
    const t = await pdfToText(ws, data.toString("base64"));
    countAiReply(ws, "pdf");
    return t;
  }
  if (ext === "docx") return docxText(data);
  return data.toString("utf8");
}

/**
 * The owner's file: kept in the knowledge, and the business details filled in from it. Returns a note
 * for the CEO's turn (what was saved and changed), so her reply tells the owner in a line or two.
 */
export async function takeOwnerDocument(ws: string, mime: string, data: Buffer, caption: string) {
  const ext = DOC_MIMES[mime];
  if (!ext) return null;
  assertRoom(ws, "docs");
  const text = (await documentText(ws, ext, data)).trim();
  if (!text) return "(The owner sent a file, but no text could be read from it. Tell them in one line, kindly, and suggest a PDF or a photo of it.)";
  // A caption that is just the file's name ("מחירון 2027.pdf") is its title; else a dated one.
  const named = /\.(pdf|docx?|txt|csv)$/i.test(caption.trim()) ? caption.trim() : "";
  const title = named || wsText(ws, "wa.doc.title", { date: fmtDay(workspaceLocale(ws), Date.now()) });
  const { addDocument } = await import("./brain");
  addDocument(ws, title, text, ext, true);
  const { tellBusiness } = await import("./profileTalk");
  const told = await tellBusiness(ws, text.slice(0, 12000)).catch((e: Error) => void console.warn("[owner file] not read into the profile:", ws, e.message));
  return (
    `(The owner sent a file on WhatsApp: "${title}". It was read and saved in the team's knowledge, so the team answers from it. ` +
    (!told
      ? "The business details could NOT be updated from it just now: say so, and that they can write here what changed. "
      : told.now.length
        ? `The business details were updated from it${told.changed.length ? `: ${told.changed.join(", ")}` : ""}. `
        : "No business detail needed changing. ") +
    "Tell the owner in 2-3 short lines what was saved and updated; ask nothing unless something important is missing.)" +
    (caption.trim() && !named ? `\n\nThe owner's words with the file: ${caption.trim()}` : "") +
    `\n\nThe start of the file:\n${text.slice(0, 1500)}`
  );
}
