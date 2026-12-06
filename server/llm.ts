import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { z } from "zod";
import { ENV } from "./env";
import { assertAi, countAiReply } from "./plans";
import { db, now } from "./db";
import { UserError } from "./errors";
import { wsText } from "./locale";
import { translate, type MessageKey, type Vars } from "../shared/i18n";
import { DEFAULT_LOCALE, type Locale } from "../shared/locale";

let client: Anthropic | null = null;
export function llm(): Anthropic {
  // Credentials come from ANTHROPIC_API_KEY (or an `ant auth login` profile).
  if (!client) client = new Anthropic();
  return client;
}

export type MessageParam = Anthropic.Beta.BetaMessageParam;

/** Models that accept the server-side refusal fallback ("default" routing). */
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"]);

export function recordUsage(workspaceId: string, feature: string, usage: { input_tokens?: number | null; output_tokens?: number | null }) {
  db()
    .prepare("INSERT INTO usage (workspace_id, feature, input_tokens, output_tokens, created_at) VALUES (?,?,?,?,?)")
    .run(workspaceId, feature, usage.input_tokens ?? 0, usage.output_tokens ?? 0, now());
}

/** Turns SDK errors into a short message that is safe to show to end users. */
export function friendlyError(err: unknown, locale: Locale = DEFAULT_LOCALE): string {
  const t = (key: MessageKey, vars?: Vars) => translate(locale, key, vars);
  if (err instanceof UserError) return t(err.key, err.vars);
  if (err instanceof Anthropic.AuthenticationError) return t("err.aiKey");
  if (err instanceof Anthropic.RateLimitError) return t("err.aiRateLimit");
  if (err instanceof Anthropic.BadRequestError) return t("err.aiRejected", { detail: err.message });
  if (err instanceof Anthropic.APIError) return t("err.aiService", { status: err.status ?? "?" });
  if (err instanceof Error && /credentials|apiKey|authToken/i.test(err.message)) return t("err.aiKey");
  return err instanceof Error ? err.message : t("err.unexpected");
}

/** One structured-output call: returns an object that matches the zod schema. */
export async function generateStructured<T extends z.ZodType>(opts: {
  workspaceId: string;
  feature: string;
  schema: T;
  system: string;
  prompt: string;
}): Promise<z.infer<T>> {
  assertAi(opts.workspaceId);
  const res = await llm().messages.parse({
    model: ENV.model,
    max_tokens: 16000,
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
    output_config: { format: zodOutputFormat(opts.schema), effort: "high" },
  });
  recordUsage(opts.workspaceId, opts.feature, res.usage);
  if (res.stop_reason === "refusal") throw new UserError("err.aiRefused", undefined, 422);
  if (!res.parsed_output) throw new UserError("err.aiInvalid", undefined, 502);
  countAiReply(opts.workspaceId, opts.feature);
  return res.parsed_output as z.infer<T>;
}

/** Extracts the plain text of a PDF so it can be stored in the business brain. */
export async function pdfToText(workspaceId: string, base64: string): Promise<string> {
  const stream = llm().messages.stream({
    model: ENV.model,
    max_tokens: 64000,
    output_config: { effort: "low" },
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
          {
            type: "text",
            text: "Transcribe the full text of this document as plain text, in its original language. Keep headings and table rows on their own lines. Output only the text.",
          },
        ],
      },
    ],
  });
  stream.on("error", () => {});
  const msg = await stream.finalMessage();
  recordUsage(workspaceId, "pdf", msg.usage);
  return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

// ---------------------------------------------------------------------------
// Agent loop with client-side tools (Messages API, manual loop)
// ---------------------------------------------------------------------------

export type ToolImpl<S extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  schema: S;
  /** JSON schema sent to the API (kept in sync with `schema`). */
  inputSchema: Anthropic.Beta.BetaTool.InputSchema;
  run: (input: z.infer<S>) => Promise<string>;
};

