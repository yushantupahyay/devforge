import dns from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { Agent, fetch, FormData, type Response as UndiciResponse } from "undici";

/* Server-side relay for the API Tester, so requests aren't blocked by CORS.
   Only public internet hosts are allowed — private, loopback, link-local and
   cloud-metadata addresses are refused so the site can't be used to reach
   internal networks. */

const TIMEOUT_MS     = 20_000;
const MAX_RESPONSE   = 5 * 1024 * 1024;
const MAX_BODY       = 2 * 1024 * 1024;
const RATE_LIMIT     = 60;          // requests…
const RATE_WINDOW_MS = 60_000;      // …per minute, per client IP
const METHODS        = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const DROP_HEADERS   = new Set(["host", "content-length", "connection", "keep-alive", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authorization", "proxy-connection"]);

interface ProxyRequest {
  method: string;
  url: string;
  headers?: [string, string][];
  body?: string;
  form?: [string, string][];
}

function isPrivateV4(ip: string) {
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||   // carrier-grade NAT
    (a === 169 && b === 254) ||             // link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19));
}

function isPrivateV6(ip: string) {
  const x = ip.toLowerCase();
  if (x === "::" || x === "::1") return true;
  if (x.startsWith("::ffff:")) {
    const v4 = x.slice(7);
    return isIP(v4) === 4 ? isPrivateV4(v4) : true;
  }
  return /^(fc|fd|fe[89ab]|ff|64:ff9b:)/.test(x);
}

const isPrivate = (ip: string) => (isIP(ip) === 4 ? isPrivateV4(ip) : isPrivateV6(ip));

async function assertPublicHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal"))
    throw new Error(`"${host}" is a local address. Switch to Direct mode to call APIs on your own machine.`);
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addrs.length) throw new Error(`Could not resolve "${host}".`);
  if (addrs.some(a => isPrivate(a.address)))
    throw new Error(`"${host}" resolves to a private network address. Switch to Direct mode to call local or intranet APIs.`);
}

/* The check above runs before the request, but DNS can return a different
   answer by the time fetch connects (DNS rebinding). This lookup runs at
   connect time, so the address actually dialled is the one that gets checked. */
const BLOCKED = "EBLOCKEDADDRESS";
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return callback(err, "", 0);
    if (!addrs.length || addrs.some(a => isPrivate(a.address))) {
      const e: NodeJS.ErrnoException = new Error(`${hostname} resolved to a private address`);
      e.code = BLOCKED;
      return callback(e, "", 0);
    }
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addrs);
    // single-address callers get IPv4 first — many hosts have no working IPv6 route
    const pick = addrs.find(a => a.family === 4) ?? addrs[0];
    callback(null, pick.address, pick.family);
  });
};
// autoSelectFamily makes Node request every address and race IPv4/IPv6 ("happy eyeballs")
const agent = new Agent({ connect: { lookup: safeLookup, autoSelectFamily: true } });

/* In-memory per-IP limiter. Each server instance counts separately, so on
   multi-instance/serverless hosting this is a soft limit — use the host's
   rate limiting too if the proxy gets abused. */
const hits = new Map<string, number[]>();
function rateLimited(ip: string): number {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter(t => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    hits.set(ip, recent);
    return Math.ceil((recent[0] + RATE_WINDOW_MS - now) / 1000);
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some(t => now - t < RATE_WINDOW_MS)) hits.delete(k);
  return 0;
}

function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim()
    || request.headers.get("x-real-ip")
    || "unknown";
}

const fail = (error: string, status = 400, headers?: HeadersInit) => Response.json({ error }, { status, headers });

export async function POST(request: Request) {
  // only serve the tool's own page, not other websites' scripts
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) return fail("Cross-origin use of this proxy is not allowed.", 403);

  const retryAfter = rateLimited(clientIp(request));
  if (retryAfter) return fail(`Too many requests — the proxy allows ${RATE_LIMIT} per minute. Try again in ${retryAfter}s.`, 429, { "Retry-After": String(retryAfter) });

  let req: ProxyRequest;
  try { req = await request.json(); } catch { return fail("Invalid proxy request."); }

  const method = String(req.method || "GET").toUpperCase();
  if (!METHODS.has(method)) return fail(`Unsupported method ${method}.`);

  let target: URL;
  try { target = new URL(req.url); } catch { return fail("Enter a valid URL, including http:// or https://."); }
  if (target.protocol !== "http:" && target.protocol !== "https:") return fail("Only http and https URLs are supported.");
  if (target.username || target.password) return fail("Put credentials in the Auth tab instead of the URL.");

  try { await assertPublicHost(target.hostname); }
  catch (e) { return fail(e instanceof Error ? e.message : "Host not allowed."); }

  const headers = new Headers();
  for (const [k, v] of req.headers ?? []) {
    if (!k || DROP_HEADERS.has(k.toLowerCase())) continue;
    try { headers.append(k, v); } catch { return fail(`Invalid header "${k}".`); }
  }

  let body: string | FormData | undefined;
  if (method !== "GET" && method !== "HEAD") {
    if (req.form) {
      const fd = new FormData();
      for (const [k, v] of req.form) fd.append(k, v);
      headers.delete("content-type"); // fetch sets the multipart boundary
      body = fd;
    } else if (req.body) {
      if (req.body.length > MAX_BODY) return fail("Request body is larger than 2 MB.");
      body = req.body;
    }
  }

  const started = performance.now();
  let res: UndiciResponse;
  try {
    // redirects are returned as-is so a public URL can't bounce the proxy to a private one
    res = await fetch(target, { method, headers: [...headers], body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), dispatcher: agent });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    if (err.name === "TimeoutError") return fail(`No response within ${TIMEOUT_MS / 1000} seconds.`, 504);
    if (err.cause?.code === BLOCKED) return fail(`"${target.hostname}" resolves to a private network address. Switch to Direct mode to call local or intranet APIs.`);
    return fail(`Could not connect: ${err.cause?.code ?? err.cause?.message ?? err.message}`, 502);
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE) { await reader.cancel(); return fail("Response is larger than 5 MB.", 502); }
      chunks.push(value);
    }
  }
  const time = Math.round(performance.now() - started);

  const resHeaders: [string, string][] = [];
  res.headers.forEach((v, k) => { if (k !== "set-cookie") resHeaders.push([k, v]); });
  for (const c of res.headers.getSetCookie()) resHeaders.push(["set-cookie", c]);

  return Response.json({
    status: res.status,
    statusText: res.statusText,
    headers: resHeaders,
    body: Buffer.concat(chunks).toString("base64"),
    size,
    time,
  });
}
