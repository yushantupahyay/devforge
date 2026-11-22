"use client";

import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";

type Method   = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
type BodyType = "none" | "json" | "text" | "xml" | "urlencoded" | "form";
type AuthType = "none" | "bearer" | "basic" | "apikey";
type Mode     = "proxy" | "direct";
type ReqTab   = "params" | "headers" | "body" | "auth" | "history";

interface KV { id: number; key: string; value: string; on: boolean }
interface Auth { type: AuthType; token: string; user: string; pass: string; keyName: string; keyValue: string; keyIn: "header" | "query" }
interface BuiltRequest { method: Method; url: string; headers: [string, string][]; body?: string; form?: [string, string][] }
interface Resp { status: number; statusText: string; headers: [string, string][]; bytes: Uint8Array; size: number; time: number; via: Mode }
interface HistoryItem {
  id: number; at: number; status?: number;
  method: Method; url: string; params: KV[]; headers: KV[];
  bodyType: BodyType; bodyText: string; formRows: KV[]; authType: AuthType;
}

const METHODS: { m: Method; color: string }[] = [
  { m: "GET",     color: "#059669" },
  { m: "POST",    color: "#d97706" },
  { m: "PUT",     color: "#2563eb" },
  { m: "PATCH",   color: "#7c3aed" },
  { m: "DELETE",  color: "#e11d48" },
  { m: "HEAD",    color: "#0891b2" },
  { m: "OPTIONS", color: "#db2777" },
];
const methodColor = (m: Method) => METHODS.find(x => x.m === m)!.color;

const BODY_TYPES: { t: BodyType; label: string; contentType?: string }[] = [
  { t: "none",       label: "None" },
  { t: "json",       label: "JSON",                  contentType: "application/json" },
  { t: "text",       label: "Text",                  contentType: "text/plain" },
  { t: "xml",        label: "XML",                   contentType: "application/xml" },
  { t: "urlencoded", label: "x-www-form-urlencoded", contentType: "application/x-www-form-urlencoded" },
  { t: "form",       label: "form-data" },
];

const HISTORY_KEY = "ineedtools-api-history";
const EMPTY_AUTH: Auth = { type: "none", token: "", user: "", pass: "", keyName: "X-API-Key", keyValue: "", keyIn: "header" };

let nextId = 1;
const kv = (key = "", value = "", on = true): KV => ({ id: nextId++, key, value, on });

/* ── helpers ─────────────────────────────────────────── */
function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

const dec = (s: string) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } };

function splitUrl(u: string): [string, string] {
  const i = u.indexOf("?");
  return i < 0 ? [u, ""] : [u.slice(0, i), u.slice(i + 1)];
}

function parseQuery(q: string): KV[] {
  return q.split("&").filter(Boolean).map(p => {
    const [k, ...v] = p.split("=");
    return kv(dec(k), dec(v.join("=")));
  });
}

function buildQuery(rows: KV[]) {
  return rows.filter(r => r.on && r.key)
    .map(r => encodeURIComponent(r.key) + (r.value !== "" ? `=${encodeURIComponent(r.value)}` : ""))
    .join("&");
}

function withScheme(u: string) {
  const t = u.trim();
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(t)) return t;
  return (/^(localhost|127\.|\[::1\])/i.test(t) ? "http://" : "https://") + t;
}

function base64Utf8(s: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}

