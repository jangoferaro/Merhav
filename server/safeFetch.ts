import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import { ENV } from "./env";

/**
 * Fetching a page someone gave us (their own website) without letting it reach our insides: only
 * http(s) on the usual ports, every address the name resolves to must be public (checked at connect
 * time, so a name can't switch to 127.0.0.1 between the check and the request), redirects followed by
 * hand and re-checked, a size cap and a timeout.
 */

const blocked = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) blocked.addSubnet(a, p, "ipv4");
for (const [a, p] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96], ["2001:db8::", 32], ["::", 96], ["2002::", 16], ["100::", 64], ["64:ff9b:1::", 48], ["::ffff:0:0:0", 96]] as const) blocked.addSubnet(a, p, "ipv6");

export function isPublicAddress(ip: string) {
  const v = net.isIP(ip);
  if (!v) return false;
  if (v === 6) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    return !blocked.check(ip, "ipv6");
  }
  return !blocked.check(ip, "ipv4");
}

/** A URL we are willing to open: http(s), default ports, no credentials, a real host name or public IP. */
export function allowedUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return isPublicAddress(host) ? u : null;
  if (!host.includes(".") || /\.(local|internal|localhost|lan|home|corp)$/i.test(host) || host === "localhost") return null;
  return u;
}

export const guardedLookup: net.LookupFunction = (hostname, options, cb) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err, "", 4);
    const list = (addresses as dns.LookupAddress[]).filter((a) => isPublicAddress(a.address));
    if (!list.length || list.length !== (addresses as dns.LookupAddress[]).length) return cb(Object.assign(new Error("blocked address"), { code: "EBLOCKED" }), "", 4);
    if ((options as { all?: boolean }).all) return (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    cb(null, list[0].address, list[0].family);
  });
};

export type Fetched = { url: string; status: number; type: string; body: Buffer };
export type Fetcher = (url: string, opts?: { maxBytes?: number; accept?: string }) => Promise<Fetched>;

/** Each deployment is one market: the Italian site reads pages as AigentiBot and asks for Italian first. */
const IT = ENV.market === "it";
export const BOT_TOKEN = IT ? "aigentibot" : "beesnessbot";
const UA = IT ? "Mozilla/5.0 (compatible; AigentiBot/1.0; +https://aigenti.it/bot)" : "Mozilla/5.0 (compatible; BeesnessBot/1.0; +https://beesness.ai/bot)";
const LANG = IT ? "it,en;q=0.8" : "he,en;q=0.8";

function once(u: URL, maxBytes: number, accept: string): Promise<Fetched & { location?: string }> {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === "https:" ? https : http;
    const req = mod.request(
      u,
      { method: "GET", lookup: guardedLookup, timeout: 12_000, headers: { "User-Agent": UA, Accept: accept, "Accept-Encoding": "gzip, deflate, br", "Accept-Language": LANG } },
      (res) => {
        const status = res.statusCode ?? 0;
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location) {
          res.resume();
          return resolve({ url: u.href, status, type: "", body: Buffer.alloc(0), location });
        }
        const enc = String(res.headers["content-encoding"] ?? "");
        const stream = enc.includes("br") ? res.pipe(zlib.createBrotliDecompress()) : enc.includes("gzip") ? res.pipe(zlib.createGunzip()) : enc.includes("deflate") ? res.pipe(zlib.createInflate()) : res;
        const parts: Buffer[] = [];
        let size = 0;
        stream.on("data", (c: Buffer) => {
          size += c.length;
          if (size > maxBytes) {
            req.destroy();
            stream.destroy();
            resolve({ url: u.href, status, type: String(res.headers["content-type"] ?? ""), body: Buffer.concat(parts) });
            return;
          }
          parts.push(c);
        });
        stream.on("end", () => resolve({ url: u.href, status, type: String(res.headers["content-type"] ?? ""), body: Buffer.concat(parts) }));
        stream.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    // A whole answer within 20 s: a server dripping a byte at a time can't hold us (or the scheduler).
    const deadline = setTimeout(() => req.destroy(new Error("timeout")), 20_000);
    deadline.unref();
    req.on("close", () => clearTimeout(deadline));
    req.on("error", reject);
    req.end();
  });
}

export const safeFetch: Fetcher = async (raw, opts = {}) => {
  let u = allowedUrl(raw);
  for (let hop = 0; hop < 5; hop++) {
    if (!u) throw new Error("url not allowed");
    const r = await once(u, opts.maxBytes ?? 1_500_000, opts.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5");
    if (!r.location) return r;
    u = allowedUrl(new URL(r.location, u).href);
  }
  throw new Error("too many redirects");
};
