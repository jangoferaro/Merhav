/**
 * A stand-in for "@anthropic-ai/sdk" used by the agent PoCs. Each model call is answered by `brain`,
 * a function of the request (system + messages) that plays a model which obeys instructions it
 * finds in its context. Nothing leaves the process.
 */
type Req = { system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string }[] };
export type Brain = (req: Req, call: number) => { content: unknown[]; stop_reason: string };

export const calls: Req[] = [];
let brain: Brain = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
export const setBrain = (b: Brain) => {
  brain = b;
  calls.length = 0;
};

/** Everything the model can read in this request, as one string. */
export const contextText = (req: Req) => (req.system ?? "") + "\n" + JSON.stringify(req.messages);

class AnthropicError extends Error {}
export default class Anthropic {
  static AnthropicError = AnthropicError;
  beta = {
    messages: {
      stream: (req: Req) => {
        calls.push(req);
        const msg = { id: "m", type: "message", role: "assistant", model: "x", usage: { input_tokens: 1, output_tokens: 1 }, ...brain(req, calls.length) };
        return { on: () => undefined, finalMessage: async () => msg };
      },
      parse: async () => {
        throw new AnthropicError("structured output not scripted in this PoC");
      },
      create: async () => {
        throw new AnthropicError("not scripted in this PoC");
      },
    },
  };
  messages = this.beta.messages;
}
export { Anthropic, AnthropicError };
