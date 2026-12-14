import { assertAi, assertMedia } from "../../plans";
import { crackBrief, type Brief } from "./brief";

/**
 * A video ad, the way a studio makes one: the brief is cracked first, the strongest idea chosen, and
 * the idea picks the format (a conversation, kinetic words, more to come). No format is the default.
 */
export async function makeVideoAd(ws: string, topic: string) {
  assertAi(ws);
  assertMedia(ws);
  const brief: Brief | null = await crackBrief(ws, topic).catch((e) => {
    console.warn("brief:", (e as Error).message);
    return null;
  });
  const idea = brief ? (brief.concepts[brief.chosen] ?? brief.concepts[0]).idea : "";
  if (brief?.format === "chat") {
    const { makeChatFilm } = await import("./chatFilm");
    const f = await makeChatFilm(ws, topic, brief);
    return { ...f, idea, format: "chat" as const };
  }
  const { makeWordFilm } = await import("./wordFilm");
  // F07: when the brief failed here the word film tries once more; its own gaps say if that failed too.
  const f = await makeWordFilm(ws, topic, brief);
  return { ...f, idea: idea || f.idea, format: "words" as const };
}
