/**
 * A hard spending cap for one process (an experiment run), checked before every request to a paid AI
 * service, retries included: it wraps the process's fetch, which the Anthropic SDK and the OpenAI critic
 * both use. Each request first reserves its worst case (its input, counted high, plus its whole output
 * allowance); a request whose worst case would take the total past the cap is never sent. After the
 * answer, the reservation is replaced by the cost the service reported (the reservation stays charged
 * when no usage could be read). Only the endpoints a run allows are reachable; every other paid AI
 * endpoint (image generation, music, speech) is refused outright.
 *
 * Nothing here is installed by the server: only a script that calls installBudgetGuard is capped.
 */
export type Price = { in: number; out: number; cacheRead?: number; cacheWrite?: number; perSearch?: number };
export type Provider = "anthropic" | "openai";
export type Entry = {
  at: number;
  label: string;
  provider: Provider | "other";
  path: string;
  model: string;
  reservedUsd: number;
  chargedUsd: number;
  /** "reserve": written before a request is sent (charged at its worst case, so a crash cannot lose it);
   * "settle": written after the answer, charging the difference to the reported cost. */
  kind?: "reserve" | "settle";
  status: number | "blocked" | "error" | "sent";
  usage?: Usage;
  note?: string;
};
export type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number; searches: number };
export class BudgetError extends Error {}

const AI_HOSTS = ["api.anthropic.com", "api.openai.com", "api.elevenlabs.io"];
/** Images in a request count as this many input tokens each (above what the services charge for one). */
const IMAGE_TOKENS = 12_000;

/** Input tokens, counted high: one token per character of text, base64 images at a fixed allowance. */
export function inputBound(body: string): number {
  let images = 0;
  const text = body.replace(/"(?:data:image\/[a-z]+;base64,)?[A-Za-z0-9+/=]{2000,}"/g, () => {
    images++;
    return '""';
  });
  return [...text].length + images * IMAGE_TOKENS;
}

export function costOf(p: Price, u: Partial<Usage> & { input: number; output: number }) {
  return (u.input * p.in + u.output * p.out + (u.cacheRead ?? 0) * (p.cacheRead ?? p.in) + (u.cacheWrite ?? 0) * (p.cacheWrite ?? p.in)) / 1e6 + (u.searches ?? 0) * (p.perSearch ?? 0);
}

/** Usage read from an answer: JSON, or a stream of server-sent events (the largest value of each count). */
export function readUsage(provider: Provider, text: string): Usage | null {
  const docs: Record<string, any>[] = [];
  try {
    docs.push(JSON.parse(text));
  } catch {
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue;
      try {
        docs.push(JSON.parse(line.slice(5)));
      } catch {
        /* a line that is not JSON */
      }
    }
  }
  const all = docs.flatMap((d) => [d?.usage, d?.message?.usage, d?.response?.usage].filter(Boolean)) as Record<string, any>[];
  if (!all.length) return null;
  const max = (k: (u: Record<string, any>) => unknown) => Math.max(0, ...all.map((u) => Number(k(u)) || 0));
  if (provider === "openai") return { input: max((u) => u.input_tokens), output: max((u) => u.output_tokens), cacheRead: 0, cacheWrite: 0, searches: 0 };
  return {
    input: max((u) => u.input_tokens),
    output: max((u) => u.output_tokens),
    cacheRead: max((u) => u.cache_read_input_tokens),
    cacheWrite: max((u) => u.cache_creation_input_tokens),
    searches: max((u) => u.server_tool_use?.web_search_requests),
  };
}