function fromBase64(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const shq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

function toCurl(r: BuiltRequest) {
  const parts = [r.method === "HEAD" ? "curl -I" : r.method === "GET" ? "curl" : `curl -X ${r.method}`, shq(r.url)];
  for (const [k, v] of r.headers) parts.push(`-H ${shq(`${k}: ${v}`)}`);
  if (r.form) for (const [k, v] of r.form) parts.push(`-F ${shq(`${k}=${v}`)}`);
  else if (r.body) parts.push(`--data-raw ${shq(r.body)}`);
  return parts.join(" \\\n  ");
}

function escHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function highlightJson(json: string) {
  return escHtml(json).replace(
    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
    m => {
      let c = "color:#fb923c";
      if (/^"/.test(m)) c = /:$/.test(m) ? "color:#f472b6" : "color:#86efac";
      else if (/true|false/.test(m)) c = "color:#60a5fa";
      else if (/null/.test(m)) c = "color:#94a3b8";
      return `<span style="${c}">${m}</span>`;
    }
  );
}

function statusColor(s: number) {
  if (s < 300) return "#059669";
  if (s < 400) return "#2563eb";
  if (s < 500) return "#d97706";
  return "#e11d48";
}

/* ── key/value table — always keeps one blank row at the end ── */
function KVEditor({ rows, onChange, keyPh = "Key", valuePh = "Value" }: { rows: KV[]; onChange: (rows: KV[]) => void; keyPh?: string; valuePh?: string }) {
  const [blankId, setBlankId] = useState(() => nextId++);
  const display = [...rows, { id: blankId, key: "", value: "", on: true }];
  const update = (id: number, patch: Partial<KV>) => {
    if (id === blankId) {
      // the blank row becomes the real row (same id keeps input focus); a fresh blank takes its place
      onChange([...rows, { id: blankId, key: "", value: "", on: true, ...patch }]);
      setBlankId(nextId++);
    } else onChange(rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  };
  const cell: React.CSSProperties = { width: "100%", padding: "7px 10px", border: "none", outline: "none", fontSize: 12.5, fontFamily: "monospace", background: "transparent", color: "#0f0a1e", boxSizing: "border-box" };
  return (
    <div style={{ borderRadius: 12, border: "1px solid rgba(15,10,30,.1)", overflow: "hidden" }}>
      {display.map((r, i) => {
        const blank = r.id === blankId;
        return (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: "34px 1fr 1.4fr 34px", alignItems: "center", borderTop: i ? "1px solid rgba(15,10,30,.07)" : "none", background: blank ? "rgba(15,10,30,.015)" : "#fff", opacity: r.on || blank ? 1 : 0.5 }}>
            <div style={{ display: "flex", justifyContent: "center" }}>
              {!blank && <input type="checkbox" checked={r.on} onChange={e => update(r.id, { on: e.target.checked })} style={{ accentColor: "#7c3aed", cursor: "pointer" }} />}
            </div>
            <input value={r.key} placeholder={keyPh} onChange={e => update(r.id, { key: e.target.value })} style={{ ...cell, borderLeft: "1px solid rgba(15,10,30,.07)" }} />
            <input value={r.value} placeholder={valuePh} onChange={e => update(r.id, { value: e.target.value })} style={{ ...cell, borderLeft: "1px solid rgba(15,10,30,.07)" }} />
            <div style={{ display: "flex", justifyContent: "center" }}>
              {!blank && (
                <button onClick={() => onChange(rows.filter(x => x.id !== r.id))} title="Remove" style={{ border: "none", background: "none", color: "rgba(15,10,30,.35)", cursor: "pointer", fontSize: 14, fontWeight: 700 }}>✕</button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ══════════════════════════════════════════════════════ */
export default function ApiTester() {
  const [method,    setMethod]    = useState<Method>("GET");
  const [url,       setUrl]       = useState("https://jsonplaceholder.typicode.com/posts/1");
  const [params,    setParams]    = useState<KV[]>([]);
  const [headers,   setHeaders]   = useState<KV[]>([kv("Accept", "application/json")]);
  const [bodyType,  setBodyType]  = useState<BodyType>("none");
  const [bodyText,  setBodyText]  = useState("");
  const [formRows,  setFormRows]  = useState<KV[]>([]);
  const [auth,      setAuth]      = useState<Auth>(EMPTY_AUTH);
  const [mode,      setMode]      = useState<Mode>("proxy");
  const [tab,       setTab]       = useState<ReqTab>("params");
  const [resp,      setResp]      = useState<Resp | null>(null);
  const [error,     setError]     = useState("");
  const [loading,   setLoading]   = useState(false);
  const [respTab,   setRespTab]   = useState<"body" | "headers">("body");
  const [bodyView,  setBodyView]  = useState<"pretty" | "raw" | "preview">("pretty");
  const [history,   setHistory]   = useState<HistoryItem[]>([]);
  const [showCurl,  setShowCurl]  = useState(false);
  const [copied,    setCopied]    = useState("");
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try { const h = localStorage.getItem(HISTORY_KEY); if (h) setHistory(JSON.parse(h)); } catch { /* storage unavailable */ }
  }, []);

  const saveHistory = (items: HistoryItem[]) => {
    setHistory(items);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(items)); } catch { /* storage unavailable */ }
  };

  /* URL query and Params tab stay in sync */
  const onUrlChange = (v: string) => {
    setUrl(v);
    setParams(prev => [...parseQuery(splitUrl(v)[1]), ...prev.filter(p => !p.on)]);
  };
  const onParamsChange = (rows: KV[]) => {
    setParams(rows);
    const q = buildQuery(rows);
    setUrl(splitUrl(url)[0] + (q ? `?${q}` : ""));
  };

  const buildRequest = useCallback((): BuiltRequest => {
    let full = withScheme(url);
    const hdrs: [string, string][] = headers.filter(h => h.on && h.key).map(h => [h.key, h.value]);
    const has = (name: string) => hdrs.some(([k]) => k.toLowerCase() === name.toLowerCase());

    if (auth.type === "bearer" && auth.token && !has("authorization")) hdrs.push(["Authorization", `Bearer ${auth.token}`]);
    if (auth.type === "basic" && (auth.user || auth.pass) && !has("authorization")) hdrs.push(["Authorization", `Basic ${base64Utf8(`${auth.user}:${auth.pass}`)}`]);
    if (auth.type === "apikey" && auth.keyName && auth.keyValue) {
      if (auth.keyIn === "header") { if (!has(auth.keyName)) hdrs.push([auth.keyName, auth.keyValue]); }
      else full += `${full.includes("?") ? "&" : "?"}${encodeURIComponent(auth.keyName)}=${encodeURIComponent(auth.keyValue)}`;
    }

    const req: BuiltRequest = { method, url: full, headers: hdrs };
    if (method === "GET" || method === "HEAD" || bodyType === "none") return req;

    if (bodyType === "form") {
      req.form = formRows.filter(r => r.on && r.key).map(r => [r.key, r.value]);
      return req;
    }
    req.body = bodyType === "urlencoded"
      ? new URLSearchParams(formRows.filter(r => r.on && r.key).map(r => [r.key, r.value])).toString()
      : bodyText;
    const ct = BODY_TYPES.find(b => b.t === bodyType)!.contentType;
    if (ct && !has("content-type")) hdrs.push(["Content-Type", ct]);
    return req;
  }, [url, headers, auth, method, bodyType, bodyText, formRows]);

  const send = async () => {
    if (!url.trim() || loading) return;
    const req = buildRequest();
    setLoading(true); setError(""); setResp(null); setBodyView("pretty");
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let status: number | undefined;

    try {
      let result: Resp;
      if (mode === "proxy") {
        const r = await fetch("/api/proxy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req), signal: ctrl.signal });
        const data = await r.json();
        if (data.error) throw new Error(data.error);
        result = { status: data.status, statusText: data.statusText, headers: data.headers, bytes: fromBase64(data.body), size: data.size, time: data.time, via: "proxy" };
      } else {
        let body: BodyInit | undefined = req.body;
        if (req.form) { const fd = new FormData(); req.form.forEach(([k, v]) => fd.append(k, v)); body = fd; }
        const t0 = performance.now();
        const r = await fetch(req.url, { method: req.method, headers: req.headers, body, signal: ctrl.signal });
        const bytes = new Uint8Array(await r.arrayBuffer());
        const hs: [string, string][] = [];
        r.headers.forEach((v, k) => hs.push([k, v]));
        result = { status: r.status, statusText: r.statusText, headers: hs, bytes, size: bytes.byteLength, time: Math.round(performance.now() - t0), via: "direct" };
      }
      status = result.status;
      setResp(result);
      setRespTab("body");
    } catch (e) {
      const err = e as Error;
      if (err.name === "AbortError") setError("Request cancelled.");
      else if (mode === "direct" && err instanceof TypeError)
        setError("The browser blocked this request — usually CORS (the API doesn't allow calls from this site), a network error, or an invalid certificate. Switch to Proxy mode for public APIs; for your own local API, enable CORS on it.");
      else setError(err.message || "Request failed.");
    } finally {
      setLoading(false);
      abortRef.current = null;
    }

    // auth secrets are deliberately not kept in history
    const item: HistoryItem = { id: Date.now(), at: Date.now(), status, method, url, params, headers, bodyType, bodyText, formRows, authType: auth.type };
    saveHistory([item, ...history.filter(h => !(h.method === method && h.url === url))].slice(0, 30));
  };

  const restore = (h: HistoryItem) => {
    setMethod(h.method); setUrl(h.url); setParams(h.params); setHeaders(h.headers);
    setBodyType(h.bodyType); setBodyText(h.bodyText); setFormRows(h.formRows);
    setAuth(a => ({ ...a, type: h.authType }));
    setTab(h.bodyType !== "none" ? "body" : "params");
  };

  /* ── response decoding ── */
  const view = useMemo(() => {
    if (!resp) return null;
    const ct = (resp.headers.find(([k]) => k.toLowerCase() === "content-type")?.[1] ?? "").toLowerCase();
    const sample = resp.bytes.subarray(0, 1024);
    const isText = /json|xml|text|javascript|html|csv|yaml|urlencoded|graphql/.test(ct) || (!/image|audio|video|octet|pdf|zip/.test(ct) && !sample.includes(0));
    const text = isText ? new TextDecoder().decode(resp.bytes) : "";
    let pretty: string | null = null;
    if (text) { try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* not JSON */ } }
    return { ct, isText, text, pretty, isHtml: ct.includes("html"), isImage: ct.startsWith("image/") };
  }, [resp]);

  const [imageUrl, setImageUrl] = useState("");
  useEffect(() => {
    if (!resp || !view?.isImage) { setImageUrl(""); return; }
    const u = URL.createObjectURL(new Blob([resp.bytes as BlobPart], { type: view.ct }));
    setImageUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [resp, view]);

  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /**/ }
    setCopied(what); setTimeout(() => setCopied(""), 1800);
  };

  const downloadBody = () => {
    if (!resp || !view) return;
    const ext = view.pretty ? "json" : view.ct.includes("xml") ? "xml" : view.isHtml ? "html" : view.isText ? "txt" : view.ct.split("/")[1]?.split(";")[0] || "bin";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([resp.bytes as BlobPart], { type: view.ct || "application/octet-stream" }));
    a.download = `response.${ext}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const hasBody = method !== "GET" && method !== "HEAD";
  const jsonError = useMemo(() => {
    if (bodyType !== "json" || !bodyText.trim()) return "";
    try { JSON.parse(bodyText); return ""; } catch (e) { return (e as Error).message; }
  }, [bodyType, bodyText]);
  const curl = useMemo(() => (showCurl ? toCurl(buildRequest()) : ""), [showCurl, buildRequest]);

  const mColor = methodColor(method);
  const tabCount = (t: ReqTab) =>
    t === "params" ? params.filter(p => p.on && p.key).length
    : t === "headers" ? headers.filter(h => h.on && h.key).length
    : t === "history" ? history.length : 0;

  const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "rgba(15,10,30,.45)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 6, display: "block" };
  const field: React.CSSProperties = { width: "100%", padding: "8px 11px", borderRadius: 10, border: "1px solid rgba(15,10,30,.14)", fontSize: 13, fontFamily: "monospace", color: "#0f0a1e", background: "#fff", outline: "none", boxSizing: "border-box" };
  const pill = (active: boolean, color = "#7c3aed"): React.CSSProperties => ({
    padding: "6px 13px", borderRadius: 9, fontSize: 12, fontWeight: 700, cursor: "pointer", transition: "all .15s",
    border: active ? `1px solid ${color}` : "1px solid rgba(15,10,30,.1)",
    background: active ? `${color}14` : "#fff",
    color: active ? color : "rgba(15,10,30,.5)",
  });
  const smallBtn: React.CSSProperties = { padding: "5px 11px", borderRadius: 8, fontSize: 11.5, fontWeight: 700, cursor: "pointer", background: "rgba(124,58,237,.06)", color: "#7c3aed", border: "1px solid rgba(124,58,237,.2)" };

  return (
    <div style={{ background: "#ffffff" }} className="min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 py-10">

        {/* header */}
        <div style={{ marginBottom: 24 }}>
          <Link href="/" style={{ fontSize: 13, color: "#7c3aed", fontWeight: 600, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5, marginBottom: 16 }}>
            ← Back to iNeedTools
          </Link>
          <h1 style={{ fontSize: 30, fontWeight: 900, color: "#0f0a1e", margin: 0, letterSpacing: -0.5 }}>
            API Tester
          </h1>
          <p style={{ fontSize: 15, color: "rgba(15,10,30,0.55)", marginTop: 6 }}>
            Send HTTP requests and inspect responses — params, headers, JSON/form bodies, auth, history and cURL export. A lightweight Postman in your browser.
          </p>
        </div>

        {/* request bar */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "stretch", marginBottom: 10 }}>
          <div style={{ display: "flex", flex: "1 1 520px", borderRadius: 12, border: `2px solid ${mColor}55`, overflow: "hidden", background: "#fff", boxShadow: `0 4px 18px ${mColor}14` }}>
            <select
              value={method}
              onChange={e => setMethod(e.target.value as Method)}
              style={{ border: "none", outline: "none", padding: "0 12px", fontWeight: 800, fontSize: 13, color: mColor, background: `${mColor}10`, cursor: "pointer", borderRight: `1px solid ${mColor}33` }}
            >
              {METHODS.map(x => <option key={x.m} value={x.m} style={{ color: x.color }}>{x.m}</option>)}
            </select>
            <input
              value={url}
              onChange={e => onUrlChange(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") send(); }}
              placeholder="https://api.example.com/v1/users"
              spellCheck={false}
              style={{ flex: 1, minWidth: 0, border: "none", outline: "none", padding: "12px 14px", fontSize: 14, fontFamily: "monospace", color: "#0f0a1e" }}
            />
          </div>
          <div style={{ display: "flex", padding: 3, borderRadius: 12, background: "rgba(15,10,30,.05)", border: "1px solid rgba(0,0,0,.08)" }}>
            {([["proxy", "Proxy", "Sent from our server — works with any public API (no CORS issues)"], ["direct", "Direct", "Sent from your browser — reaches localhost & intranet APIs, but the API must allow CORS"]] as const).map(([m, l, tip]) => (
              <button key={m} onClick={() => setMode(m)} title={tip} style={{ padding: "6px 14px", borderRadius: 9, fontSize: 12.5, fontWeight: 800, cursor: "pointer", border: "none", background: mode === m ? "#fff" : "transparent", color: mode === m ? "#7c3aed" : "rgba(15,10,30,.45)", boxShadow: mode === m ? "0 2px 8px rgba(15,10,30,.12)" : "none" }}>
                {l}
              </button>
            ))}
          </div>
          {loading ? (
            <button onClick={() => abortRef.current?.abort()} style={{ padding: "0 26px", borderRadius: 12, fontWeight: 800, fontSize: 14, cursor: "pointer", background: "rgba(225,29,72,.08)", color: "#e11d48", border: "1px solid rgba(225,29,72,.25)" }}>
              Cancel
            </button>
          ) : (
            <button onClick={send} disabled={!url.trim()} style={{ padding: "0 30px", borderRadius: 12, fontWeight: 800, fontSize: 14, cursor: "pointer", background: "linear-gradient(135deg,#7c3aed,#6d28d9)", color: "#fff", border: "none", boxShadow: "0 4px 14px rgba(124,58,237,.35)", minHeight: 46 }}>
              Send ➤
            </button>
          )}
        </div>
        <div style={{ fontSize: 11.5, color: "rgba(15,10,30,.42)", marginBottom: 18 }}>
          {mode === "proxy"
            ? "Proxy mode: the request goes through the iNeedTools server, so public APIs work without CORS errors. Local/private addresses are blocked — use Direct for those."
            : "Direct mode: your browser sends the request itself. Great for localhost APIs; the API must allow CORS, and browsers forbid some headers (Cookie, Host, User-Agent…)."}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(420px,1fr))", gap: 22, alignItems: "start" }}>

          {/* ── request config ── */}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", gap: 4, borderBottom: "1px solid rgba(15,10,30,.08)", marginBottom: 14, flexWrap: "wrap" }}>
              {(["params", "headers", "body", "auth", "history"] as ReqTab[]).map(t => {
                const n = tabCount(t);
                const active = tab === t;
                return (
                  <button key={t} onClick={() => setTab(t)} style={{ padding: "8px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", background: "none", border: "none", borderBottom: active ? "2px solid #7c3aed" : "2px solid transparent", color: active ? "#7c3aed" : "rgba(15,10,30,.5)", textTransform: "capitalize", marginBottom: -1 }}>
                    {t}
                    {n > 0 && <span style={{ marginLeft: 5, fontSize: 10.5, padding: "1px 6px", borderRadius: 6, background: "rgba(124,58,237,.1)", color: "#7c3aed" }}>{n}</span>}
                    {t === "body" && hasBody && bodyType !== "none" && <span style={{ marginLeft: 5, width: 6, height: 6, borderRadius: "50%", background: "#059669", display: "inline-block", verticalAlign: "middle" }} />}
                    {t === "auth" && auth.type !== "none" && <span style={{ marginLeft: 5, width: 6, height: 6, borderRadius: "50%", background: "#059669", display: "inline-block", verticalAlign: "middle" }} />}
                  </button>
                );
              })}
            </div>

            {tab === "params" && (
              <>
                <span style={label}>Query Parameters</span>
                <KVEditor rows={params} onChange={onParamsChange} keyPh="parameter" valuePh="value" />
              </>
            )}

            {tab === "headers" && (
              <>
                <span style={label}>Request Headers</span>
                <KVEditor rows={headers} onChange={setHeaders} keyPh="Header-Name" valuePh="value" />
                <div style={{ fontSize: 11.5, color: "rgba(15,10,30,.4)", marginTop: 8 }}>
                  Content-Type and Authorization are added automatically from the Body and Auth tabs unless you set them here.
                </div>
              </>
            )}

            {tab === "body" && (
              !hasBody ? (
                <div style={{ padding: "26px 18px", borderRadius: 12, background: "rgba(15,10,30,.03)", border: "1px dashed rgba(15,10,30,.12)", fontSize: 13, color: "rgba(15,10,30,.45)", textAlign: "center" }}>
                  {method} requests don&apos;t send a body. Choose POST, PUT, PATCH or DELETE to add one.
                </div>
              ) : (
                <>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
                    {BODY_TYPES.map(b => <button key={b.t} onClick={() => setBodyType(b.t)} style={pill(bodyType === b.t)}>{b.label}</button>)}
                  </div>
                  {(bodyType === "json" || bodyType === "text" || bodyType === "xml") && (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                        <span style={{ ...label, marginBottom: 0 }}>Raw {bodyType.toUpperCase()}</span>
                        {bodyType === "json" && bodyText.trim() && !jsonError && (
                          <button onClick={() => setBodyText(JSON.stringify(JSON.parse(bodyText), null, 2))} style={smallBtn}>Beautify</button>
                        )}
                      </div>
                      <textarea
                        className="field field-mono"
                        value={bodyText}
                        onChange={e => setBodyText(e.target.value)}
                        spellCheck={false}
                        placeholder={bodyType === "json" ? '{\n  "title": "foo",\n  "userId": 1\n}' : bodyType === "xml" ? "<item>\n  <name>foo</name>\n</item>" : "plain text body"}
                        style={{ borderRadius: 12, fontSize: 12.5, width: "100%", height: 260, resize: "vertical", boxSizing: "border-box" }}
                      />
                      {jsonError && <div style={{ fontSize: 11.5, color: "#d97706", marginTop: 6, fontFamily: "monospace" }}>⚠ {jsonError} — it will still be sent as-is</div>}
                    </>
                  )}
                  {(bodyType === "urlencoded" || bodyType === "form") && (
                    <KVEditor rows={formRows} onChange={setFormRows} keyPh="field" valuePh="value" />
                  )}
                  {bodyType === "none" && <div style={{ fontSize: 13, color: "rgba(15,10,30,.4)" }}>This request has no body.</div>}
                </>
              )
            )}

            {tab === "auth" && (
              <>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
                  {([["none", "No Auth"], ["bearer", "Bearer Token"], ["basic", "Basic Auth"], ["apikey", "API Key"]] as [AuthType, string][]).map(([t, l]) => (
                    <button key={t} onClick={() => setAuth(a => ({ ...a, type: t }))} style={pill(auth.type === t)}>{l}</button>
                  ))}
                </div>
                {auth.type === "bearer" && (
                  <label><span style={label}>Token</span>
                    <input value={auth.token} onChange={e => setAuth(a => ({ ...a, token: e.target.value }))} placeholder="eyJhbGciOi…" style={field} />
                  </label>
                )}
                {auth.type === "basic" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <label><span style={label}>Username</span><input value={auth.user} onChange={e => setAuth(a => ({ ...a, user: e.target.value }))} style={field} /></label>
                    <label><span style={label}>Password</span><input type="password" value={auth.pass} onChange={e => setAuth(a => ({ ...a, pass: e.target.value }))} style={field} /></label>
                  </div>
                )}
                {auth.type === "apikey" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                    <label><span style={label}>Key name</span><input value={auth.keyName} onChange={e => setAuth(a => ({ ...a, keyName: e.target.value }))} style={field} /></label>
                    <label><span style={label}>Value</span><input value={auth.keyValue} onChange={e => setAuth(a => ({ ...a, keyValue: e.target.value }))} style={field} /></label>
                    <div style={{ gridColumn: "1 / -1", display: "flex", gap: 6, alignItems: "center" }}>
                      <span style={{ ...label, marginBottom: 0, marginRight: 4 }}>Add to</span>
                      <button onClick={() => setAuth(a => ({ ...a, keyIn: "header" }))} style={pill(auth.keyIn === "header")}>Header</button>
                      <button onClick={() => setAuth(a => ({ ...a, keyIn: "query" }))} style={pill(auth.keyIn === "query")}>Query Params</button>
                    </div>
                  </div>
                )}
                {auth.type === "none" && <div style={{ fontSize: 13, color: "rgba(15,10,30,.4)" }}>This request doesn&apos;t use authorization.</div>}
                {auth.type !== "none" && <div style={{ fontSize: 11.5, color: "rgba(15,10,30,.4)", marginTop: 10 }}>Credentials are never saved to history.</div>}
              </>
            )}

            {tab === "history" && (
              history.length === 0 ? (
                <div style={{ fontSize: 13, color: "rgba(15,10,30,.4)" }}>Requests you send appear here. History is stored only in this browser.</div>
              ) : (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={{ ...label, marginBottom: 0 }}>Recent requests · this browser only</span>
                    <button onClick={() => saveHistory([])} style={{ ...smallBtn, color: "#e11d48", background: "rgba(225,29,72,.06)", border: "1px solid rgba(225,29,72,.15)" }}>Clear</button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 360, overflowY: "auto" }}>
                    {history.map(h => (
                      <button key={h.id} onClick={() => restore(h)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 10, border: "1px solid rgba(15,10,30,.08)", background: "#fff", cursor: "pointer", textAlign: "left" }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: methodColor(h.method), width: 56, flexShrink: 0 }}>{h.method}</span>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontFamily: "monospace", color: "#0f0a1e", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{h.url}</span>
                        {h.status !== undefined && <span style={{ fontSize: 11, fontWeight: 800, color: statusColor(h.status) }}>{h.status}</span>}
                        <span style={{ fontSize: 10.5, color: "rgba(15,10,30,.35)", flexShrink: 0 }}>{new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                      </button>
                    ))}
                  </div>
                </>
              )
            )}

            {/* cURL export */}
            <div style={{ marginTop: 18 }}>
              <button onClick={() => setShowCurl(s => !s)} style={smallBtn}>{showCurl ? "Hide" : "</> Show"} cURL</button>
              {showCurl && (
                <div style={{ marginTop: 8, position: "relative" }}>
                  <pre style={{ margin: 0, background: "#0f172a", color: "#e2e8f0", borderRadius: 12, padding: "14px 16px", fontSize: 12, lineHeight: 1.7, overflowX: "auto", whiteSpace: "pre" }}>{curl}</pre>
                  <button onClick={() => copy(curl, "curl")} style={{ ...smallBtn, position: "absolute", top: 8, right: 8, background: "rgba(255,255,255,.1)", color: "#e2e8f0", border: "1px solid rgba(255,255,255,.2)" }}>
                    {copied === "curl" ? "✓ Copied" : "Copy"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* ── response ── */}
          <div style={{ minWidth: 0 }}>
            {loading ? (
              <div style={{ minHeight: 360, borderRadius: 16, border: "1px dashed rgba(124,58,237,.25)", background: "#fafbff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, color: "#7c3aed", fontWeight: 700 }}>
                <span style={{ fontSize: 28 }}>⏳</span> Sending request…
              </div>
            ) : error ? (
              <div style={{ padding: "18px 20px", borderRadius: 14, background: "rgba(225,29,72,.05)", border: "1px solid rgba(225,29,72,.2)", color: "#b91c1c", fontSize: 13, lineHeight: 1.6 }}>
                <div style={{ fontWeight: 800, marginBottom: 4 }}>✕ Could not get a response</div>
                {error}
              </div>
            ) : resp && view ? (
              <>
                {/* status bar */}
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
                  <span style={{ fontSize: 13, fontWeight: 800, padding: "5px 12px", borderRadius: 9, background: `${statusColor(resp.status)}14`, color: statusColor(resp.status), border: `1px solid ${statusColor(resp.status)}33` }}>
                    {resp.status} {resp.statusText}
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "rgba(15,10,30,.5)" }}>⏱ {resp.time} ms</span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "rgba(15,10,30,.5)" }}>⬇ {fmtBytes(resp.size)}</span>
                  <span style={{ fontSize: 11, color: "rgba(15,10,30,.35)" }}>via {resp.via}</span>
                  {resp.status >= 300 && resp.status < 400 && resp.via === "proxy" && (
                    <span style={{ fontSize: 11.5, color: "#2563eb" }}>Redirects aren&apos;t followed — see the Location header</span>
                  )}
                </div>

                <div style={{ display: "flex", gap: 4, borderBottom: "1px solid rgba(15,10,30,.08)", marginBottom: 12, alignItems: "center", flexWrap: "wrap" }}>
                  {(["body", "headers"] as const).map(t => (
                    <button key={t} onClick={() => setRespTab(t)} style={{ padding: "8px 14px", fontSize: 13, fontWeight: 700, cursor: "pointer", background: "none", border: "none", borderBottom: respTab === t ? "2px solid #7c3aed" : "2px solid transparent", color: respTab === t ? "#7c3aed" : "rgba(15,10,30,.5)", textTransform: "capitalize", marginBottom: -1 }}>
                      {t}{t === "headers" && <span style={{ marginLeft: 5, fontSize: 10.5, padding: "1px 6px", borderRadius: 6, background: "rgba(124,58,237,.1)" }}>{resp.headers.length}</span>}
                    </button>
                  ))}
                  {respTab === "body" && (
                    <div style={{ marginLeft: "auto", display: "flex", gap: 6, paddingBottom: 6 }}>
                      {view.isText && (["pretty", "raw"] as const).map(v => <button key={v} onClick={() => setBodyView(v)} style={pill(bodyView === v)}>{v === "pretty" ? "Pretty" : "Raw"}</button>)}
                      {(view.isHtml || view.isImage) && <button onClick={() => setBodyView("preview")} style={pill(bodyView === "preview")}>Preview</button>}
                      {view.isText && <button onClick={() => copy(view.pretty ?? view.text, "body")} style={smallBtn}>{copied === "body" ? "✓ Copied" : "Copy"}</button>}
                      <button onClick={downloadBody} style={smallBtn}>↓ Save</button>
                    </div>
                  )}
                </div>

                {respTab === "headers" ? (
                  <div style={{ borderRadius: 12, border: "1px solid rgba(15,10,30,.1)", overflow: "hidden" }}>
                    {resp.headers.length === 0 && <div style={{ padding: 14, fontSize: 13, color: "rgba(15,10,30,.4)" }}>No headers {resp.via === "direct" && "visible — browsers only expose CORS-safelisted headers in Direct mode"}</div>}
                    {resp.headers.map(([k, v], i) => (
                      <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(140px,0.8fr) 2fr", borderTop: i ? "1px solid rgba(15,10,30,.07)" : "none", fontSize: 12, fontFamily: "monospace" }}>
                        <div style={{ padding: "7px 12px", fontWeight: 700, color: "#7c3aed", background: "rgba(124,58,237,.03)", wordBreak: "break-all" }}>{k}</div>
                        <div style={{ padding: "7px 12px", color: "#0f0a1e", wordBreak: "break-all" }}>{v}</div>
                      </div>
                    ))}
                  </div>
                ) : bodyView === "preview" && view.isHtml ? (
                  <iframe sandbox="" srcDoc={view.text} title="Response preview" style={{ width: "100%", height: 520, border: "1px solid rgba(15,10,30,.1)", borderRadius: 12, background: "#fff" }} />
                ) : view.isImage ? (
                  imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imageUrl} alt="Response" style={{ maxWidth: "100%", borderRadius: 12, border: "1px solid rgba(15,10,30,.1)" }} />
                  )
                ) : !view.isText ? (
                  <div style={{ padding: 18, borderRadius: 12, background: "rgba(15,10,30,.03)", fontSize: 13, color: "rgba(15,10,30,.5)" }}>
                    Binary response ({view.ct || "unknown type"}, {fmtBytes(resp.size)}) — use ↓ Save to download it.
                  </div>
                ) : !view.text ? (
                  <div style={{ padding: 18, borderRadius: 12, background: "rgba(15,10,30,.03)", fontSize: 13, color: "rgba(15,10,30,.45)" }}>Empty response body.</div>
                ) : (
                  <div
                    style={{ background: "#0f172a", borderRadius: 14, padding: "16px 20px", maxHeight: 560, overflow: "auto", lineHeight: 1.75, fontSize: 12.5, fontFamily: "monospace", whiteSpace: bodyView === "raw" ? "pre-wrap" : "pre", wordBreak: bodyView === "raw" ? "break-all" : "normal", color: "#e2e8f0" }}
                    dangerouslySetInnerHTML={{ __html: bodyView === "pretty" && view.pretty ? highlightJson(view.pretty) : escHtml(view.text) }}
                  />
                )}
              </>
            ) : (
              <div style={{ minHeight: 360, borderRadius: 16, border: "1px dashed rgba(124,58,237,.2)", background: "#fafbff", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, color: "rgba(15,10,30,.35)", fontSize: 15, fontWeight: 600, textAlign: "center", padding: 20 }}>
                <span style={{ fontSize: 40 }}>🚀</span>
                Enter a URL and hit Send
                <span style={{ fontSize: 12, fontWeight: 400 }}>The response status, time, size, body and headers show up here.</span>
              </div>
            )}
          </div>
        </div>

        {/* footer */}
        <div style={{ marginTop: 48, paddingTop: 20, borderTop: "1px solid rgba(15,10,30,.07)", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <Link href="/" style={{ fontSize: 12, color: "rgba(15,10,30,.4)", textDecoration: "none", fontWeight: 600 }}>
            ← Back to iNeedTools
          </Link>
          <span style={{ fontSize: 12, color: "rgba(15,10,30,.3)" }}>© 2026 iNeedTools · API Tester</span>
        </div>

      </main>
    </div>
  );
}
