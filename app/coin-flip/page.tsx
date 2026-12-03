"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";

type Side = "H" | "T";

const FLIP_MS     = 1100;  // length of the toss animation
const HISTORY_MAX = 60;    // results kept in the history strip

/* fair 50/50 from the browser's cryptographic random generator */
function fairSide(): Side {
  const b = new Uint8Array(1);
  crypto.getRandomValues(b);
  return (b[0] & 1) === 0 ? "H" : "T";
}

/* longest run of the same side in a list */
function longestRun(list: Side[]): { side: Side | null; len: number } {
  let best: { side: Side | null; len: number } = { side: null, len: 0 };
  let cur = 0;
  list.forEach((s, i) => {
    cur = i > 0 && list[i - 1] === s ? cur + 1 : 1;
    if (cur > best.len) best = { side: s, len: cur };
  });
  return best;
}

export default function CoinFlipPage() {
  const [rotation, setRotation] = useState(0);         // coin's Y rotation in degrees
  const [flipping, setFlipping] = useState(false);
  const [result,   setResult]   = useState<Side | null>(null);
  const [heads,    setHeads]    = useState(0);
  const [tails,    setTails]    = useState(0);
  const [history,  setHistory]  = useState<Side[]>([]); // newest last
  const [tossKey,  setTossKey]  = useState(0);         // restarts the jump animation
  const [labels,   setLabels]   = useState({ H: "Heads", T: "Tails" });
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => { if (timerRef.current) window.clearTimeout(timerRef.current); }, []);

  const record = useCallback((sides: Side[]) => {
    const h = sides.filter(s => s === "H").length;
    setHeads(n => n + h);
    setTails(n => n + sides.length - h);
    setHistory(prev => [...prev, ...sides].slice(-HISTORY_MAX));
  }, []);

  const flip = useCallback(() => {
    if (flipping) return;
    const side = fairSide();
    /* spin at least 5 full turns forward, then land with the chosen face up
       (0° = heads face, 180° = tails face) */
    setRotation(r => {
      const base = r - (((r % 360) + 360) % 360) + 360 * 5;
      return base + (side === "T" ? 180 : 0);
    });
    setFlipping(true);
    setResult(null);
    setTossKey(k => k + 1);
    timerRef.current = window.setTimeout(() => {
      setFlipping(false);
      setResult(side);
      record([side]);
    }, FLIP_MS);
  }, [flipping, record]);

  /* flip many at once — instant, no animation; the coin shows the last result */
  const flipMany = (n: number) => {
    if (flipping) return;
    const sides = Array.from({ length: n }, fairSide);
    const last = sides[sides.length - 1];
    setRotation(r => r - (((r % 360) + 360) % 360) + (last === "T" ? 180 : 0));
    setResult(last);
    record(sides);
  };

  const reset = () => {
    if (flipping) return;
    setHeads(0); setTails(0); setHistory([]); setResult(null);
  };

  /* Space / Enter flips */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
      if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); flip(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flip]);

  const total   = heads + tails;
  const pct     = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);
  const run     = longestRun(history);
  /* current streak = run at the end of history */
  let streak = 0;
  for (let i = history.length - 1; i >= 0 && history[i] === history[history.length - 1]; i--) streak++;

  const face = (side: Side): React.CSSProperties => ({
    position: "absolute", inset: 0, borderRadius: "50%",
    backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden",
    display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
    transform: side === "T" ? "rotateY(180deg)" : "none",
    background: side === "H"
      ? "radial-gradient(circle at 35% 30%, #fde68a, #f59e0b 55%, #b45309)"
      : "radial-gradient(circle at 35% 30%, #e9d5ff, #a855f7 55%, #6b21a8)",
    boxShadow: "inset 0 0 0 8px rgba(255,255,255,0.28), inset 0 0 0 11px rgba(0,0,0,0.12), 0 10px 30px rgba(15,10,30,0.25)",
    color: "#fff", textShadow: "0 2px 4px rgba(0,0,0,0.3)",
  });

  const statCard = (label: string, value: string, color: string) => (
    <div style={{ flex: "1 1 120px", padding: "12px 14px", borderRadius: 12, background: "#fafbff", border: "1px solid rgba(124,58,237,0.12)", textAlign: "center" }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: "0.07em", textTransform: "uppercase", color: "rgba(15,10,30,0.4)" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color, marginTop: 2 }}>{value}</div>
    </div>
  );

  return (
    <div style={{ background: "#ffffff" }} className="min-h-screen flex flex-col">
      <Navbar />

      <section style={{ background: "linear-gradient(135deg,#fffbeb,#f5f3ff 50%,#fff)", padding: "36px 40px 28px" }}>
        <p className="section-label mb-2">Fun Tool</p>
        <div className="section-line" style={{ margin: "0 0 12px" }} />
        <h1 className="font-black tracking-tight mb-2" style={{ fontSize: "clamp(26px,3.5vw,48px)", color: "#0f0a1e" }}>
          Coin <span className="text-gradient-purple">Flip</span>
        </h1>
        <p style={{ color: "rgba(15,10,30,0.5)", fontSize: 15, maxWidth: 620 }}>
          Toss a fair virtual coin — heads or tails with a 3D flip, live stats, streaks and history. Flip 10 or 100 at once, or rename the sides for quick decisions.
        </p>
      </section>

      <div style={{ width: "100%", padding: "24px 40px 48px", flex: 1, boxSizing: "border-box", display: "flex", flexDirection: "column", alignItems: "center" }}>

        {/* ── coin ── */}
        <div style={{ perspective: 900, height: 230, display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div key={tossKey} style={{ animation: tossKey ? `coin-toss ${FLIP_MS}ms cubic-bezier(.3,.7,.4,1)` : "none" }}>
            <button
              onClick={flip}
              aria-label="Flip the coin"
              style={{
                position: "relative", width: 170, height: 170, border: "none", padding: 0, background: "transparent",
                cursor: flipping ? "default" : "pointer", transformStyle: "preserve-3d",
                transform: `rotateY(${rotation}deg)`,
                transition: flipping ? `transform ${FLIP_MS}ms cubic-bezier(.25,.8,.35,1)` : "none",
              }}
            >
              <span style={face("H")}>
                <span style={{ fontSize: 54, fontWeight: 900, lineHeight: 1 }}>H</span>
                <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", marginTop: 4 }}>{labels.H}</span>
              </span>
              <span style={face("T")}>
                <span style={{ fontSize: 54, fontWeight: 900, lineHeight: 1 }}>T</span>
                <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", marginTop: 4 }}>{labels.T}</span>
              </span>
            </button>
          </div>
        </div>

        {/* ── result ── */}
        <div style={{ height: 44, marginTop: 18, display: "flex", alignItems: "center", justifyContent: "center" }} aria-live="polite">
          {flipping ? (
            <span style={{ fontSize: 15, fontWeight: 700, color: "rgba(15,10,30,0.4)" }}>Flipping…</span>
          ) : result ? (
            <span style={{ fontSize: 26, fontWeight: 900, color: result === "H" ? "#d97706" : "#7c3aed" }}>
              {labels[result]}!
            </span>
          ) : (
            <span style={{ fontSize: 14, fontWeight: 600, color: "rgba(15,10,30,0.35)" }}>Click the coin or press Space to flip</span>
          )}
        </div>

        {/* ── controls ── */}
        <div style={{ display: "flex", gap: 10, marginTop: 12, flexWrap: "wrap", justifyContent: "center" }}>
          <button onClick={flip} disabled={flipping} className="btn btn-primary" style={{ opacity: flipping ? 0.6 : 1 }}>🪙 Flip Coin</button>
          <button onClick={() => flipMany(10)} disabled={flipping} className="btn btn-ghost">Flip ×10</button>
          <button onClick={() => flipMany(100)} disabled={flipping} className="btn btn-ghost">Flip ×100</button>
          <button onClick={reset} disabled={flipping || total === 0} className="btn btn-ghost" style={{ color: "#e11d48" }}>↺ Reset</button>
        </div>
        <p style={{ marginTop: 12, fontSize: 11.5, color: "rgba(15,10,30,0.35)", fontWeight: 600 }}>
          <kbd style={{ padding: "1px 6px", borderRadius: 5, background: "rgba(0,0,0,0.06)", fontFamily: "monospace" }}>Space</kbd> or{" "}
          <kbd style={{ padding: "1px 6px", borderRadius: 5, background: "rgba(0,0,0,0.06)", fontFamily: "monospace" }}>Enter</kbd> to flip · results use your browser&apos;s cryptographic random generator (true 50/50)
        </p>

        <div style={{ width: "100%", maxWidth: 620, marginTop: 30 }}>
          {/* ── stats ── */}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {statCard(labels.H, `${heads} · ${pct(heads)}%`, "#d97706")}
            {statCard(labels.T, `${tails} · ${pct(tails)}%`, "#7c3aed")}
            {statCard("Total flips", String(total), "#0f0a1e")}
            {statCard("Streak", streak ? `${streak}× ${labels[history[history.length - 1]]}` : "—", "#0891b2")}
          </div>

          {/* heads/tails split bar */}
          {total > 0 && (
            <div style={{ display: "flex", height: 10, borderRadius: 6, overflow: "hidden", marginTop: 12, background: "rgba(0,0,0,0.05)" }}>
              <div style={{ width: `${pct(heads)}%`, background: "#f59e0b", transition: "width 0.3s" }} />
              <div style={{ width: `${pct(tails)}%`, background: "#a855f7", transition: "width 0.3s" }} />
            </div>
          )}
          {run.len > 1 && (
            <p style={{ marginTop: 8, fontSize: 12, color: "rgba(15,10,30,0.45)" }}>
              Longest run in the last {history.length} flips: <strong>{run.len}× {run.side ? labels[run.side] : ""}</strong>
            </p>
          )}

          {/* ── history ── */}
          {history.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "rgba(15,10,30,0.4)", letterSpacing: "0.07em", textTransform: "uppercase", marginBottom: 8 }}>
                History (newest first{history.length >= HISTORY_MAX ? `, last ${HISTORY_MAX}` : ""})
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                {[...history].reverse().map((s, i) => (
                  <span key={i} title={labels[s]} style={{
                    width: 26, height: 26, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center",
                    fontSize: 11, fontWeight: 800, color: "#fff",
                    background: s === "H" ? "#f59e0b" : "#a855f7", opacity: i === 0 ? 1 : 0.85,
                    boxShadow: i === 0 ? "0 0 0 2px #fff, 0 0 0 4px rgba(124,58,237,0.35)" : "none",
                  }}>{s}</span>
                ))}
              </div>
            </div>
          )}

          {/* ── custom labels ── */}
          <div style={{ marginTop: 24, padding: "14px 16px", borderRadius: 12, border: "1px solid rgba(124,58,237,0.12)", background: "#fafbff" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "rgba(15,10,30,0.4)", letterSpacing: "0.07em", textTransform: "uppercase", marginBottom: 8 }}>
              Rename the sides (for decisions like &ldquo;Pizza&rdquo; vs &ldquo;Burger&rdquo;)
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {(["H", "T"] as Side[]).map(s => (
                <input key={s} value={labels[s]} maxLength={20}
                  onChange={e => setLabels(l => ({ ...l, [s]: e.target.value }))}
                  onBlur={e => { if (!e.target.value.trim()) setLabels(l => ({ ...l, [s]: s === "H" ? "Heads" : "Tails" })); }}
                  style={{ flex: "1 1 180px", minWidth: 0, padding: "9px 12px", borderRadius: 10, fontSize: 13, fontWeight: 600, outline: "none",
                    border: `1px solid ${s === "H" ? "rgba(245,158,11,0.4)" : "rgba(168,85,247,0.4)"}`, color: "#0f0a1e", background: "#fff" }} />
              ))}
            </div>
          </div>
        </div>

        <div style={{ marginTop: 32 }}>
          <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: "#7c3aed", textDecoration: "none" }}>← Back to iNeedTools</Link>
        </div>
      </div>

      <style>{`@keyframes coin-toss { 0% { transform: translateY(0) } 45% { transform: translateY(-120px) } 100% { transform: translateY(0) } }`}</style>

      <footer className="mt-auto py-8 text-center" style={{ borderTop: "1px solid rgba(124,58,237,0.1)", fontSize: 13, color: "rgba(15,10,30,0.35)" }}>
        <p>© 2026 iNeedTools · Coin Flip</p>
      </footer>
    </div>
  );
}
