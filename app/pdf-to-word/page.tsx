"use client";

import { useState, useRef } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";

/* ── Types ──────────────────────────────────────────────────── */

interface TextRunData { text: string; bold: boolean; italic: boolean; font: string; size: number }
interface PdfLine {
  y: number;      // baseline, PDF points from the bottom
  x: number;      // left edge
  xEnd: number;   // right edge
  size: number;   // dominant font size (pt)
  runs: TextRunData[];
}

interface PdfPage {
  imageBase64: string; // PNG of the rendered page (preview + "exact look" Word)
  textLines: string[]; // plain text lines (for word count + copy)
  lines: PdfLine[];    // positioned, styled text lines (for editable Word)
  width: number;       // page width in PDF points
  height: number;      // page height in PDF points
}

type OutputMode = "editable" | "exact";

/* ── Text extraction with layout ────────────────────────────── */

/* map an embedded PDF font name to a font Word will have */
function wordFont(pdfName: string, generic: string): string {
  const n = pdfName.replace(/^[A-Z]{6}\+/, "").toLowerCase();
  if (/times/.test(n)) return "Times New Roman";
  if (/arial|helvetica|liberationsans/.test(n)) return "Arial";
  if (/calibri|carlito/.test(n)) return "Calibri";
  if (/cambria|caladea/.test(n)) return "Cambria";
  if (/courier|consolas|mono/.test(n)) return "Courier New";
  if (/verdana/.test(n)) return "Verdana";
  if (/georgia/.test(n)) return "Georgia";
  if (/tahoma/.test(n)) return "Tahoma";
  if (/segoe/.test(n)) return "Segoe UI";
  if (/garamond/.test(n)) return "Garamond";
  if (/trebuchet/.test(n)) return "Trebuchet MS";
  if (/century/.test(n)) return "Century Gothic";
  if (generic === "serif") return "Times New Roman";
  if (generic === "monospace") return "Courier New";
  return "Calibri";
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractLines(page: any, content: any): PdfLine[] {
  interface Item { str: string; x: number; y: number; w: number; size: number; bold: boolean; italic: boolean; font: string }
  const items: Item[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const it of content.items as any[]) {
    if (typeof it.str !== "string" || !it.str.trim()) continue;
    const [a, b, c, d, e, f] = it.transform as number[];
    const size = Math.hypot(c, d) || Math.hypot(a, b) || 10;
    // the page has been rendered already, so its fonts are loaded and carry their real names
    let name = "";
    try { if (page.commonObjs.has(it.fontName)) name = page.commonObjs.get(it.fontName)?.name ?? ""; } catch { /* not loaded */ }
    const generic = content.styles?.[it.fontName]?.fontFamily ?? "";
    items.push({
      str: it.str, x: e, y: f, w: it.width ?? 0, size,
      bold: /bold|black|heavy|semibold|demi/i.test(name),
      italic: /italic|oblique/i.test(name),
      font: wordFont(name, generic),
    });
  }

  /* group into lines: top to bottom, items whose baselines are close share a line */
  items.sort((p, q) => q.y - p.y || p.x - q.x);
  const groups: Item[][] = [];
  for (const it of items) {
    const g = groups[groups.length - 1];
    if (g && Math.abs(g[0].y - it.y) <= Math.max(g[0].size, it.size) * 0.45) g.push(it);
    else groups.push([it]);
  }

  return groups.map(g => {
    g.sort((p, q) => p.x - q.x);
    const runs: TextRunData[] = [];
    let prevEnd = -Infinity;
    for (const it of g) {
      const gap = it.x - prevEnd;
      let text = it.str;
      if (runs.length) {
        const last = runs[runs.length - 1].text;
        if (gap > it.size * 2.5) text = "\t" + text.trimStart();
        else if (gap > it.size * 0.15 && !last.endsWith(" ") && !text.startsWith(" ")) text = " " + text;
      }
      const prev = runs[runs.length - 1];
      if (prev && prev.bold === it.bold && prev.italic === it.italic && prev.font === it.font && Math.abs(prev.size - it.size) < 0.5)
        prev.text += text;
      else runs.push({ text, bold: it.bold, italic: it.italic, font: it.font, size: it.size });
      prevEnd = it.x + it.w;
    }
    /* dominant size = size covering most characters */
    const bySize = new Map<number, number>();
    for (const r of runs) bySize.set(Math.round(r.size * 2) / 2, (bySize.get(Math.round(r.size * 2) / 2) ?? 0) + r.text.length);
    const size = [...bySize.entries()].sort((p, q) => q[1] - p[1])[0][0];
    return { y: g[0].y, x: g[0].x, xEnd: prevEnd, size, runs };
  });
}

/* ── Build .docx ────────────────────────────────────────────── */

// docx library transformation.width/height are in pixels at 96 DPI (library multiplies by 9525 → EMU internally)
const PT_TO_96PX = 96 / 72; // 1 PDF point = 96/72 pixels at 96 DPI
const PT_TO_TWIP = 20;      // 1 PDF point = 20 twips (Word page size unit)

function base64ToBytes(b64: string) {
  const binary = atob(b64);
  const bytes  = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function buildDocx(pages: PdfPage[], mode: OutputMode): Promise<Blob> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { Document, Packer, Paragraph, ImageRun, TextRun, Tab, AlignmentType } = await import("docx") as any;

  /* a page as one full-page picture — exact look, not editable */
  const imageSection = (pg: PdfPage) => ({
    properties: {
      page: {
        size:   { width: Math.round(pg.width * PT_TO_TWIP), height: Math.round(pg.height * PT_TO_TWIP) },
        margin: { top: 0, bottom: 0, left: 0, right: 0 },
      },
    },
    children: [
      new Paragraph({
        spacing: { before: 0, after: 0 },
        children: [
          new ImageRun({
            data: base64ToBytes(pg.imageBase64),
            transformation: { width: Math.round(pg.width * PT_TO_96PX), height: Math.round(pg.height * PT_TO_96PX) },
            type: "png",
          }),
        ],
      }),
    ],
  });

  /* a page as real, editable paragraphs */
  const textSection = (pg: PdfPage) => {
    const lines = pg.lines;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const marginL = clamp(Math.min(...lines.map(l => l.x)), 18, 108);
    const marginR = clamp(pg.width - Math.max(...lines.map(l => l.xEnd)), 18, 108);
    const marginT = clamp(pg.height - lines[0].y - lines[0].size, 18, 108);
    const textW   = pg.width - marginL - marginR;

    /* merge wrapped lines into one paragraph so the text reflows when edited */
    interface Para { lines: PdfLine[]; gapBefore: number }
    const paras: Para[] = [];
    lines.forEach((ln, i) => {
      const prev = lines[i - 1];
      const cur  = paras[paras.length - 1];
      const gap  = prev ? prev.y - ln.y : 0;
      const continues = prev && cur
        && Math.abs(prev.size - ln.size) < 0.6                 // same text size
        && gap <= ln.size * 1.6                                // no blank space between
        && Math.abs(ln.x - cur.lines[0].x) <= ln.size * 2.5    // same left edge (allows a first-line indent)
        && prev.xEnd >= marginL + textW * 0.8                  // previous line ran to the right edge → it wrapped
        && !prev.runs.some(r => r.text.includes("\t"))         // tabular rows stay separate
        && !ln.runs.some(r => r.text.includes("\t"));
      if (continues) cur.lines.push(ln);
      else paras.push({ lines: [ln], gapBefore: prev ? gap - prev.size * 1.2 : 0 });
    });

    const children = paras.map(p => {
      const first = p.lines[0];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const runs: any[] = [];
      p.lines.forEach((ln, li) => {
        ln.runs.forEach((r, ri) => {
          let text = r.text;
          if (li > 0 && ri === 0 && !/^\s/.test(text) && !/[\s-]$/.test(p.lines[li - 1].runs.at(-1)!.text)) text = " " + text;
          text.split("\t").forEach((part, pi) => {
            if (pi > 0) runs.push(new TextRun({ children: [new Tab()], size: Math.round(r.size * 2), font: r.font }));
            if (part) runs.push(new TextRun({ text: part, bold: r.bold, italics: r.italic, size: Math.round(r.size * 2), font: r.font }));
          });
        });
      });
      const width   = first.xEnd - first.x;
      const centre  = (first.x + first.xEnd) / 2;
      const centred = p.lines.length === 1 && first.x - marginL > 36 && width < textW * 0.8 && Math.abs(centre - pg.width / 2) < 12;
      return new Paragraph({
        children: runs,
        alignment: centred ? AlignmentType.CENTER : AlignmentType.LEFT,
        indent: centred ? undefined : { left: Math.round(Math.max(0, first.x - marginL) * PT_TO_TWIP) },
        spacing: { before: Math.round(Math.max(0, p.gapBefore) * PT_TO_TWIP), after: 0 },
      });
    });

    return {
      properties: {
        page: {
          size:   { width: Math.round(pg.width * PT_TO_TWIP), height: Math.round(pg.height * PT_TO_TWIP) },
          margin: { top: Math.round(marginT * PT_TO_TWIP), bottom: 720, left: Math.round(marginL * PT_TO_TWIP), right: Math.round(marginR * PT_TO_TWIP) },
        },
      },
      children,
    };
  };

  /* pages without any text (scanned) fall back to the picture so nothing is lost */
  const sections = pages.map(pg => (mode === "editable" && pg.lines.length ? textSection(pg) : imageSection(pg)));
  const doc = new Document({ sections });
  return Packer.toBlob(doc);
}

/* ── Component ──────────────────────────────────────────────── */

export default function PdfToWord() {
  const [pages,      setPages]      = useState<PdfPage[] | null>(null);
  const [pageCount,  setPageCount]  = useState(0);
  const [wordCount,  setWordCount]  = useState(0);
  const [error,      setError]      = useState("");
  const [loading,    setLoading]    = useState(false);
  const [loadPct,    setLoadPct]    = useState(0);
  const [converting, setConverting] = useState(false);
  const [fileName,   setFileName]   = useState("");
  const [copied,     setCopied]     = useState(false);
  const [mode,       setMode]       = useState<OutputMode>("editable");
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".pdf")) { setError("Please select a .pdf file."); return; }
    setLoading(true); setLoadPct(0); setError(""); setPages(null); setFileName(file.name);
    try {
      /* Stream progress while rendering pages */
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdfjs = await import("pdfjs-dist") as any;
      if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      }
      const pdfData = new Uint8Array(await file.arrayBuffer());
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let pdf: any;
      try {
        pdf = await pdfjs.getDocument({ data: pdfData, useWorkerFetch: false, isEvalSupported: false }).promise;
      } catch (err) {
        const msg = String(err);
        throw new Error(msg.includes("Invalid PDF") ? "Not a valid PDF file." : "Failed to open PDF: " + msg.replace("Error: ", ""));
      }

      const totalPages = pdf.numPages;
      const pages: PdfPage[] = [];

      for (let n = 1; n <= totalPages; n++) {
        setLoadPct(Math.round((n / totalPages) * 100));
        const page     = await pdf.getPage(n);
        const viewport = page.getViewport({ scale: 1 });

        const renderViewport = page.getViewport({ scale: 2 });
        const canvas         = document.createElement("canvas");
        canvas.width         = renderViewport.width;
        canvas.height        = renderViewport.height;
        const ctx            = canvas.getContext("2d")!;
        ctx.fillStyle        = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
        const imageBase64 = canvas.toDataURL("image/png").split(",")[1];

        const content   = await page.getTextContent();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const textLines = (content.items as any[])
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .filter((i: any) => typeof i.str === "string" && i.str.trim())
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          .map((i: any) => i.str.trim());

        const lines = extractLines(page, content);
        pages.push({ imageBase64, textLines, lines, width: viewport.width, height: viewport.height });
      }

      setPages(pages);
      setPageCount(totalPages);
      const wc = pages.flatMap(p => p.textLines).join(" ").split(/\s+/).filter(Boolean).length;
      setWordCount(wc);
    } catch (e) {
      setError(String(e).replace("Error: ", ""));
    } finally { setLoading(false); setLoadPct(0); }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const downloadDocx = async () => {
    if (!pages) return;
    setConverting(true);
    try {
      const blob = await buildDocx(pages, mode);
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      a.download = fileName.replace(/\.pdf$/i, "") + ".docx";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError("Failed to build Word file: " + String(e).replace("Error: ", ""));
    } finally { setConverting(false); }
  };

  const copyText = async () => {
    const text = pages ? pages.flatMap(p => p.textLines).join("\n") : "";
    try { await navigator.clipboard.writeText(text); } catch { /**/ }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div style={{ background:"#ffffff" }} className="min-h-screen flex flex-col">
      <Navbar />

      <section style={{ background:"linear-gradient(135deg,#fdf4ff,#fae8ff 30%,#fff)", padding:"36px 40px 28px" }}>
        <p className="section-label mb-2" style={{ color:"#9333ea" }}>Document Tool</p>
        <div className="section-line" style={{ margin:"0 0 12px", background:"linear-gradient(90deg,#9333ea,#7e22ce)" }} />
        <h1 className="font-black tracking-tight mb-2" style={{ fontSize:"clamp(26px,3.5vw,48px)", color:"#0f0a1e" }}>
          PDF <span style={{ background:"linear-gradient(135deg,#9333ea,#7e22ce)", WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent" }}>→ Word</span>
        </h1>
        <p style={{ color:"rgba(15,10,30,0.5)", fontSize:15, maxWidth:640 }}>
          Upload a PDF and download a <strong>.docx</strong> — either with <strong>editable text</strong> (fonts, sizes, bold/italic kept) or as an exact pixel-perfect copy of every page. 100% in your browser.
        </p>
      </section>

      <div style={{ width:"100%", padding:"18px 40px 48px", flex:1, boxSizing:"border-box", maxWidth:980, margin:"0 auto" }}>

        {/* drop zone */}
        <div
          onDragOver={e => e.preventDefault()}
          onDrop={onDrop}
          onClick={() => fileRef.current?.click()}
          style={{ border:"2px dashed rgba(147,51,234,0.3)", borderRadius:18, padding:"48px 32px", textAlign:"center", cursor:"pointer", background:"rgba(147,51,234,0.03)", transition:"all 0.2s", marginBottom:20 }}
        >
          <input ref={fileRef} type="file" accept=".pdf" style={{ display:"none" }} onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
          <div style={{ fontSize:48, marginBottom:12 }}>📄</div>
          <p style={{ fontSize:15, fontWeight:700, color:"#0f0a1e", marginBottom:4 }}>Drop a PDF here or click to upload</p>
          <p style={{ fontSize:12, color:"rgba(15,10,30,0.4)" }}>Accepts .pdf · Output: editable .docx or exact-look .docx</p>
          {fileName && <p style={{ marginTop:10, fontSize:12, fontWeight:700, color:"#9333ea", fontFamily:"monospace" }}>📎 {fileName}</p>}
        </div>

        {/* loading */}
        {loading && (
          <div style={{ padding:"14px 20px", borderRadius:12, background:"rgba(147,51,234,0.05)", border:"1px solid rgba(147,51,234,0.15)", marginBottom:16 }}>
            <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:loadPct > 0 ? 10 : 0 }}>
              <span style={{ width:16, height:16, borderRadius:"50%", border:"2px solid #9333ea", borderTopColor:"transparent", display:"inline-block", animation:"spin 0.7s linear infinite", flexShrink:0 }} />
              <span style={{ fontSize:13, fontWeight:600, color:"#9333ea" }}>
                {loadPct > 0 ? `Rendering pages… ${loadPct}%` : "Opening PDF…"}
              </span>
            </div>
            {loadPct > 0 && (
              <div style={{ height:4, borderRadius:4, background:"rgba(147,51,234,0.12)", overflow:"hidden" }}>
                <div style={{ height:"100%", width:`${loadPct}%`, background:"linear-gradient(90deg,#9333ea,#7e22ce)", transition:"width 0.2s" }} />
              </div>
            )}
          </div>
        )}

        {/* error */}
        {error && (
          <div style={{ padding:"14px 18px", borderRadius:12, background:"rgba(225,29,72,0.05)", border:"1px solid rgba(225,29,72,0.18)", fontSize:13, color:"#e11d48", marginBottom:16 }}>
            <strong>✕ Failed:</strong> {error}
          </div>
        )}

        {/* result */}
        {pages && (
          <div>
            {/* output mode */}
            <div style={{ display:"flex", gap:10, marginBottom:14, flexWrap:"wrap" }}>
              {([
                ["editable", "✏️ Editable text", "Real paragraphs you can edit in Word — fonts, sizes, bold/italic and indents kept. Images and exact positions are not."],
                ["exact",    "🖼 Exact look",    "Each page as a picture — looks identical to the PDF, but the text cannot be edited."],
              ] as const).map(([m, label, desc]) => (
                <button key={m} onClick={() => setMode(m)} style={{ flex:"1 1 260px", textAlign:"left", padding:"12px 14px", borderRadius:12, cursor:"pointer",
                  background: mode === m ? "rgba(147,51,234,0.08)" : "#fff",
                  border: mode === m ? "2px solid #9333ea" : "1px solid rgba(15,10,30,0.12)" }}>
                  <div style={{ fontSize:13, fontWeight:800, color: mode === m ? "#7e22ce" : "#0f0a1e", marginBottom:3 }}>{label}</div>
                  <div style={{ fontSize:11.5, color:"rgba(15,10,30,0.5)", lineHeight:1.5 }}>{desc}</div>
                </button>
              ))}
            </div>
            {mode === "editable" && pages.some(p => !p.lines.length) && (
              <div style={{ padding:"10px 14px", borderRadius:10, background:"rgba(217,119,6,0.07)", border:"1px solid rgba(217,119,6,0.2)", fontSize:12, color:"#b45309", marginBottom:14 }}>
                {pages.every(p => !p.lines.length)
                  ? "This PDF has no selectable text (it is probably scanned), so the Word file will contain page pictures."
                  : `${pages.filter(p => !p.lines.length).length} page(s) have no selectable text (scanned) — those pages go into Word as pictures.`}
              </div>
            )}

            {/* meta + actions */}
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:14, alignItems:"center" }}>
              <span style={{ fontSize:11, fontWeight:700, padding:"5px 12px", borderRadius:7, background:"rgba(147,51,234,0.08)", border:"1px solid rgba(147,51,234,0.18)", color:"#7e22ce" }}>
                {wordCount.toLocaleString()} words
              </span>
              {pageCount > 0 && (
                <span style={{ fontSize:11, fontWeight:700, padding:"5px 12px", borderRadius:7, background:"rgba(8,145,178,0.07)", border:"1px solid rgba(8,145,178,0.14)", color:"#0284c7" }}>
                  {pageCount} page{pageCount !== 1 ? "s" : ""}
                </span>
              )}
              <span style={{ fontSize:11, fontWeight:700, padding:"5px 12px", borderRadius:7, background:"rgba(5,150,105,0.07)", border:"1px solid rgba(5,150,105,0.14)", color:"#059669" }}>
                ✓ Ready
              </span>

              <div style={{ marginLeft:"auto", display:"flex", gap:8 }}>
                <button
                  onClick={copyText}
                  style={{ padding:"7px 16px", borderRadius:9, fontSize:12, fontWeight:600, cursor:"pointer", background:copied?"rgba(5,150,105,0.08)":"rgba(147,51,234,0.07)", color:copied?"#059669":"#9333ea", border:`1px solid ${copied?"rgba(5,150,105,0.2)":"rgba(147,51,234,0.18)"}` }}
                >
                  {copied ? "✓ Copied!" : "Copy Text"}
                </button>
                <button
                  onClick={downloadDocx}
                  disabled={converting}
                  style={{ padding:"9px 22px", borderRadius:9, fontSize:13, fontWeight:700, cursor:converting?"wait":"pointer", background:"linear-gradient(135deg,#9333ea,#7e22ce)", color:"#fff", border:"none", boxShadow:"0 4px 14px rgba(147,51,234,0.35)", opacity:converting?0.75:1, display:"flex", alignItems:"center", gap:7 }}
                >
                  {converting
                    ? <><span style={{ width:12, height:12, borderRadius:"50%", border:"2px solid #fff", borderTopColor:"transparent", display:"inline-block", animation:"spin 0.7s linear infinite" }} /> Building…</>
                    : "⬇ Download Word"}
                </button>
              </div>
            </div>

            {/* pixel-perfect preview — the same images that go into the Word file */}
            <label style={{ fontSize:11, fontWeight:700, color:"rgba(15,10,30,0.4)", letterSpacing:"0.07em", textTransform:"uppercase", display:"block", marginBottom:6 }}>
              Preview (original PDF)
            </label>
            <div style={{ border:"1px solid rgba(147,51,234,0.15)", borderRadius:14, background:"#e5e7eb", padding:16, maxHeight:680, overflowY:"auto" }}>
              {pages.map((pg, pi) => (
                <div key={pi} style={{ marginBottom: pi < pages.length - 1 ? 16 : 0 }}>
                  {pi > 0 && (
                    <div style={{ textAlign:"center", fontSize:10, color:"rgba(147,51,234,0.45)", fontWeight:600, marginBottom:8 }}>
                      — Page {pi + 1} —
                    </div>
                  )}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`data:image/png;base64,${pg.imageBase64}`}
                    alt={`Page ${pi + 1}`}
                    style={{ display:"block", width:"100%", maxWidth:680, margin:"0 auto", boxShadow:"0 2px 14px rgba(0,0,0,0.14)", borderRadius:2 }}
                  />
                </div>
              ))}
            </div>

            <p style={{ marginTop:8, fontSize:11, color:"rgba(15,10,30,0.4)", fontStyle:"italic" }}>
              {mode === "editable"
                ? "The Word file contains the text of these pages as editable paragraphs. Pictures, logos and table borders are not carried over — use Exact look if you need them."
                : "The Word file contains these page images — visually identical to the PDF, but the text cannot be edited."}
            </p>
          </div>
        )}

        {/* how it works */}
        {!pages && !loading && !error && (
          <div style={{ background:"rgba(147,51,234,0.04)", border:"1px solid rgba(147,51,234,0.1)", borderRadius:14, padding:"20px 24px" }}>
            <p style={{ fontSize:13, fontWeight:700, color:"#7e22ce", marginBottom:8 }}>ℹ How it works</p>
            <ul style={{ fontSize:12, color:"rgba(15,10,30,0.55)", lineHeight:2, paddingLeft:16 }}>
              <li>Upload any PDF — text-based or scanned, any layout</li>
              <li><strong>Editable text</strong>: the PDF&apos;s text becomes real Word paragraphs you can change — fonts, sizes, bold/italic and indents kept</li>
              <li><strong>Exact look</strong>: each page is placed as a high-resolution picture — identical to the PDF, but not editable</li>
              <li>Scanned PDFs have no text to extract, so their pages are always placed as pictures</li>
              <li>Works entirely in your browser — your file is never uploaded anywhere</li>
            </ul>
          </div>
        )}

        <div style={{ marginTop:40 }}>
          <Link href="/" style={{ display:"inline-flex", alignItems:"center", gap:6, fontSize:13, fontWeight:600, color:"#9333ea", textDecoration:"none" }}>← Back to iNeedTools</Link>
        </div>
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>

      <footer className="mt-auto py-8 text-center" style={{ borderTop:"1px solid rgba(147,51,234,0.1)", fontSize:13, color:"rgba(15,10,30,0.35)" }}>
        <p>© 2026 iNeedTools · PDF → Word</p>
      </footer>
    </div>
  );
}
