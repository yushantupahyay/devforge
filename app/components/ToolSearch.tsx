"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

export type SearchTool = {
  emoji: string; title: string; desc: string; tags: string[];
  accent: string; glow: string; badge: string; href: string; cat: string;
  keywords: string[];
};

/* words that say nothing about WHICH tool: "i need tool json reader" → "json reader" */
const FILLER = new Set([
  "i", "need", "needs", "a", "an", "the", "tool", "tools", "ineedtools", "ineedtool", "ineed",
  "online", "free", "for", "to", "my", "me", "want", "please", "web", "app", "website", "site",
  "best", "simple", "easy", "quick", "fast", "and", "of", "in", "with", "how", "do", "can",
]);

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9#+.]+/g, " ").split(" ").filter(Boolean);

/* typo tolerance: 1 wrong/missing/extra/swapped letter for words of 4–6 letters,
   2 for longer words ("jason" → "json", "decored" → "decoder", "compres" → "compress") */
function closeEnough(a: string, b: string): boolean {
  const max = a.length >= 7 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max) return false;
  // optimal-string-alignment distance (Levenshtein + neighbour swaps)
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return false;
  }
  return d[a.length][b.length] <= max;
}

function hexToRgb(hex: string) {
  return `${parseInt(hex.slice(1,3),16)},${parseInt(hex.slice(3,5),16)},${parseInt(hex.slice(5,7),16)}`;
}

type Indexed = { tool: SearchTool; titleWords: string[]; allWords: string[]; text: string };

function score(ix: Indexed, terms: string[]): number {
  let total = 0;
  for (const t of terms) {
    let s = 0;
    if (ix.titleWords.some(w => w === t)) s = 10;
    else if (ix.titleWords.some(w => w.startsWith(t))) s = 7;
    else if (ix.allWords.some(w => w === t)) s = 5;
    else if (ix.allWords.some(w => w.startsWith(t)) || (t.length >= 3 && ix.text.includes(t))) s = 3;
    else if (t.length >= 4 && ix.allWords.some(w => closeEnough(t, w))) s = 2;
    if (s === 0) return 0;          // every meaningful word must match something
    total += s;
  }
  return total;
}

export default function ToolSearch({ tools }: { tools: SearchTool[] }) {
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const index = useMemo<Indexed[]>(() => tools.map(tool => {
    const text = [tool.title, tool.desc, tool.cat, ...tool.tags, ...tool.keywords].join(" ").toLowerCase();
    return { tool, titleWords: words(tool.title), allWords: Array.from(new Set(words(text))), text };
  }), [tools]);

  const terms = words(q).filter(w => !FILLER.has(w));
  const searching = terms.length > 0;
  const results = searching
    ? index.map(ix => ({ t: ix.tool, s: score(ix, terms) })).filter(r => r.s > 0).sort((a, b) => b.s - a.s).map(r => r.t)
    : tools;

  /* press "/" anywhere to jump to the search box */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== "/" || el.closest("input, textarea, [contenteditable=true]")) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const suggestions = ["json reader", "jwt decoder", "pdf to word", "compress image", "qr scanner", "base64"];

  return (
    <>
      {/* search box */}
      <div className="max-w-2xl mx-auto mb-10" role="search">
        <div style={{ position: "relative" }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2.4" strokeLinecap="round"
            style={{ position: "absolute", left: 18, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}>
            <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Escape") setQ("");
              if (e.key === "Enter" && searching && results[0]) window.location.href = results[0].href;
            }}
            placeholder="Search tools — e.g. json reader, jwt decoder, compress pdf…"
            aria-label="Search tools"
            autoComplete="off"
            spellCheck={false}
            style={{
              width: "100%", padding: "16px 92px 16px 50px", fontSize: 16, borderRadius: 16,
              border: "1.5px solid rgba(124,58,237,0.22)", background: "#fff", color: "#0f0a1e", outline: "none",
              boxShadow: "0 8px 30px rgba(124,58,237,0.10)",
            }}
            onFocus={e => { e.currentTarget.style.borderColor = "#7c3aed"; }}
            onBlur={e => { e.currentTarget.style.borderColor = "rgba(124,58,237,0.22)"; }}
          />
          <span style={{ position: "absolute", right: 16, top: "50%", transform: "translateY(-50%)", fontSize: 12,
            fontWeight: 700, color: "rgba(15,10,30,0.4)" }}>
            {searching ? `${results.length} found` : <kbd style={{ padding: "2px 8px", borderRadius: 6, border: "1px solid rgba(15,10,30,0.15)", fontFamily: "inherit" }}>/</kbd>}
          </span>
        </div>
        {!searching && (
          <div className="flex flex-wrap justify-center gap-2 mt-3">
            {suggestions.map(s => (
              <button key={s} type="button" onClick={() => setQ(s)} className="text-xs px-3 py-1.5 rounded-full font-semibold"
                style={{ background: "rgba(124,58,237,0.06)", border: "1px solid rgba(124,58,237,0.14)", color: "rgba(15,10,30,0.55)", cursor: "pointer" }}>
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      {searching && results.length === 0 && (
        <div className="text-center py-12" style={{ color: "rgba(15,10,30,0.5)" }}>
          <div style={{ fontSize: 40 }}>🔍</div>
          <p className="font-bold mt-2" style={{ color: "#0f0a1e" }}>No tool matches “{q}”</p>
          <p className="text-sm mt-1">Try a shorter word like “json”, “pdf”, “image” or “qr”.</p>
          <button type="button" onClick={() => setQ("")} className="btn btn-ghost mt-4" style={{ fontSize: 14, padding: "10px 22px" }}>Show all tools</button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {results.map(tool => (
          <Link key={tool.href} href={tool.href} className="tool-card card-3d shimmer group" style={{ "--accent":tool.accent, "--glow":tool.glow } as React.CSSProperties}>
            <div style={{ height:2, background:`linear-gradient(90deg,transparent,${tool.accent},transparent)` }} />
            <div className="p-6 flex flex-col h-full gap-4">
              <div className="flex items-start justify-between">
                <div className="w-12 h-12 rounded-xl flex items-center justify-center font-black text-base"
                  style={{ background:`rgba(${hexToRgb(tool.accent)},0.09)`, border:`1px solid rgba(${hexToRgb(tool.accent)},0.2)`, color:tool.accent, boxShadow:`0 0 16px rgba(${hexToRgb(tool.accent)},0.14)` }}>
                  {tool.emoji}
                </div>
                <span className={`badge ${tool.badge}`}>{tool.cat}</span>
              </div>
              <div className="flex flex-col gap-2 flex-1">
                <h3 className="font-bold text-base" style={{ color:"#0f0a1e" }}>{tool.title}</h3>
                <p className="text-sm leading-relaxed flex-1" style={{ color:"rgba(15,10,30,0.46)" }}>{tool.desc}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {tool.tags.map(tag => (
                  <span key={tag} className="text-xs px-2.5 py-1 rounded-full font-semibold"
                    style={{ background:`rgba(${hexToRgb(tool.accent)},0.07)`, border:`1px solid rgba(${hexToRgb(tool.accent)},0.16)`, color:tool.accent }}>
                    {tag}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2 text-sm font-semibold mt-auto" style={{ color:"rgba(15,10,30,0.32)" }}>
                Open Tool
                <svg className="w-4 h-4 open-arrow transition-transform duration-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
