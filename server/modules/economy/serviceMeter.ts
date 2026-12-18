/**
 * 7D.13 E: paid AI services that are not text models (speech, transcription, pictures) get a usage row too, so the cost
 * report sees them per business and agent. They report no tokens, so the cost is an ESTIMATE from units (characters,
 * minutes, pictures) at prices that were not read at the source in this work: basis "estimated_service". Recording
 * never fails the call it records (any error is logged and dropped).
 */
import { db, now } from "../../db";
import { currentMeter, meterRow } from "./metering";

/** USD per unit, unverified: the owner should confirm against each provider's price page. */
export const SERVICE_PRICES: Record<string, { unit: "char" | "minute" | "image"; usd: number; note: string }> = {
  "gpt-4o-mini-tts": { unit: "char", usd: 15 / 1e6, note: "about $0.015 a minute of speech, ~1,000 characters a minute" },
  "gpt-audio": { unit: "char", usd: 50 / 1e6, note: "audio output tokens, roughly" },
  eleven: { unit: "char", usd: 100 / 1e6, note: "ElevenLabs API, about $0.10 per 1,000 characters (plan-dependent)" },
  "gpt-4o-transcribe": { unit: "minute", usd: 0.006, note: "$0.006 a minute" },
  "gpt-image": { unit: "image", usd: 0.05, note: "medium quality, as llm.ts PRICE.perImage" },
};
const priceFor = (model: string) => SERVICE_PRICES[model] ?? (model.startsWith("eleven") ? SERVICE_PRICES.eleven : model.startsWith("gpt-image") ? SERVICE_PRICES["gpt-image"] : model.includes("transcribe") ? SERVICE_PRICES["gpt-4o-transcribe"] : null);

/**
 * 7D.16 M1: outcome "unknown" is a failed try that was sent and may have been billed (a timeout, a 200 without a
 * result): recorded at the same estimate, basis "estimated_service_unknown". A try that was never sent or was answered
 * with an HTTP error is not recorded (nothing was billed).
 */
export function recordService(o: { ws?: string; route: string; model: string; units: number; outcome?: "completed" | "unknown" }) {
  try {
    const ws = o.ws || currentMeter().workspaceId || "_unattributed";
    const p = priceFor(o.model);
    const m = meterRow(o.route);
    db()
      .prepare(
        "INSERT INTO usage (workspace_id, feature, model, input_tokens, output_tokens, created_at, agent_id, agent_key, channel, task, task_type, route, cost_usd, basis, service_units, service_unit) VALUES (?,?,?,0,0,?,?,?,?,?,?,?,?,?,?,?)"
      )
      .run(ws, o.route, o.model, now(), m.agent_id, m.agent_key, m.channel, m.task, m.task_type, m.route, p ? o.units * p.usd : null, o.outcome === "unknown" ? "estimated_service_unknown" : "estimated_service", o.units, p?.unit ?? "");
  } catch (e) {
    console.warn("service meter:", (e as Error).message);
  }
}

/** Minutes of audio from its size, for the estimate only (voice notes ~1 MB a minute at the most common bitrates). */
export const audioMinutes = (bytes: number) => Math.max(0.1, bytes / 1_000_000);
