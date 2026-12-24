import { at } from "../atWork";
import { assertRecording } from "../plans";
import { z } from "zod";
import { db, logActivity } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { languageName } from "../../shared/locale";
import { addDocument } from "./brain";
import { transcribe } from "./transcribe";

export const RECORDING_KINDS = ["spec", "summary", "proposal"] as const;
export type RecordingKind = (typeof RECORDING_KINDS)[number];

const BRIEF: Record<RecordingKind, string> = {
  spec: "a requirements specification: background, goals, users, required features (must / nice to have), constraints, open questions, next steps",
  summary: "meeting minutes: participants if mentioned, summary, decisions, action items with owners and dates, open questions",
  proposal: "the basis for a price proposal: what the client asked for, scope, deliverables, assumptions, items to price, questions to clarify",
};

const Doc = z.object({ title: z.string().describe("short title"), document: z.string().describe("the document in Markdown with ## headings") });

/**
 * A meeting or call recording becomes a working document in the business brain: transcribed, then
 * written up by Claude as a spec, minutes or the basis of a proposal. The transcript is kept under it.
 */
export async function documentFromRecording(workspaceId: string, audio: Buffer, mime: string, kind: RecordingKind, filename: string) {
  assertRecording(workspaceId);
  const locale = workspaceLocale(workspaceId);
  at("transcribe", "recording");
  const transcript = await transcribe(audio, mime, locale, workspaceId);
  const w = db().prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; business_description: string };
  const d = await generateStructured({
    workspaceId,
    feature: "recording",
    schema: Doc,
    system: `You turn the transcript of a business conversation into ${BRIEF[kind]}. Write in ${languageName(locale)}. Use only what was said; mark anything unclear as an open question instead of guessing. Be concise and well organised.`,
    prompt: `The business: ${w.name}. ${w.business_description}\nRecording: ${filename}\n\nTranscript:\n${transcript.slice(0, 150000)}`,
  });
  const doc = addDocument(workspaceId, d.title, `${d.document}\n\n---\n\n${transcript}`, "recording");
  logActivity(workspaceId, "recording", wsText(workspaceId, "activity.recordingDoc", { title: d.title.slice(0, 80) }), { id: doc.id });
  return { ...doc, title: d.title, document: d.document };
}
