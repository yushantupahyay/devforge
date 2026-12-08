"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* ── what the scanned text is, so we can offer the right actions ── */
type Kind = "url" | "wifi" | "email" | "phone" | "sms" | "geo" | "contact" | "text";

interface Parsed {
  kind: Kind;
  label: string;
  /* safe link to open — only http(s), mailto, tel, sms, geo; never javascript: etc. */
  href?: string;
  fields?: [string, string][];
}

function parseQr(text: string): Parsed {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return { kind: "url", label: "Website link", href: t };
  if (/^www\.\S+\.\S+$/i.test(t))  return { kind: "url", label: "Website link", href: `https://${t}` };
  if (/^WIFI:/i.test(t)) {
    const get = (k: string) => (t.match(new RegExp(`[:;]${k}:((?:\\\\.|[^;])*)`, "i"))?.[1] ?? "").replace(/\\(.)/g, "$1");
    return {
      kind: "wifi", label: "Wi-Fi network",
      fields: [["Network (SSID)", get("S")], ["Password", get("P")], ["Security", get("T") || "None"], ...(get("H") === "true" ? [["Hidden", "Yes"] as [string, string]] : [])],
    };
  }
  if (/^mailto:/i.test(t)) return { kind: "email", label: "Email", href: t, fields: [["To", t.slice(7).split("?")[0]]] };
  if (/^MATMSG:/i.test(t)) {
    const to = t.match(/TO:([^;]*)/i)?.[1] ?? "";
    const sub = t.match(/SUB:([^;]*)/i)?.[1] ?? "";
    return { kind: "email", label: "Email", href: `mailto:${to}${sub ? `?subject=${encodeURIComponent(sub)}` : ""}`, fields: [["To", to], ["Subject", sub]] };
  }
  if (/^tel:/i.test(t)) return { kind: "phone", label: "Phone number", href: t, fields: [["Number", t.slice(4)]] };
  if (/^(sms|smsto):/i.test(t)) {
    const [, num = "", body = ""] = t.match(/^(?:sms|smsto):([^:?]*)[:?]?(?:body=)?(.*)$/i) ?? [];
    return { kind: "sms", label: "Text message", href: `sms:${num}${body ? `?body=${encodeURIComponent(body)}` : ""}`, fields: [["To", num], ["Message", body]] };
  }
  if (/^geo:/i.test(t)) {
    const [lat, lng] = t.slice(4).split(/[,?]/);
    return { kind: "geo", label: "Location", href: `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`, fields: [["Latitude", lat], ["Longitude", lng]] };
  }
  if (/^BEGIN:VCARD/i.test(t) || /^MECARD:/i.test(t)) {
    const pick = (re: RegExp) => t.match(re)?.[1]?.trim() ?? "";
    const name  = pick(/\nFN[^:]*:(.*)/i) || pick(/N:([^;\n]*)/i);
    const phone = pick(/TEL[^:]*:([^;\n]*)/i);
    const email = pick(/EMAIL[^:]*:([^;\n]*)/i);
    return { kind: "contact", label: "Contact card", fields: [["Name", name], ["Phone", phone], ["Email", email]].filter(([, v]) => v) as [string, string][] };
  }
  if (/^[+\d][\d\s()-]{6,}$/.test(t)) return { kind: "phone", label: "Phone number", href: `tel:${t.replace(/[^\d+]/g, "")}` };
  return { kind: "text", label: "Text" };
}

const KIND_ICON: Record<Kind, string> = { url: "🔗", wifi: "📶", email: "✉️", phone: "📞", sms: "💬", geo: "📍", contact: "👤", text: "📝" };

/* ── decoding: native BarcodeDetector when the browser has it (fast), jsQR otherwise (works everywhere, incl. iPhone) ── */
type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
let nativeDetector: Detector | null | undefined;
async function getNativeDetector(): Promise<Detector | null> {
  if (nativeDetector !== undefined) return nativeDetector;
  nativeDetector = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const BD = (window as any).BarcodeDetector;
    if (BD && (await BD.getSupportedFormats?.())?.includes("qr_code")) nativeDetector = new BD({ formats: ["qr_code"] });
  } catch { /* not supported */ }
  return nativeDetector ?? null;
}

