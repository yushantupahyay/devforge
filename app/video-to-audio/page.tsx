"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";

type OutFmt = "mp3" | "wav";
type ToolState = "idle" | "decoding" | "encoding" | "done" | "error";

const FORMATS: { label: string; fmt: OutFmt; color: string; desc: string }[] = [
  { label: "MP3", fmt: "mp3", color: "#c026d3", desc: "Small, plays everywhere" },
  { label: "WAV", fmt: "wav", color: "#2563eb", desc: "Lossless, larger file" },
];

const BITRATES = [128, 192, 256, 320];
const SAMPLE_RATES = [44100, 48000];

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtTime(s: number) {
  if (!isFinite(s)) return "0:00";
  const m   = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const ms  = Math.floor((s % 1) * 10);
  return `${m}:${String(sec).padStart(2, "0")}.${ms}`;
}

// yield to the browser so progress updates paint during long encodes
const tick = () => new Promise(r => setTimeout(r, 0));

async function decodeAudio(file: File): Promise<AudioBuffer> {
  const data = await file.arrayBuffer();
  const ctx  = new AudioContext();
  try {
    return await ctx.decodeAudioData(data);
  } catch {
    throw new Error("No audio track found, or this browser can't decode the file's audio codec.");
  } finally {
    ctx.close();
  }
}

// trims, resamples and up/down-mixes in one pass
async function renderClip(src: AudioBuffer, start: number, end: number, channels: number, sampleRate: number): Promise<AudioBuffer> {
  const length  = Math.max(1, Math.ceil((end - start) * sampleRate));
  const offline = new OfflineAudioContext(channels, length, sampleRate);
  const node    = offline.createBufferSource();
  node.buffer = src;
  node.connect(offline.destination);
  node.start(0, start, end - start);
  return offline.startRendering();
}

