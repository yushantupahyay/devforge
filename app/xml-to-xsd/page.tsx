"use client";

import { useState, useRef, useMemo } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";

type Kind = "boolean" | "integer" | "decimal" | "date" | "dateTime" | "time" | "string";
type Style = "nested" | "named";

const SAMPLE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<library name="City Library" established="1998-04-12">
  <book id="1" available="true">
    <title>Clean Code</title>
    <author>Robert C. Martin</author>
    <price currency="USD">32.50</price>
    <published>2008-08-01</published>
    <tags><tag>programming</tag><tag>craft</tag></tags>
  </book>
  <book id="2" available="false">
    <title>The Pragmatic Programmer</title>
    <author>Andrew Hunt</author>
    <author>David Thomas</author>
    <price currency="USD">41</price>
    <published>1999-10-20</published>
  </book>
  <member id="501">
    <name>Priya Sharma</name>
    <joined>2021-03-15T10:30:00</joined>
  </member>
</library>`;

/* ── type inference ──────────────────────────────────── */
function kindOf(v: string): Kind | null {
  const t = v.trim();
  if (!t) return null;
  if (t === "true" || t === "false") return "boolean";
  if (/^[+-]?\d+$/.test(t)) return "integer";
  if (/^[+-]?(\d+\.\d*|\.\d+)$/.test(t)) return "decimal";
  if (/^\d{4}-\d{2}-\d{2}(Z|[+-]\d{2}:\d{2})?$/.test(t)) return "date";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.test(t)) return "dateTime";
  if (/^\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(t)) return "time";
  return "string";
}

function widen(a: Kind | null, b: Kind | null): Kind | null {
  if (!a) return b;
  if (!b || a === b) return a;
  const num = new Set<Kind>(["integer", "decimal"]);
  return num.has(a) && num.has(b) ? "decimal" : "string";
}

/* ── structure inference ─────────────────────────────── */
interface ChildRef { def: ElemDef; hits: number; maxPerParent: number }
interface ElemDef {
  name: string;
  count: number;
  attrs: Map<string, { kind: Kind | null; seen: number }>;
  children: Map<string, ChildRef>;
  order: string[];
  ordered: boolean;
  hasText: boolean;
  textKind: Kind | null;
  sawEmpty: boolean;
}

const newDef = (name: string): ElemDef => ({
  name, count: 0, attrs: new Map(), children: new Map(), order: [], ordered: true, hasText: false, textKind: null, sawEmpty: false,
});

/* an empty value isn't a valid number/date/boolean, so it forces xs:string */
const EMPTY: Kind = "string";

const skipAttr = (name: string) => name === "xmlns" || name.startsWith("xmlns:") || name.startsWith("xsi:");

function visit(el: Element, def: ElemDef) {
  def.count++;

  for (const a of Array.from(el.attributes)) {
    if (skipAttr(a.name)) continue;
    const cur = def.attrs.get(a.name) ?? { kind: null, seen: 0 };
    def.attrs.set(a.name, { kind: widen(cur.kind, kindOf(a.value) ?? EMPTY), seen: cur.seen + 1 });
  }

  const kids = Array.from(el.children);
  const text = Array.from(el.childNodes)
    .filter(n => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE)
    .map(n => n.textContent).join("").trim();
  if (text) { def.hasText = true; def.textKind = widen(def.textKind, kindOf(text)); }
  else if (!kids.length) def.sawEmpty = true;

  const perName = new Map<string, number>();
  const seq: string[] = [];
  for (const k of kids) {
    const n = k.localName;
    perName.set(n, (perName.get(n) ?? 0) + 1);
    if (seq[seq.length - 1] !== n) seq.push(n);
  }

  // merge this instance's child order into the global order
  seq.forEach((n, i) => {
    if (def.order.includes(n)) return;
    const prev = seq.slice(0, i).reverse().find(p => def.order.includes(p));
    def.order.splice(prev ? def.order.indexOf(prev) + 1 : 0, 0, n);
  });
  const idx = seq.map(n => def.order.indexOf(n));
  if (idx.some((v, i) => i > 0 && v <= idx[i - 1])) def.ordered = false;

  for (const k of kids) {
    let ref = def.children.get(k.localName);
    if (!ref) { ref = { def: newDef(k.localName), hits: 0, maxPerParent: 0 }; def.children.set(k.localName, ref); }
    visit(k, ref.def);
  }
  for (const [n, c] of perName) {
    const ref = def.children.get(n)!;
    ref.hits++;
    ref.maxPerParent = Math.max(ref.maxPerParent, c);
  }
}

/* ── XSD writer ──────────────────────────────────────── */
interface Options { style: Style; detectTypes: boolean }
interface Result { xsd: string; elements: number; attributes: number; types: number; depth: number; namespace?: string }

function toPascal(s: string) {
  return s.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : "")).replace(/^./, c => c.toUpperCase()) || "Element";
}

function generateXsd(xml: string, opts: Options): Result {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const err = doc.getElementsByTagName("parsererror")[0];
  if (err) {
    const msg = (err.querySelector("div")?.textContent ?? err.textContent ?? "").replace(/\s+/g, " ").trim();
    throw new Error(msg || "Malformed XML");
  }
  const rootEl = doc.documentElement;
  const root = newDef(rootEl.localName);
  visit(rootEl, root);
  (function settle(def: ElemDef) {
    if (def.sawEmpty && def.textKind) def.textKind = widen(def.textKind, EMPTY);
    def.children.forEach(c => settle(c.def));
  })(root);

  const ns = rootEl.namespaceURI ?? undefined;
  const type = (k: Kind | null) => `xs:${opts.detectTypes && k ? k : "string"}`;
  const out: string[] = [];
  const pad = (d: number) => "  ".repeat(d);
  const namedTypes: { name: string; def: ElemDef }[] = [];
  const usedNames = new Set<string>();
  let elements = 0, attributes = 0, depth = 0;

  const typeName = (def: ElemDef) => {
    const base = `${toPascal(def.name)}Type`;
    let name = base, i = 2;
    while (usedNames.has(name)) name = `${base}${i++}`;
    usedNames.add(name);
    namedTypes.push({ name, def });
    return name;
  };

  const occurs = (min: number, max: number) =>
    `${min === 0 ? ' minOccurs="0"' : ""}${max > 1 ? ' maxOccurs="unbounded"' : ""}`;

  const isSimple = (def: ElemDef) => def.children.size === 0 && def.attrs.size === 0;

  function writeAttrs(def: ElemDef, d: number) {
    for (const [name, a] of def.attrs) {
      attributes++;
      out.push(`${pad(d)}<xs:attribute name="${name}" type="${type(a.kind)}"${a.seen === def.count ? ' use="required"' : ""}/>`);
    }
  }

  function writeElement(def: ElemDef, d: number, occ: string, level: number) {
    elements++;
    depth = Math.max(depth, level);
    if (isSimple(def)) {
      out.push(`${pad(d)}<xs:element name="${def.name}" type="${type(def.textKind)}"${occ}/>`);
    } else if (opts.style === "named") {
      out.push(`${pad(d)}<xs:element name="${def.name}" type="${typeName(def)}"${occ}/>`);
    } else {
      out.push(`${pad(d)}<xs:element name="${def.name}"${occ}>`);
      writeComplexType(def, d + 1, "", level);
      out.push(`${pad(d)}</xs:element>`);
    }
  }

  function writeComplexType(def: ElemDef, d: number, nameAttr: string, level: number) {
    const mixed = def.hasText && def.children.size > 0 ? ' mixed="true"' : "";
    out.push(`${pad(d)}<xs:complexType${nameAttr}${mixed}>`);
    if (def.children.size === 0 && def.hasText) {
      out.push(`${pad(d + 1)}<xs:simpleContent>`);
      out.push(`${pad(d + 2)}<xs:extension base="${type(def.textKind)}">`);
      writeAttrs(def, d + 3);
      out.push(`${pad(d + 2)}</xs:extension>`);
      out.push(`${pad(d + 1)}</xs:simpleContent>`);
    } else {
      if (def.children.size) {
        const refs = def.order.map(n => def.children.get(n)!);
        const min = (r: ChildRef) => (r.hits === def.count ? 1 : 0);
        if (def.ordered) {
          out.push(`${pad(d + 1)}<xs:sequence>`);
          refs.forEach(r => writeElement(r.def, d + 2, occurs(min(r), r.maxPerParent), level + 1));
          out.push(`${pad(d + 1)}</xs:sequence>`);
        } else if (refs.every(r => r.maxPerParent <= 1)) {
          // order varies but nothing repeats → xs:all
          out.push(`${pad(d + 1)}<xs:all>`);
          refs.forEach(r => writeElement(r.def, d + 2, occurs(min(r), 1), level + 1));
          out.push(`${pad(d + 1)}</xs:all>`);
        } else {
          // order varies and children repeat → any order, any count
          out.push(`${pad(d + 1)}<xs:choice maxOccurs="unbounded"${refs.every(r => min(r) === 0) ? ' minOccurs="0"' : ""}>`);
          refs.forEach(r => writeElement(r.def, d + 2, "", level + 1));
          out.push(`${pad(d + 1)}</xs:choice>`);
        }
      }
      writeAttrs(def, d + 1);
    }
    out.push(`${pad(d)}</xs:complexType>`);
  }

  const nsAttrs = ns ? ` targetNamespace="${ns}" xmlns="${ns}"` : "";
  out.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  out.push(`<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"${nsAttrs} elementFormDefault="qualified">`);
  writeElement(root, 1, "", 1);
  // named types are queued while writing, so this loop also picks up nested ones
  for (let i = 0; i < namedTypes.length; i++) {
    out.push("");
    writeComplexType(namedTypes[i].def, 1, ` name="${namedTypes[i].name}"`, 1);
  }
  out.push(`</xs:schema>`);

  return { xsd: out.join("\n"), elements, attributes, types: namedTypes.length, depth, namespace: ns };
}