async function decodeCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  const native = await getNativeDetector();
  if (native) {
    try {
      const codes = await native.detect(canvas);
      if (codes[0]?.rawValue) return codes[0].rawValue;
    } catch { /* fall through to jsQR */ }
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const jsQR = (await import("jsqr")).default;
  return jsQR(data, width, height, { inversionAttempts: "attemptBoth" })?.data ?? null;
}

/* draw a frame/image into the canvas, scaled down so decoding stays fast */
function drawScaled(canvas: HTMLCanvasElement, src: CanvasImageSource, w: number, h: number, max = 900) {
  const k = Math.min(1, max / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(src, 0, 0, canvas.width, canvas.height);
}

interface Scan { text: string; at: number; source: "camera" | "image" }

/* ══════════════════════════════════════════════════════ */
export default function QrScanner() {
  const videoRef  = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef   = useRef<number | null>(null);
  const busyRef   = useRef(false);
  const fileRef   = useRef<HTMLInputElement>(null);

  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [facing,   setFacing]   = useState<"environment" | "user">("environment");
  const [camCount, setCamCount] = useState<number | null>(null); // null = not checked yet
  const [error,    setError]    = useState("");
  const [result,   setResult]   = useState<Scan | null>(null);
  const [history,  setHistory]  = useState<Scan[]>([]);
  const [copied,   setCopied]   = useState("");
  const [dragOver, setDragOver] = useState(false);

  const canvas = () => (canvasRef.current ??= document.createElement("canvas"));

  const stopCamera = useCallback(() => {
    if (loopRef.current !== null) cancelAnimationFrame(loopRef.current);
    loopRef.current = null;
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const found = useCallback((text: string, source: Scan["source"]) => {
    const scan = { text, at: Date.now(), source };
    setResult(scan);
    setHistory(h => [scan, ...h.filter(x => x.text !== text)].slice(0, 10));
    setError("");
    try { navigator.vibrate?.(80); } catch { /* not supported */ }
  }, []);

  const startCamera = useCallback(async (mode: "environment" | "user" = facing) => {
    setError(""); setResult(null);
    if (!window.isSecureContext) { setError("The camera only works on a secure (https://) page."); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setError("This browser can't use the camera. Try “Scan from image” instead."); return; }
    stopCamera();
    setStarting(true);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (first) {
        /* some webcams/drivers reject the preferred settings — retry with "any camera" */
        const n = (first as Error).name;
        if (n !== "NotFoundError" && n !== "OverconstrainedError") throw first;
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      setScanning(true);
      navigator.mediaDevices.enumerateDevices()
        .then(d => setCamCount(d.filter(x => x.kind === "videoinput").length))
        .catch(() => {});

      const tick = async () => {
        if (!streamRef.current) return;
        if (!busyRef.current && video.readyState >= 2 && video.videoWidth) {
          busyRef.current = true;
          try {
            const c = canvas();
            drawScaled(c, video, video.videoWidth, video.videoHeight, 720);
            const text = await decodeCanvas(c);
            if (text) { stopCamera(); found(text, "camera"); return; }
          } finally { busyRef.current = false; }
        }
        loopRef.current = requestAnimationFrame(tick);
      };
      loopRef.current = requestAnimationFrame(tick);
    } catch (e) {
      const name = (e as Error).name;
      setError(
        name === "NotAllowedError"  ? "Camera permission is blocked for this site. Allow it, then tap “Start camera”: on a laptop click the 🔒/camera icon in the address bar → Camera → Allow; on Android Chrome tap 🔒 → Permissions → Camera → Allow; on iPhone go to Settings → Safari → Camera → Allow." :
        name === "NotFoundError"    ? "Your browser can't find a camera on this device. Desktop PCs often have no webcam — plug one in, or use “Scan from image” (a screenshot or a photo of the QR code works). On a phone or laptop, check the camera isn't disabled in system settings." :
        name === "NotReadableError" ? "The camera is being used by another app. Close it and try again." :
        `Could not start the camera: ${(e as Error).message}`);
      stopCamera();
    } finally { setStarting(false); }
  }, [facing, stopCamera, found]);

  /* open the camera as soon as the Scan tab is shown, so the browser asks for
     camera permission first — on phones and laptops alike */
  const autoStarted = useRef(false);
  useEffect(() => {
    /* the guard lives inside the timer so React's dev double-mount still starts it exactly once */
    const t = window.setTimeout(() => {
      if (autoStarted.current) return;
      autoStarted.current = true;
      startCamera();
    }, 0);
    return () => window.clearTimeout(t);
  }, [startCamera]);

  const switchCamera = () => {
    const next = facing === "environment" ? "user" : "environment";
    setFacing(next);
    startCamera(next);
  };

  const scanFile = useCallback(async (file: File | Blob) => {
    setError(""); setResult(null);
    if (!file.type.startsWith("image/")) { setError("That file isn't an image."); return; }
    try {
      const bmp = await createImageBitmap(file);
      const c = canvas();
      /* try a normal size first, then full resolution for small/dense codes */
      drawScaled(c, bmp, bmp.width, bmp.height, 1000);
      let text = await decodeCanvas(c);
      if (!text && Math.max(bmp.width, bmp.height) > 1000) {
        drawScaled(c, bmp, bmp.width, bmp.height, 2400);
        text = await decodeCanvas(c);
      }
      bmp.close?.();
      if (text) found(text, "image");
      else setError("No QR code found in that image. Make sure the whole code is visible, sharp and not too small.");
    } catch {
      setError("Could not read that image.");
    }
  }, [found]);

  /* paste an image (Ctrl+V / long-press paste) */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find(i => i.type.startsWith("image/"));
      const f = item?.getAsFile();
      if (f) { e.preventDefault(); stopCamera(); scanFile(f); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [scanFile, stopCamera]);

  const copy = async (text: string, key: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(""), 1800); } catch { /* blocked */ }
  };

  const parsed = result ? parseQr(result.text) : null;
  const btn = (primary: boolean): React.CSSProperties => ({
    padding: "11px 18px", borderRadius: 11, fontSize: 13.5, fontWeight: 800, cursor: "pointer",
    background: primary ? "#7c3aed" : "rgba(124,58,237,0.07)", color: primary ? "#fff" : "#7c3aed",
    border: primary ? "none" : "1px solid rgba(124,58,237,0.22)", boxShadow: primary ? "0 4px 16px rgba(124,58,237,0.3)" : "none",
  });

  return (
    <div style={{ display: "flex", gap: 32, alignItems: "start", flexWrap: "wrap" }}>

      {/* ── LEFT: camera / image ── */}
      <div style={{ flex: "1 1 360px", minWidth: 0, maxWidth: 560, display: "flex", flexDirection: "column", gap: 14 }}>
        <div
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) { stopCamera(); scanFile(f); } }}
          style={{ position: "relative", width: "100%", aspectRatio: "1 / 1", borderRadius: 20, overflow: "hidden", background: "#0f0a1e",
            border: dragOver ? "2px dashed #a78bfa" : "1px solid rgba(124,58,237,0.2)", boxShadow: "0 4px 32px rgba(124,58,237,0.1)" }}
        >
          {/* playsInline + muted are required for the live preview on iPhone */}
          <video ref={videoRef} playsInline muted
            style={{ width: "100%", height: "100%", objectFit: "cover", display: scanning || starting ? "block" : "none", transform: facing === "user" ? "scaleX(-1)" : "none" }} />

          {scanning && (
            <>
              {/* viewfinder */}
              <div style={{ position: "absolute", inset: "14%", borderRadius: 18, boxShadow: "0 0 0 9999px rgba(15,10,30,0.45)", pointerEvents: "none" }}>
                {[["top", "left"], ["top", "right"], ["bottom", "left"], ["bottom", "right"]].map(([v, h]) => (
                  <span key={v + h} style={{ position: "absolute", [v]: -2, [h]: -2, width: 34, height: 34, borderRadius: 6,
                    [`border${v === "top" ? "Top" : "Bottom"}`]: "4px solid #a78bfa", [`border${h === "left" ? "Left" : "Right"}`]: "4px solid #a78bfa" }} />
                ))}
                <span className="qr-scanline" style={{ position: "absolute", left: "6%", right: "6%", height: 2, background: "linear-gradient(90deg,transparent,#c4b5fd,transparent)", boxShadow: "0 0 12px #a78bfa" }} />
              </div>
              <div style={{ position: "absolute", bottom: 12, left: 0, right: 0, textAlign: "center", fontSize: 12.5, fontWeight: 700, color: "#fff", textShadow: "0 1px 4px rgba(0,0,0,0.6)" }}>
                Point the camera at a QR code
              </div>
            </>
          )}

          {!scanning && (
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: 24, textAlign: "center", color: "rgba(255,255,255,0.8)" }}>
              <span style={{ fontSize: 54 }}>{starting ? "⏳" : "📷"}</span>
              <span style={{ fontSize: 15, fontWeight: 800 }}>{starting ? "Starting camera…" : "Scan with your camera"}</span>
              <span style={{ fontSize: 12, color: "rgba(255,255,255,0.5)", maxWidth: 300, lineHeight: 1.6 }}>
                Works on phones and laptops. Or drop / paste a picture of a QR code here.
              </span>
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {scanning ? (
            <>
              <button onClick={stopCamera} style={{ ...btn(false), color: "#e11d48", borderColor: "rgba(225,29,72,0.25)", background: "rgba(225,29,72,0.06)" }}>■ Stop camera</button>
              {(camCount ?? 0) > 1 && <button onClick={switchCamera} style={btn(false)}>🔄 Switch camera</button>}
            </>
          ) : (
            <button onClick={() => startCamera()} disabled={starting} style={{ ...btn(true), flex: "1 1 auto" }}>📷 {result ? "Scan again" : "Start camera"}</button>
          )}
          <button onClick={() => fileRef.current?.click()} style={{ ...btn(false), flex: "1 1 auto" }}>🖼 Scan from image</button>
          <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }}
            onChange={e => { const f = e.target.files?.[0]; if (f) { stopCamera(); scanFile(f); } e.target.value = ""; }} />
        </div>

        {error && (
          <div style={{ padding: "11px 15px", borderRadius: 11, background: "rgba(225,29,72,0.06)", border: "1px solid rgba(225,29,72,0.2)", fontSize: 12.5, color: "#e11d48", lineHeight: 1.55 }}>
            {error}
          </div>
        )}
        <p style={{ margin: 0, fontSize: 11.5, color: "rgba(15,10,30,0.4)", lineHeight: 1.6 }}>
          🔒 Everything happens on your device — the camera picture and images are never uploaded.
        </p>
      </div>

      {/* ── RIGHT: result + history ── */}
      <div style={{ flex: "1 1 320px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
        {result && parsed ? (
          <div style={{ borderRadius: 18, border: "1px solid rgba(5,150,105,0.25)", background: "rgba(5,150,105,0.04)", padding: "18px 20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <span style={{ fontSize: 22 }}>{KIND_ICON[parsed.kind]}</span>
              <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.07em", textTransform: "uppercase", color: "#059669" }}>✓ {parsed.label} found</span>
            </div>

            {parsed.fields?.length ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
                {parsed.fields.map(([k, v]) => (
                  <div key={k} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 9, background: "#fff", border: "1px solid rgba(0,0,0,0.06)" }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(15,10,30,0.45)", minWidth: 110 }}>{k}</span>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: 700, color: "#0f0a1e", wordBreak: "break-all" }}>{v || "—"}</span>
                    {v && <button onClick={() => copy(v, k)} style={{ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 6, cursor: "pointer", background: "rgba(124,58,237,0.07)", color: copied === k ? "#059669" : "#7c3aed", border: "1px solid rgba(124,58,237,0.18)" }}>{copied === k ? "✓" : "Copy"}</button>}
                  </div>
                ))}
              </div>
            ) : null}

            <div style={{ fontSize: 10.5, fontWeight: 700, color: "rgba(15,10,30,0.4)", letterSpacing: "0.07em", textTransform: "uppercase", marginBottom: 5 }}>Raw content</div>
            <div style={{ padding: "11px 13px", borderRadius: 10, background: "#fff", border: "1px solid rgba(0,0,0,0.08)", fontFamily: "monospace", fontSize: 13, color: "#0f0a1e", whiteSpace: "pre-wrap", wordBreak: "break-all", maxHeight: 220, overflowY: "auto" }}>
              {result.text}
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
              {parsed.href && (
                <a href={parsed.href} target="_blank" rel="noopener noreferrer nofollow" style={{ ...btn(true), textDecoration: "none" }}>
                  {parsed.kind === "url" ? "↗ Open link" : parsed.kind === "phone" ? "📞 Call" : parsed.kind === "email" ? "✉️ Write email" : parsed.kind === "sms" ? "💬 Send text" : "📍 Open map"}
                </a>
              )}
              <button onClick={() => copy(result.text, "raw")} style={btn(!parsed.href)}>{copied === "raw" ? "✓ Copied" : "⎘ Copy text"}</button>
            </div>
            {parsed.kind === "url" && (
              <p style={{ margin: "10px 0 0", fontSize: 11.5, color: "rgba(15,10,30,0.45)", lineHeight: 1.5 }}>
                Check the address before opening — QR codes can point to fake websites.
              </p>
            )}
          </div>
        ) : (
          <div style={{ borderRadius: 18, border: "1px dashed rgba(124,58,237,0.22)", background: "#fafbff", padding: "34px 20px", textAlign: "center", color: "rgba(15,10,30,0.4)" }}>
            <div style={{ fontSize: 40, marginBottom: 8 }}>⬚</div>
            <div style={{ fontSize: 14, fontWeight: 700 }}>The scanned result will appear here</div>
            <div style={{ fontSize: 12, marginTop: 6, lineHeight: 1.7 }}>Links, Wi-Fi details, phone numbers, emails, contacts and plain text are recognised.</div>
          </div>
        )}

        {history.length > 0 && (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(15,10,30,0.4)", letterSpacing: "0.07em", textTransform: "uppercase" }}>Recent scans</span>
              <button onClick={() => setHistory([])} style={{ fontSize: 11, fontWeight: 700, color: "#e11d48", background: "none", border: "none", cursor: "pointer" }}>Clear</button>
            </div>
            <div style={{ borderRadius: 12, border: "1px solid rgba(124,58,237,0.12)", overflow: "hidden" }}>
              {history.map((h, i) => (
                <button key={h.at} onClick={() => setResult(h)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", padding: "9px 12px", cursor: "pointer", border: "none",
                  borderTop: i ? "1px solid rgba(0,0,0,0.05)" : "none", background: result?.at === h.at ? "rgba(124,58,237,0.06)" : "#fff" }}>
                  <span>{KIND_ICON[parseQr(h.text).kind]}</span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontFamily: "monospace", color: "#0f0a1e", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.text}</span>
                  <span style={{ fontSize: 10.5, color: "rgba(15,10,30,0.35)" }}>{h.source === "camera" ? "📷" : "🖼"} {new Date(h.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <style>{`
        .qr-scanline { animation: qr-scan 2.2s ease-in-out infinite; }
        @keyframes qr-scan { 0%, 100% { top: 8%; } 50% { top: 92%; } }
        @media (prefers-reduced-motion: reduce) { .qr-scanline { animation: none; top: 50%; } }
      `}</style>
    </div>
  );
}