function floatTo16(f: Float32Array): Int16Array {
  const out = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) {
    const s = Math.max(-1, Math.min(1, f[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

function encodeWav(buf: AudioBuffer): Blob {
  const ch     = buf.numberOfChannels;
  const frames = buf.length;
  const bytes  = frames * ch * 2;
  const view   = new DataView(new ArrayBuffer(44 + bytes));
  const str    = (o: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };

  str(0, "RIFF"); view.setUint32(4, 36 + bytes, true); str(8, "WAVE");
  str(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, ch, true); view.setUint32(24, buf.sampleRate, true);
  view.setUint32(28, buf.sampleRate * ch * 2, true); view.setUint16(32, ch * 2, true);
  view.setUint16(34, 16, true);
  str(36, "data"); view.setUint32(40, bytes, true);

  const data = Array.from({ length: ch }, (_, c) => floatTo16(buf.getChannelData(c)));
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) { view.setInt16(o, data[c][i], true); o += 2; }
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}

async function encodeMp3(buf: AudioBuffer, kbps: number, onProgress: (p: number) => void): Promise<Blob> {
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const ch      = buf.numberOfChannels;
  const encoder = new Mp3Encoder(ch, buf.sampleRate, kbps);
  const left    = floatTo16(buf.getChannelData(0));
  const right   = ch > 1 ? floatTo16(buf.getChannelData(1)) : undefined;
  const parts: BlobPart[] = [];
  const block   = 1152;
  const chunk   = block * 200; // frames per yield

  for (let i = 0; i < left.length; i += chunk) {
    const end = Math.min(i + chunk, left.length);
    for (let j = i; j < end; j += block) {
      const k   = Math.min(j + block, end);
      const out = encoder.encodeBuffer(left.subarray(j, k), right?.subarray(j, k));
      if (out.length) parts.push(new Uint8Array(out));
    }
    onProgress(end / left.length);
    await tick();
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  return new Blob(parts, { type: "audio/mpeg" });
}

interface Result {
  blob: Blob;
  url: string;
  ext: OutFmt;
  duration: number;
}

export default function VideoToAudio() {
  const [file,       setFile]       = useState<File | null>(null);
  const [videoUrl,   setVideoUrl]   = useState("");
  const [duration,   setDuration]   = useState(0);
  const [start,      setStart]      = useState(0);
  const [end,        setEnd]        = useState(0);
  const [outFmt,     setOutFmt]     = useState<OutFmt>("mp3");
  const [bitrate,    setBitrate]    = useState(192);
  const [channels,   setChannels]   = useState(2);
  const [sampleRate, setSampleRate] = useState(44100);
  const [state,      setState]      = useState<ToolState>("idle");
  const [progress,   setProgress]   = useState(0);
  const [error,      setError]      = useState("");
  const [result,     setResult]     = useState<Result | null>(null);
  const [dragging,   setDragging]   = useState(false);
  const inputRef   = useRef<HTMLInputElement>(null);
  const videoRef   = useRef<HTMLVideoElement>(null);
  const decodedRef = useRef<{ file: File; buffer: AudioBuffer } | null>(null);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const resetOutput = () => { setResult(null); setState("idle"); setError(""); setProgress(0); };

  const loadFile = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (!f.type.startsWith("video/") && !f.type.startsWith("audio/") && !/\.(mkv|mov|avi|flv|m4v|3gp)$/i.test(f.name)) {
      setError("Please choose a video file.");
      setState("error");
      return;
    }
    decodedRef.current = null;
    setFile(f);
    setVideoUrl(URL.createObjectURL(f));
    setDuration(0); setStart(0); setEnd(0);
    resetOutput();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragging(false);
    loadFile(e.dataTransfer.files);
  };

  const onMeta = () => {
    const d = videoRef.current?.duration ?? 0;
    if (isFinite(d)) { setDuration(d); setEnd(d); }
  };

  const clampTime = (v: number) => Math.max(0, Math.min(duration || v, v));
  const updateStart = (v: number) => { setStart(Math.min(clampTime(v), end)); resetOutput(); };
  const updateEnd   = (v: number) => { setEnd(Math.max(clampTime(v), start)); resetOutput(); };
  const setting = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); resetOutput(); };

  const extract = async () => {
    if (!file) return;
    setError(""); setResult(null); setProgress(0);
    try {
      setState("decoding");
      await tick();
      if (decodedRef.current?.file !== file) {
        decodedRef.current = { file, buffer: await decodeAudio(file) };
      }
      const src  = decodedRef.current.buffer;
      const from = Math.min(start, src.duration);
      const to   = Math.min(end > from ? end : src.duration, src.duration);
      if (to - from < 0.05) throw new Error("Selected range is too short.");

      const clip = await renderClip(src, from, to, channels, sampleRate);
      setState("encoding");
      await tick();
      const blob = outFmt === "mp3"
        ? await encodeMp3(clip, bitrate, setProgress)
        : encodeWav(clip);
      setResult({ blob, url: URL.createObjectURL(blob), ext: outFmt, duration: clip.duration });
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extraction failed.");
      setState("error");
    }
  };

  const download = () => {
    if (!result || !file) return;
    const a = document.createElement("a");
    a.href = result.url;
    a.download = `${file.name.replace(/\.[^.]+$/, "")}.${result.ext}`;
    a.click();
  };

  const clear = () => {
    decodedRef.current = null;
    setFile(null); setVideoUrl(""); setDuration(0); setStart(0); setEnd(0);
    resetOutput();
  };

  const activeFmt = FORMATS.find(f => f.fmt === outFmt)!;
  const busy      = state === "decoding" || state === "encoding";

  const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "rgba(15,10,30,.45)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 };
  const chip = (active: boolean): React.CSSProperties => ({
    padding: "7px 16px", borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: "pointer",
    border: active ? `2px solid ${activeFmt.color}` : "2px solid rgba(15,10,30,.1)",
    background: active ? `${activeFmt.color}14` : "#fff",
    color: active ? activeFmt.color : "rgba(15,10,30,.55)",
    transition: "all .15s",
  });
  const timeInput: React.CSSProperties = {
    width: 90, padding: "7px 10px", borderRadius: 10, fontSize: 13, fontWeight: 600,
    border: "1px solid rgba(15,10,30,.15)", color: "#0f0a1e", background: "#fff",
  };
  const smallBtn: React.CSSProperties = {
    padding: "7px 11px", borderRadius: 10, fontWeight: 700, fontSize: 12, cursor: "pointer",
    background: "rgba(124,58,237,.06)", color: "#7c3aed", border: "1px solid rgba(124,58,237,.2)",
  };

  return (
    <div style={{ background: "#ffffff" }} className="min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-10">

        {/* header */}
        <div style={{ marginBottom: 32 }}>
          <Link href="/" style={{ fontSize: 13, color: "#7c3aed", fontWeight: 600, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5, marginBottom: 16 }}>
            ← Back to iNeedTools
          </Link>
          <h1 style={{ fontSize: 30, fontWeight: 900, color: "#0f0a1e", margin: 0, letterSpacing: -0.5 }}>
            Video to Audio Extractor
          </h1>
          <p style={{ fontSize: 15, color: "rgba(15,10,30,0.55)", marginTop: 6 }}>
            Pull the music or soundtrack out of any video as MP3 or WAV — trim it, pick the quality, all inside your browser.
          </p>
        </div>

        {/* drop zone */}
        {!file && (
          <div
            onDrop={onDrop}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onClick={() => inputRef.current?.click()}
            style={{
              border: `2px dashed ${dragging ? activeFmt.color : "rgba(124,58,237,.28)"}`,
              borderRadius: 20, padding: "48px 24px", textAlign: "center",
              cursor: "pointer", transition: "all .2s",
              background: dragging ? `${activeFmt.color}07` : "rgba(124,58,237,.025)",
              marginBottom: 24,
            }}
          >
            <div style={{ fontSize: 36, marginBottom: 10 }}>🎬</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#0f0a1e", marginBottom: 5 }}>
              Drop a video here or click to browse
            </div>
            <div style={{ fontSize: 13, color: "rgba(15,10,30,.45)" }}>
              MP4, WebM, MOV, MKV and more — the file never leaves your device
            </div>
            {state === "error" && error && (
              <div style={{ fontSize: 13, color: "#e11d48", marginTop: 10, fontWeight: 600 }}>{error}</div>
            )}
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="video/*,.mkv,.mov,.avi,.flv,.m4v,.3gp"
          style={{ display: "none" }}
          onChange={e => { loadFile(e.target.files); e.target.value = ""; }}
        />

        {file && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 20, marginBottom: 24 }}>

            {/* video preview + trim */}
            <div style={{ padding: 18, borderRadius: 18, background: "#fff", border: "1px solid rgba(15,10,30,.09)", boxShadow: "0 2px 8px rgba(15,10,30,.04)" }}>
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                onLoadedMetadata={onMeta}
                style={{ width: "100%", borderRadius: 12, background: "#0f0a1e", maxHeight: 280 }}
              />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#0f0a1e", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {file.name}
                  </div>
                  <div style={{ fontSize: 12, color: "rgba(15,10,30,.45)", marginTop: 2 }}>
                    {fmtBytes(file.size)}{duration > 0 && <> · {fmtTime(duration)}</>}
                  </div>
                </div>
                <button
                  onClick={() => inputRef.current?.click()}
                  disabled={busy}
                  style={{ ...smallBtn, flexShrink: 0, opacity: busy ? .5 : 1 }}
                >
                  Change
                </button>
              </div>

              {/* trim */}
              <div style={{ marginTop: 18 }}>
                <div style={label}>
                  Trim — <span style={{ color: activeFmt.color }}>{fmtTime(start)} → {fmtTime(end)}</span>
                  <span style={{ textTransform: "none", letterSpacing: 0, fontWeight: 600 }}> ({fmtTime(Math.max(0, end - start))})</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
                  {[
                    { name: "Start", value: start, set: updateStart },
                    { name: "End",   value: end,   set: updateEnd   },
                  ].map(t => (
                    <div key={t.name} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: "rgba(15,10,30,.5)", width: 34 }}>{t.name}</span>
                      <input
                        type="number" min={0} max={duration || undefined} step={0.1}
                        value={Number(t.value.toFixed(1))}
                        disabled={busy}
                        onChange={e => t.set(Number(e.target.value))}
                        style={timeInput}
                      />
                      <button
                        onClick={() => t.set(videoRef.current?.currentTime ?? 0)}
                        disabled={busy}
                        title="Use the player's current position"
                        style={smallBtn}
                      >
                        ⏱ Now
                      </button>
                    </div>
                  ))}
                </div>
                {(start > 0 || end < duration) && (
                  <button
                    onClick={() => { setStart(0); setEnd(duration); resetOutput(); }}
                    disabled={busy}
                    style={{ marginTop: 10, fontSize: 12, fontWeight: 600, color: "rgba(15,10,30,.45)", background: "none", border: "none", cursor: "pointer", padding: 0 }}
                  >
                    Reset to full length
                  </button>
                )}
              </div>
            </div>

            {/* settings + output */}
            <div style={{
              padding: "20px 22px", borderRadius: 18,
              background: "linear-gradient(135deg,#fdf4ff,#f0f4ff)",
              border: "1px solid rgba(192,38,211,.14)",
              boxShadow: "0 4px 24px rgba(192,38,211,.07)",
              display: "flex", flexDirection: "column", gap: 18,
            }}>
              <div>
                <div style={label}>Output Format</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {FORMATS.map(f => (
                    <button
                      key={f.fmt}
                      onClick={() => setting(setOutFmt)(f.fmt)}
                      disabled={busy}
                      style={{
                        ...chip(outFmt === f.fmt),
                        border: outFmt === f.fmt ? `2px solid ${f.color}` : "2px solid rgba(15,10,30,.1)",
                        background: outFmt === f.fmt ? `${f.color}14` : "#fff",
                        color: outFmt === f.fmt ? f.color : "rgba(15,10,30,.55)",
                        textAlign: "left",
                      }}
                    >
                      {f.label}
                      <span style={{ display: "block", fontSize: 11, fontWeight: 500, opacity: .75 }}>{f.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {outFmt === "mp3" && (
                <div>
                  <div style={label}>Bitrate</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {BITRATES.map(b => (
                      <button key={b} onClick={() => setting(setBitrate)(b)} disabled={busy} style={chip(bitrate === b)}>
                        {b} kbps
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
                <div>
                  <div style={label}>Channels</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {[{ n: 2, l: "Stereo" }, { n: 1, l: "Mono" }].map(c => (
                      <button key={c.n} onClick={() => setting(setChannels)(c.n)} disabled={busy} style={chip(channels === c.n)}>
                        {c.l}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div style={label}>Sample Rate</div>
                  <div style={{ display: "flex", gap: 8 }}>
                    {SAMPLE_RATES.map(r => (
                      <button key={r} onClick={() => setting(setSampleRate)(r)} disabled={busy} style={chip(sampleRate === r)}>
                        {r / 1000} kHz
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  onClick={extract}
                  disabled={busy || state === "done"}
                  style={{
                    padding: "11px 24px", borderRadius: 12, fontWeight: 700, fontSize: 14,
                    background: `linear-gradient(135deg,${activeFmt.color},${activeFmt.color}cc)`,
                    color: "#fff", border: "none", cursor: busy || state === "done" ? "default" : "pointer",
                    boxShadow: `0 4px 14px ${activeFmt.color}44`,
                    opacity: busy || state === "done" ? .6 : 1,
                  }}
                >
                  {state === "decoding" ? "Reading audio…"
                    : state === "encoding" ? `Encoding… ${outFmt === "mp3" ? `${Math.round(progress * 100)}%` : ""}`
                    : `🎵 Extract ${activeFmt.label}`}
                </button>
                <button
                  onClick={clear}
                  disabled={busy}
                  style={{
                    padding: "11px 14px", borderRadius: 12, fontWeight: 600, fontSize: 13,
                    background: "rgba(15,10,30,.04)", color: "rgba(15,10,30,.45)",
                    border: "1px solid rgba(15,10,30,.1)", cursor: "pointer",
                  }}
                >
                  Clear
                </button>
              </div>

              {state === "encoding" && outFmt === "mp3" && (
                <div style={{ height: 6, borderRadius: 999, background: "rgba(15,10,30,.08)", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${progress * 100}%`, background: activeFmt.color, transition: "width .15s" }} />
                </div>
              )}

              {state === "error" && error && (
                <div style={{ fontSize: 13, color: "#e11d48", fontWeight: 600, padding: "10px 12px", borderRadius: 10, background: "rgba(225,29,72,.06)", border: "1px solid rgba(225,29,72,.18)" }}>
                  ✕ {error}
                </div>
              )}

              {result && (
                <div style={{ padding: 14, borderRadius: 14, background: "rgba(5,150,105,.05)", border: "1px solid rgba(5,150,105,.2)" }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#059669", marginBottom: 8 }}>
                    ✓ Ready — {result.ext.toUpperCase()} · {fmtBytes(result.blob.size)} · {fmtTime(result.duration)}
                  </div>
                  <audio src={result.url} controls style={{ width: "100%", marginBottom: 10 }} />
                  <button
                    onClick={download}
                    style={{
                      padding: "9px 20px", borderRadius: 12, fontWeight: 700, fontSize: 13,
                      background: "#059669", color: "#fff", border: "none", cursor: "pointer",
                      boxShadow: "0 4px 14px rgba(5,150,105,.3)",
                    }}
                  >
                    ↓ Download {result.ext.toUpperCase()}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* info cards */}
        <div style={{ marginTop: 40, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 14 }}>
          {[
            { title: "Private",   icon: "🔒", desc: "Decoding and encoding run locally with the Web Audio API. Nothing is uploaded.", color: "#7c3aed" },
            { title: "MP3",       icon: "🎵", desc: "Compressed and universally supported. 192 kbps is a good default for music.",     color: "#c026d3" },
            { title: "WAV",       icon: "🎚️", desc: "Uncompressed 16-bit PCM — best for editing, roughly 10 MB per stereo minute.",  color: "#2563eb" },
            { title: "Codecs",    icon: "🎬", desc: "Works with any audio codec your browser can play (AAC, Opus, MP3, Vorbis…).",   color: "#059669" },
          ].map(c => (
            <div
              key={c.title}
              style={{
                padding: "14px 16px", borderRadius: 14,
                background: "#fff", border: "1px solid rgba(15,10,30,.08)",
                boxShadow: "0 2px 8px rgba(15,10,30,.04)",
              }}
            >
              <div style={{ fontSize: 22, marginBottom: 6 }}>{c.icon}</div>
              <div style={{ fontSize: 13, fontWeight: 800, color: c.color, marginBottom: 4 }}>{c.title}</div>
              <div style={{ fontSize: 12, color: "rgba(15,10,30,.5)", lineHeight: 1.5 }}>{c.desc}</div>
            </div>
          ))}
        </div>

        {/* footer */}
        <div style={{ marginTop: 48, paddingTop: 20, borderTop: "1px solid rgba(15,10,30,.07)", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <Link href="/" style={{ fontSize: 12, color: "rgba(15,10,30,.4)", textDecoration: "none", fontWeight: 600 }}>
            ← Back to iNeedTools
          </Link>
          <span style={{ fontSize: 12, color: "rgba(15,10,30,.3)" }}>© 2026 iNeedTools · Video to Audio Extractor</span>
        </div>

      </main>
    </div>
  );
}
