import type { Server } from "node:http";

export type Client = { cookie: string; base: string };

export async function listen(createApp: () => { listen: (p: number) => Server }) {
  const server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return { server, base };
}

/** JSON request; ip goes into X-Forwarded-For (the app trusts one proxy hop). */
export async function call(base: string, method: string, path: string, body?: unknown, opts: { cookie?: string; ip?: string; host?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.ip) headers["x-forwarded-for"] = opts.ip;
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: r.status, json, setCookie: r.headers.get("set-cookie") ?? "" };
}

export async function register(base: string, email: string, business: string, ip = "198.51.100.7") {
  const r = await call(base, "POST", "/api/auth/register", { name: "Mallory", email, password: "Vq8#tz!Lm29xRw", workspaceName: business, locale: "he" }, { ip });
  if (r.status !== 200) throw new Error(`register ${r.status} ${JSON.stringify(r.json)}`);
  const cookie = r.setCookie.split(";")[0];
  return cookie;
}