/* ── highlighting ────────────────────────────────────── */
function escHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function highlightXml(xml: string) {
  return escHtml(xml).replace(
    /(&lt;\?[\s\S]*?\?&gt;)|(&lt;\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)(\s*\/?&gt;)/g,
    (m, pi, open, name, attrs, close) => {
      if (pi) return `<span style="color:#64748b;font-style:italic">${m}</span>`;
      const a = (attrs as string).replace(/([\w:.-]+)=("[^"]*")/g, `<span style="color:#fb923c">$1</span>=<span style="color:#86efac">$2</span>`);
      return `<span style="color:#94a3b8">${open}</span><span style="color:#f472b6">${name}</span>${a}<span style="color:#94a3b8">${close}</span>`;
    }
  );
}

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export default function XmlToXsd() {
  const [input,       setInput]       = useState("");
  const [fileName,    setFileName]    = useState("");
  const [style,       setStyle]       = useState<Style>("nested");
  const [detectTypes, setDetectTypes] = useState(true);
  const [dragging,    setDragging]    = useState(false);
  const [copied,      setCopied]      = useState(false);
  const [readError,   setReadError]   = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const { result, error } = useMemo(() => {
    if (!input.trim()) return { result: null, error: "" };
    try { return { result: generateXsd(input, { style, detectTypes }), error: "" }; }
    catch (e) { return { result: null, error: e instanceof Error ? e.message : "Could not read XML." }; }
  }, [input, style, detectTypes]);

  const loadFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (!/\.xml$/i.test(f.name) && !/xml/.test(f.type)) {
      setReadError("Please choose an .xml file.");
      return;
    }
    setReadError("");
    setFileName(f.name);
    setInput(await f.text());
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragging(false);
    loadFile(e.dataTransfer.files);
  };

  const download = () => {
    if (!result) return;
    const blob = new Blob([result.xsd], { type: "application/xml" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(fileName || "schema.xml").replace(/\.[^.]+$/, "")}.xsd`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const copy = async () => {
    if (!result) return;
    try { await navigator.clipboard.writeText(result.xsd); } catch { /**/ }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  const accent = "#0891b2";
  const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: "rgba(15,10,30,.45)", textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 };
  const chip = (active: boolean): React.CSSProperties => ({
    padding: "7px 16px", borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: "pointer",
    border: active ? `2px solid ${accent}` : "2px solid rgba(15,10,30,.1)",
    background: active ? `${accent}14` : "#fff",
    color: active ? accent : "rgba(15,10,30,.55)",
    transition: "all .15s",
  });
  const smallBtn: React.CSSProperties = {
    padding: "6px 12px", borderRadius: 9, fontWeight: 700, fontSize: 12, cursor: "pointer",
    background: "rgba(124,58,237,.06)", color: "#7c3aed", border: "1px solid rgba(124,58,237,.2)",
  };

  return (
    <div style={{ background: "#ffffff" }} className="min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-10">

        {/* header */}
        <div style={{ marginBottom: 28 }}>
          <Link href="/" style={{ fontSize: 13, color: "#7c3aed", fontWeight: 600, textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5, marginBottom: 16 }}>
            ← Back to iNeedTools
          </Link>
          <h1 style={{ fontSize: 30, fontWeight: 900, color: "#0f0a1e", margin: 0, letterSpacing: -0.5 }}>
            XML to XSD Generator
          </h1>
          <p style={{ fontSize: 15, color: "rgba(15,10,30,0.55)", marginTop: 6 }}>
            Upload an XML file and get an XSD schema inferred from it — data types, required attributes and repeating elements included. Download it as .xsd.
          </p>
        </div>

        {/* options */}
        <div style={{
          display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start",
          marginBottom: 20, padding: "18px 22px",
          borderRadius: 18, background: "linear-gradient(135deg,#ecfeff,#f0f4ff)",
          border: "1px solid rgba(8,145,178,.15)",
          boxShadow: "0 4px 24px rgba(8,145,178,.07)",
        }}>
          <div>
            <div style={label}>Schema Style</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => setStyle("nested")} style={chip(style === "nested")} title="Russian-doll: types are declared inline inside each element">
                Nested
              </button>
              <button onClick={() => setStyle("named")} style={chip(style === "named")} title="Every complex element gets a reusable named xs:complexType">
                Named Types
              </button>
            </div>
          </div>
          <div>
            <div style={label}>Data Types</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => setDetectTypes(true)} style={chip(detectTypes)}>Detect</button>
              <button onClick={() => setDetectTypes(false)} style={chip(!detectTypes)}>All xs:string</button>
            </div>
          </div>
          {result && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignSelf: "flex-end", marginLeft: "auto" }}>
              {[
                { l: "elements",   v: result.elements   },
                { l: "attributes", v: result.attributes },
                { l: "depth",      v: result.depth      },
                ...(style === "named" ? [{ l: "named types", v: result.types }] : []),
              ].map(s => (
                <span key={s.l} style={{ fontSize: 11, fontWeight: 700, padding: "5px 11px", borderRadius: 7, background: "rgba(8,145,178,.08)", border: "1px solid rgba(8,145,178,.15)", color: accent }}>
                  {s.v} {s.l}
                </span>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(340px,1fr))", gap: 20 }}>

          {/* input */}
          <div style={{ minWidth: 0 }}>
            <div
              onDrop={onDrop}
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onClick={() => inputRef.current?.click()}
              style={{
                border: `2px dashed ${dragging ? accent : "rgba(124,58,237,.28)"}`,
                borderRadius: 18, padding: "24px 20px", textAlign: "center",
                cursor: "pointer", transition: "all .2s",
                background: dragging ? `${accent}0a` : "rgba(124,58,237,.025)",
                marginBottom: 12,
              }}
            >
              <div style={{ fontSize: 30, marginBottom: 6 }}>📄</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#0f0a1e", marginBottom: 3 }}>
                {fileName ? fileName : "Drop an XML file here or click to browse"}
              </div>
              <div style={{ fontSize: 12, color: "rgba(15,10,30,.45)" }}>
                {fileName ? `${fmtBytes(input.length)} · click to choose another` : "or paste XML below — the file never leaves your device"}
              </div>
              {readError && <div style={{ fontSize: 12, color: "#e11d48", marginTop: 8, fontWeight: 600 }}>{readError}</div>}
              <input
                ref={inputRef}
                type="file"
                accept=".xml,text/xml,application/xml"
                style={{ display: "none" }}
                onChange={e => { loadFile(e.target.files); e.target.value = ""; }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <span style={{ ...label, marginBottom: 0 }}>Input XML</span>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => { setInput(SAMPLE_XML); setFileName(""); setReadError(""); }} style={smallBtn}>Sample</button>
                {input && (
                  <button onClick={() => { setInput(""); setFileName(""); setReadError(""); }} style={{ ...smallBtn, background: "rgba(225,29,72,.06)", color: "#e11d48", border: "1px solid rgba(225,29,72,.15)" }}>
                    Clear
                  </button>
                )}
              </div>
            </div>
            <textarea
              className="field field-mono"
              value={input}
              onChange={e => { setInput(e.target.value); setFileName(""); }}
              placeholder={"<?xml version=\"1.0\"?>\n<orders>\n  <order id=\"1\">\n    <item>Widget</item>\n  </order>\n</orders>"}
              spellCheck={false}
              style={{ borderRadius: 14, fontSize: 12.5, width: "100%", height: 460, resize: "vertical", boxSizing: "border-box" }}
            />
            {error && (
              <div style={{ marginTop: 10, padding: "9px 14px", borderRadius: 10, background: "rgba(225,29,72,.06)", border: "1px solid rgba(225,29,72,.18)", fontSize: 12, color: "#e11d48", fontFamily: "monospace", lineHeight: 1.5 }}>
                ✕ Invalid XML — {error}
              </div>
            )}
          </div>

          {/* output */}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8, flexWrap: "wrap" }}>
              <span style={{ ...label, marginBottom: 0 }}>
                Generated XSD{result?.namespace && <span style={{ textTransform: "none", letterSpacing: 0 }}> · ns {result.namespace}</span>}
              </span>
              {result && (
                <div style={{ display: "flex", gap: 6 }}>
                  <button onClick={copy} style={{ ...smallBtn, color: copied ? "#059669" : "#7c3aed", background: copied ? "rgba(5,150,105,.07)" : "rgba(124,58,237,.06)", border: `1px solid ${copied ? "rgba(5,150,105,.2)" : "rgba(124,58,237,.2)"}` }}>
                    {copied ? "✓ Copied!" : "Copy"}
                  </button>
                  <button
                    onClick={download}
                    style={{ padding: "6px 14px", borderRadius: 9, fontWeight: 700, fontSize: 12, cursor: "pointer", background: "#059669", color: "#fff", border: "none", boxShadow: "0 4px 14px rgba(5,150,105,.3)" }}
                  >
                    ↓ Download .xsd
                  </button>
                </div>
              )}
            </div>
            <div
              style={{ background: "#0f172a", borderRadius: 16, padding: "20px 24px", height: 560, overflow: "auto", lineHeight: 1.8, fontSize: 12.5, fontFamily: "monospace", whiteSpace: "pre", color: "#e2e8f0", boxSizing: "border-box" }}
              dangerouslySetInnerHTML={{ __html: result ? highlightXml(result.xsd) : '<span style="color:rgba(226,232,240,0.3)">&lt;!-- Upload or paste XML to generate its schema --&gt;</span>' }}
            />
          </div>
        </div>

        {/* info cards */}
        <div style={{ marginTop: 40, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 14 }}>
          {[
            { title: "Data types",  icon: "🔢", desc: "Values are checked across every occurrence: boolean, integer, decimal, date, dateTime, time or string.", color: "#0891b2" },
            { title: "Occurrence",  icon: "🔁", desc: "Elements missing from some parents get minOccurs=\"0\"; repeated ones get maxOccurs=\"unbounded\".", color: "#7c3aed" },
            { title: "Attributes",  icon: "🏷️", desc: "Attributes present on every instance are marked use=\"required\", others stay optional.", color: "#d97706" },
            { title: "Review it",   icon: "🔍", desc: "A schema inferred from one sample can only describe that sample — tighten types and limits before production use.", color: "#059669" },
          ].map(c => (
            <div key={c.title} style={{ padding: "14px 16px", borderRadius: 14, background: "#fff", border: "1px solid rgba(15,10,30,.08)", boxShadow: "0 2px 8px rgba(15,10,30,.04)" }}>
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
          <span style={{ fontSize: 12, color: "rgba(15,10,30,.3)" }}>© 2026 iNeedTools · XML to XSD Generator</span>
        </div>

      </main>
    </div>
  );
}
