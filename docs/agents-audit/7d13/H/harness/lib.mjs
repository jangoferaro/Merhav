export class Client {
  constructor(base) { this.base = base; this.cookie = ""; }
  async req(method, path, body) {
    const t0 = performance.now();
    const res = await fetch(this.base + path, { method, headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(this.cookie ? { cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const sc = res.headers.getSetCookie?.() ?? [];
    for (const c of sc) { const kv = c.split(";")[0]; const [k] = kv.split("="); const parts = this.cookie ? this.cookie.split("; ").filter((p) => !p.startsWith(k + "=")) : []; parts.push(kv); this.cookie = parts.join("; "); }
    const text = await res.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, ms: performance.now() - t0 };
  }
  get(p) { return this.req("GET", p); } post(p, b = {}) { return this.req("POST", p, b); } put(p, b) { return this.req("PUT", p, b); } patch(p, b) { return this.req("PATCH", p, b); } del(p) { return this.req("DELETE", p); }
}
export function must(r, what) { if (r.status >= 400) { throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 300)}`); } return r.data; }