export function installBudgetGuard(o: {
  capUsd: number;
  /** Already spent under this cap by an earlier process (read back from its ledger), so a restart cannot spend it twice. */
  spentBefore?: number;
  prices: Record<Provider, Price>;
  /** The only paid endpoints this run may reach (path endings). */
  allow: Record<Provider, string[]>;
  /** The base URLs the services are reached at, when they are not the public ones. */
  hosts?: Partial<Record<Provider, string>>;
  onEntry?: (e: Entry) => void;
}) {
  const real = globalThis.fetch;
  const ledger: Entry[] = [];
  let label = "";
  let pending: Promise<void>[] = [];
  const spent = () => (o.spentBefore ?? 0) + ledger.reduce((s, e) => s + e.chargedUsd, 0);
  const host: Record<Provider, string> = {
    anthropic: o.hosts?.anthropic ? new URL(o.hosts.anthropic).host : "api.anthropic.com",
    openai: o.hosts?.openai ? new URL(o.hosts.openai).host : "api.openai.com",
  };
  const push = (e: Entry) => {
    ledger.push(e);
    o.onEntry?.(e);
  };

  const guarded = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    // A service is known by its host; when two share one (a local stand-in), by the endpoint asked for.
    const onHost = (["anthropic", "openai"] as Provider[]).filter((p) => url.host === host[p]);
    const provider: Provider | null = onHost.find((p) => o.allow[p].some((a) => url.pathname.endsWith(a))) ?? onHost[0] ?? null;
    if (!provider) {
      if (AI_HOSTS.includes(url.host)) {
        push({ at: Date.now(), label, provider: "other", path: `${url.host}${url.pathname}`, model: "", reservedUsd: 0, chargedUsd: 0, status: "blocked", note: "not allowed in this run" });
        throw new BudgetError(`blocked: ${url.host}${url.pathname} is not allowed in this run`);
      }
      return real(input, init);
    }
    if (!o.allow[provider].some((p) => url.pathname.endsWith(p))) {
      push({ at: Date.now(), label, provider, path: url.pathname, model: "", reservedUsd: 0, chargedUsd: 0, status: "blocked", note: "endpoint not allowed in this run" });
      throw new BudgetError(`blocked: ${url.pathname} is not allowed in this run`);
    }
    // Earlier answers are settled first, so the check below sees every cost already incurred.
    await Promise.all(pending);
    pending = [];
    const body = typeof init?.body === "string" ? init.body : "";
    let req: Record<string, any> = {};
    try {
      req = JSON.parse(body);
    } catch {
      /* not JSON: the bound below still counts its characters */
    }
    const p = o.prices[provider];
    const outMax = Number(provider === "anthropic" ? req.max_tokens : req.max_output_tokens) || 32_000;
    const searches = ((req.tools ?? []) as any[]).filter((t) => /web_search/.test(t?.type ?? "")).reduce((s, t) => s + (Number(t.max_uses) || 10), 0);
    const reserve = costOf({ ...p, in: Math.max(p.in, p.cacheWrite ?? 0) }, { input: inputBound(body), output: outMax, searches });
    const model = String(req.model ?? "");
    if (spent() + reserve > o.capUsd) {
      push({ at: Date.now(), label, provider, path: url.pathname, model, reservedUsd: reserve, chargedUsd: 0, status: "blocked", note: `would pass the cap: spent ${spent().toFixed(4)} + worst case ${reserve.toFixed(4)} > ${o.capUsd}` });
      throw new BudgetError(`budget: this request could cost up to $${reserve.toFixed(2)}, $${(o.capUsd - spent()).toFixed(2)} is left`);
    }
    // Written down before the request leaves: if the process dies now, the worst case stays charged.
    push({ at: Date.now(), label, provider, path: url.pathname, model, reservedUsd: reserve, chargedUsd: reserve, kind: "reserve", status: "sent" });
    let res: Response;
    try {
      res = await real(input, init);
    } catch (e) {
      // A request that may have reached the service stays charged at its worst case.
      push({ at: Date.now(), label, provider, path: url.pathname, model, reservedUsd: reserve, chargedUsd: 0, kind: "settle", status: "error", note: (e as Error).message });
      throw e;
    }
    const at = Date.now();
    const lbl = label;
    const ok = res.ok;
    const status = res.status;
    pending.push(
      res
        .clone()
        .text()
        .then(
          (t) => {
            const u = ok ? readUsage(provider, t) : null;
            // A refused request (4xx/5xx) is not billed; an answer whose usage cannot be read keeps its reservation.
            const charged = !ok ? 0 : u ? costOf(p, u) : reserve;
            push({ at, label: lbl, provider, path: url.pathname, model, reservedUsd: reserve, chargedUsd: charged - reserve, kind: "settle", status, usage: u ?? undefined, note: ok && !u ? "usage unreadable: charged the reservation" : undefined });
          },
          () => {
            push({ at, label: lbl, provider, path: url.pathname, model, reservedUsd: reserve, chargedUsd: 0, kind: "settle", status, note: "answer unreadable: charged the reservation" });
          },
        ),
    );
    return res;
  };
  globalThis.fetch = guarded as typeof fetch;
  return {
    ledger,
    spent,
    setLabel: (l: string) => {
      label = l;
    },
    settle: async () => {
      await Promise.all(pending);
      pending = [];
    },
    uninstall: () => {
      globalThis.fetch = real;
    },
  };
}