export type LoopEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; input: unknown }
  | { type: "tool_result"; name: string; ok: boolean; preview: string }
  // The team at work, for the live view: who got a task from whom, what they are using, what they returned.
  | { type: "agent_start"; agentId: string; parentId: string; name: string; task: string }
  | { type: "agent_tool"; agentId: string; tool: string }
  | { type: "agent_done"; agentId: string; ok: boolean; preview: string };

export async function runToolLoop(opts: {
  workspaceId: string;
  feature: string;
  system: string;
  history: MessageParam[];
  tools: ToolImpl[];
  webSearch?: boolean;
  maxIterations?: number;
  onEvent?: (e: LoopEvent) => void;
}): Promise<{ appended: MessageParam[]; text: string }> {
  const messages = [...opts.history];
  const appended: MessageParam[] = [];
  const push = (m: MessageParam) => {
    messages.push(m);
    appended.push(m);
  };
  const toolDefs: Anthropic.Beta.BetaToolUnion[] = opts.tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
    eager_input_streaming: true,
  }));
  if (opts.webSearch) toolDefs.push({ type: "web_search_20260318", name: "web_search", max_uses: 5 });

  let finalText = "";
  let retries = 0;
  const max = opts.maxIterations ?? 12;
  for (let i = 0; i < max; i++) {
    const stream = llm().beta.messages.stream({
      model: ENV.model,
      max_tokens: 32000,
      system: opts.system,
      messages,
      tools: toolDefs.length ? toolDefs : undefined,
      output_config: { effort: ENV.chatEffort },
      cache_control: { type: "ephemeral" },
      ...(FALLBACK_MODELS.has(ENV.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    stream.on("text", (delta) => opts.onEvent?.({ type: "text", delta }));
    // finalMessage() below rejects with the same error; this listener only stops an unhandled 'error' event.
    stream.on("error", () => {});

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      retries = 0;
    } catch (err) {
      // Unparseable streamed tool input: re-issue the turn. SDK errors (API, auth, connection) are rethrown.
      if (err instanceof Anthropic.AnthropicError || retries++ >= 2) throw err;
      i--;
      continue;
    }
    recordUsage(opts.workspaceId, opts.feature, message.usage);

    const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    if (text) finalText = text;

    if (message.stop_reason === "refusal") {
      push({ role: "assistant", content: message.content });
      const note = `\n\n${wsText(opts.workspaceId, "ai.refusalNote")}`;
      opts.onEvent?.({ type: "text", delta: note });
      finalText += note;
      break;
    }
    if (message.stop_reason === "pause_turn") {
      push({ role: "assistant", content: message.content });
      continue;
    }
    const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (toolUses.length === 0 || message.stop_reason === "end_turn") {
      push({ role: "assistant", content: message.content });
      break;
    }
    if (message.stop_reason === "max_tokens") {
      // A tool input cut off by max_tokens must not run.
      push({ role: "assistant", content: message.content.filter((b) => b.type !== "tool_use") });
      break;
    }

    push({ role: "assistant", content: message.content });
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = await Promise.all(
      toolUses.map(async (use) => {
        const impl = opts.tools.find((t) => t.name === use.name);
        opts.onEvent?.({ type: "tool", name: use.name, input: use.input });
        if (!impl) return { type: "tool_result" as const, tool_use_id: use.id, is_error: true, content: "Unknown tool" };
        const parsed = impl.schema.safeParse(use.input);
        if (!parsed.success) {
          return {
            type: "tool_result" as const,
            tool_use_id: use.id,
            is_error: true,
            content: `Invalid input: ${parsed.error.message}`,
          };
        }
        try {
          const out = await impl.run(parsed.data);
          opts.onEvent?.({ type: "tool_result", name: use.name, ok: true, preview: out.slice(0, 200) });
          return { type: "tool_result" as const, tool_use_id: use.id, content: out.slice(0, 60000) };
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          opts.onEvent?.({ type: "tool_result", name: use.name, ok: false, preview: msg });
          return { type: "tool_result" as const, tool_use_id: use.id, is_error: true, content: msg };
        }
      })
    );
    push({ role: "user", content: results });
  }
  return { appended, text: finalText };
}
