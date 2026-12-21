/**
 * 7D.4 E1 --dry: a fake model in place of the network, to prove the runner, the guard, the ledger and the files
 * before any money is spent. Answers are the smallest valid objects for the asked JSON schema; a page is a
 * small real HTML so it renders and is measured. Usage is a fixed, small number of tokens.
 */
import type Anthropic from "@anthropic-ai/sdk";

type S = { type?: string | string[]; properties?: Record<string, S>; required?: string[]; items?: S; minItems?: number; enum?: unknown[]; minLength?: number; pattern?: string; minimum?: number; anyOf?: S[]; $ref?: string; $defs?: Record<string, S> };
const PAGE = `<div style="position:absolute;inset:0;background:#F4EEE4"></div><div style="position:absolute;top:120px;left:90px;right:90px;font:700 88px Heebo;color:#2a1a14">כותרת ניסיון</div><div style="position:absolute;top:400px;left:90px;right:90px;font:400 18px Heebo;color:#bbb">טקסט קטן מדי ובניגודיות חלשה</div>`;
function fake(s: S, key = "", root: S = s): unknown {
  if (s.$ref) return fake(root.$defs?.[s.$ref.split("/").pop()!] ?? {}, key, root);
  if (s.anyOf) return fake(s.anyOf.find((x) => x.type !== "null") ?? s.anyOf[0], key, root);
  if (s.enum) return s.enum[0];
  const t = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type;
  if (t === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, fake(v, k, root)]));
  if (t === "array") return Array.from({ length: Math.max(s.minItems ?? 1, key === "directions" ? 3 : 1) }, (_, i) => withIndex(fake(s.items ?? {}, key, root), i));
  if (t === "integer" || t === "number") return key === "weight" ? 700 : key === "sizePx" ? 64 : Math.max(s.minimum ?? 0, key === "chosen" ? 0 : 5);
  if (t === "boolean") return false;
  if (key === "html") return PAGE;
  if (key === "hex" || s.pattern?.includes("A-Fa-f")) return "#2A1A14";
  return "x".repeat(Math.max(s.minLength ?? 0, 12));
}
const withIndex = (v: unknown, i: number) => (v && typeof v === "object" && "name" in (v as object) ? { ...(v as object), name: `direction ${i}`, idea: `idea number ${i} ${"y".repeat(20 + i * 7)}` } : v);
const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

export function installFake(client: Anthropic) {
  const create = async (params: { model: string; output_config?: { format?: { schema?: S } } }) => {
    const schema = params.output_config?.format?.schema;
    const text = schema ? JSON.stringify(fake(schema)) : "(dry run)";
    return { id: "dry", type: "message", role: "assistant", model: params.model, content: [{ type: "text", text }], stop_reason: "end_turn", usage };
  };
  const stream = (params: { model: string }) => {
    const msg = { id: "dry", type: "message", role: "assistant", model: params.model, content: [{ type: "text", text: "(dry run: no design made)" }], stop_reason: "end_turn", usage };
    return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined };
  };
  for (const t of [client.messages, client.beta.messages] as unknown as Record<string, unknown>[]) {
    t.create = create;
    t.stream = stream;
  }
}
