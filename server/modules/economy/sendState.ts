/**
 * 7D.16 M1: did a paid call reach the provider? Decides what the budget keeps when a call fails.
 *
 *   not_sent    certain: no HTTP request reached the provider. Either the client never started a request (the SDK
 *               refused before fetch: no credentials, its own validation; or our code failed before the request), or
 *               every attempt failed before a connection existed (connection refused, DNS failure, unreachable
 *               network, TCP connect timeout). Released: nothing can be billed.
 *   rejected    every attempt that connected was answered with an HTTP error status (4xx/5xx): the provider refused
 *               the request and generated nothing. Released at $0 (errors are not billed).
 *   unknown     a request went out and its outcome is not known: a timeout or a reset after connecting, a stream that
 *               broke after a 200, a mid-stream error event, a response the SDK could not parse. Held at the worst
 *               case (conservative) until resolved (budget.ts resolveUnknown).
 *
 * How it is known: the model client is built with `probedFetch`, which records every HTTP attempt (the SDK's retries
 * included) in the async scope of the budgeted call. When the probe has no record (a test double, a client without
 * the probe), the error itself is read, and anything unclear is "unknown".
 *
 * What the Anthropic SDK (1.17) guarantees, read from its code: CredentialsError and the "Streaming is required" error
 * are thrown before fetch; a fetch that rejects becomes APIConnectionError (cause = the fetch error), or
 * APIConnectionTimeoutError when it looks like a timeout, after up to 2 retries (only the last attempt's error is
 * thrown: the probe sees all of them); an HTTP error status becomes APIError with that status; an `error` event inside
 * a 200 stream becomes APIError with no status. APIConnectionError alone does NOT mean "not sent": a reset after the
 * request was written is the same class. Only the connect-phase codes below are taken as "never connected".
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type SendOutcome = "not_sent" | "rejected" | "unknown";
type Attempt = { status?: number; error?: "pre_connect" | "after_connect" };
type Probe = { clientUsed: boolean; attempts: Attempt[] };

const probe = new AsyncLocalStorage<Probe>();

/** Errors that happen before a TCP/TLS connection exists: the request bytes were never written. */
const PRE_CONNECT = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EAI_NONAME",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EADDRNOTAVAIL",
  "UND_ERR_CONNECT_TIMEOUT",
  "CERT_HAS_EXPIRED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "ERR_TLS_CERT_ALTNAME_INVALID",
]);

/** The error codes in an error's cause chain (undici puts the socket error in `cause`). */
function codes(e: unknown): string[] {
  const out: string[] = [];
  for (
    let x = e as { code?: unknown; cause?: unknown } | undefined, i = 0;
    x && typeof x === "object" && i < 6;
    x = x.cause as typeof x, i++
  )
    if (typeof x.code === "string") out.push(x.code);
  return out;
}
export const preConnect = (e: unknown) =>
  codes(e).some((c) => PRE_CONNECT.has(c));

/** The fetch the model client uses: the same request, recorded per attempt. Resolves the global fetch per call. */
export const probedFetch: typeof fetch = async (input, init) => {
  const p = probe.getStore();
  const a: Attempt = {};
  p?.attempts.push(a);
  try {
    const res = await globalThis.fetch(input, init);
    a.status = res.status;
    return res;
  } catch (e) {
    a.error = preConnect(e) ? "pre_connect" : "after_connect";
    throw e;
  }
};

/** Called by llm() when it hands out a client that sends through probedFetch. */
export function markClient(probed: boolean) {
  const p = probe.getStore();
  if (p && probed) p.clientUsed = true;
}

export function withSendProbe<T>(fn: () => Promise<T>): {
  run: Promise<T>;
  probe: Probe;
} {
  const p: Probe = { clientUsed: false, attempts: [] };
  return { run: probe.run(p, async () => await fn()), probe: p };
}

const nameOf = (e: unknown) =>
  (e as { constructor?: { name?: string } })?.constructor?.name ?? "";
const status = (e: unknown) => (e as { status?: unknown })?.status;
const isSdk = (e: unknown, cls: string) => {
  for (let p = e && Object.getPrototypeOf(e); p; p = Object.getPrototypeOf(p))
    if (p.constructor?.name === cls) return true;
  return false;
};

/** What happened to a failed call: from the probe's record when it has one, else from the error. */
export function classifySend(
  e: unknown,
  p?: Probe,
): { outcome: SendOutcome; why: string } {
  if (p && p.attempts.length) {
    if (p.attempts.every((a) => a.error === "pre_connect"))
      return {
        outcome: "not_sent",
        why: `never connected (${p.attempts.length} attempts: ${codes(e).join(",") || nameOf(e)})`,
      };
    if (
      p.attempts.every(
        (a) =>
          a.error === "pre_connect" ||
          (a.status !== undefined && a.status >= 400),
      )
    )
      return {
        outcome: "rejected",
        why: `answered with HTTP ${p.attempts.map((a) => a.status ?? "-").join(",")}`,
      };
    return {
      outcome: "unknown",
      why: `sent, state unknown: ${p.attempts.map((a) => a.status ?? a.error).join(",")}; ${String((e as Error)?.message ?? e).slice(0, 80)}`,
    };
  }
  if (p?.clientUsed)
    return {
      outcome: "not_sent",
      why: `no request was started: ${String((e as Error)?.message ?? e).slice(0, 80)}`,
    };
  // No record from the probe (a client without it, or a test double): read the error.
  if (
    isSdk(e, "CredentialsError") ||
    (isSdk(e, "AnthropicError") &&
      /authentication method|apiKey|authToken|credentials/i.test(
        (e as Error).message,
      ))
  )
    return { outcome: "not_sent", why: "not sent: no credentials" };
  if (
    isSdk(e, "AnthropicError") &&
    !isSdk(e, "APIError") &&
    /^Streaming is required/.test((e as Error).message)
  )
    return {
      outcome: "not_sent",
      why: "not sent: refused by the SDK before the request",
    };
  if (isSdk(e, "APIConnectionTimeoutError") || isSdk(e, "APIUserAbortError"))
    return { outcome: "unknown", why: `sent, state unknown: ${nameOf(e)}` };
  if (isSdk(e, "APIConnectionError"))
    return preConnect(e)
      ? { outcome: "not_sent", why: `never connected: ${codes(e).join(",")}` }
      : {
          outcome: "unknown",
          why: `sent, state unknown: ${String((e as Error).message).slice(0, 80)}`,
        };
  if (isSdk(e, "APIError") && typeof status(e) === "number")
    return { outcome: "rejected", why: `api error ${status(e)}` };
  return {
    outcome: "unknown",
    why: `sent, state unknown: ${String((e as Error)?.message ?? e).slice(0, 80)}`,
  };
}

/** The same rules for a plain fetch to another provider (pictures): an error thrown by fetch itself. */
export function classifyFetchError(e: unknown): SendOutcome {
  return preConnect(e) ? "not_sent" : "unknown";
}
