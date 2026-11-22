"use client";

import { useState, useMemo, useCallback, Fragment, useRef, useEffect } from "react";
import Link from "next/link";
import Navbar from "../components/Navbar";

type ViewMode = "grid" | "format" | "minify" | "validate";
type DataFormat = "json" | "xml";

const SAMPLE_ARRAY = `[
  { "id": 1, "name": "Alice Johnson", "role": "Engineer",  "salary": 95000, "active": true,  "dept": "Engineering", "address": { "city": "New York", "zip": "10001" }, "skills": ["React","Node","SQL"] },
  { "id": 2, "name": "Bob Smith",     "role": "Designer",  "salary": 78000, "active": true,  "dept": "Design",      "address": { "city": "Austin",   "zip": "78701" }, "skills": ["Figma","CSS"]       },
  { "id": 3, "name": "Carol White",   "role": "Manager",   "salary": 120000,"active": false, "dept": "Engineering", "address": { "city": "Seattle",  "zip": "98101" }, "skills": ["Leadership","SQL"]  }
]`;

const SAMPLE_NESTED = `{
  "id": 101,
  "status": "active",
  "user_profile": {
    "first_name": "Alex",
    "last_name": "Smith",
    "contact": {
      "email": "alex@example.com",
      "phone": "555-0199"
    }
  },
  "preferences": [
    { "type": "notification", "enabled": true },
    { "type": "dark_mode",    "enabled": false }
  ]
}`;

const SAMPLE_XML_ARRAY = `<?xml version="1.0" encoding="UTF-8"?>
<employees>
  <employee id="1">
    <name>Alice Johnson</name>
    <role>Engineer</role>
    <salary>95000</salary>
    <active>true</active>
    <dept>Engineering</dept>
    <address><city>New York</city><zip>10001</zip></address>
  </employee>
  <employee id="2">
    <name>Bob Smith</name>
    <role>Designer</role>
    <salary>78000</salary>
    <active>true</active>
    <dept>Design</dept>
    <address><city>Austin</city><zip>78701</zip></address>
  </employee>
  <employee id="3">
    <name>Carol White</name>
    <role>Manager</role>
    <salary>120000</salary>
    <active>false</active>
    <dept>Engineering</dept>
    <address><city>Seattle</city><zip>98101</zip></address>
  </employee>
</employees>`;

const SAMPLE_XML_NESTED = `<?xml version="1.0" encoding="UTF-8"?>
<account id="101" status="active">
  <!-- primary profile -->
  <user_profile>
    <first_name>Alex</first_name>
    <last_name>Smith</last_name>
    <contact>
      <email>alex@example.com</email>
      <phone>555-0199</phone>
    </contact>
  </user_profile>
  <preferences>
    <preference type="notification" enabled="true"/>
    <preference type="dark_mode" enabled="false"/>
  </preferences>
</account>`;

const SAMPLES: Record<DataFormat, { array: string; object: string }> = {
  json: { array: SAMPLE_ARRAY,     object: SAMPLE_NESTED     },
  xml:  { array: SAMPLE_XML_ARRAY, object: SAMPLE_XML_NESTED },
};

/* ── helpers ─────────────────────────────────────────── */
function escHtml(s: string) {
  return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
function highlight(json: string) {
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
function countKeys(o: unknown): number {
  if (typeof o !== "object" || o === null) return 0;
  return Object.keys(o as object).length + Object.values(o as object).reduce<number>((s,v) => s + countKeys(v), 0);
}
function countDepth(o: unknown, d = 0): number {
  if (typeof o !== "object" || o === null) return d;
  const vals = Object.values(o as object);
  return vals.length ? Math.max(...vals.map(v => countDepth(v, d + 1))) : d;
}

const isArrOfObj = (v: unknown): v is Record<string,unknown>[] =>
  Array.isArray(v) && v.length > 0 &&
  typeof v[0] === "object" && v[0] !== null && !Array.isArray(v[0]);

/* coerce an edited string back to the original value's type */
function coerceValue(raw: string, original: unknown): unknown {
  if (typeof original === "number") { const n = Number(raw); return raw.trim() !== "" && !isNaN(n) ? n : original; }
  if (typeof original === "boolean") return raw === "true";
  if (original === null || original === undefined) return raw === "" ? original : raw;
  return raw;
}

/* ── Cell: renders a single primitive value ─────────── */
function Cell({ value }: { value: unknown }) {
  if (value === null || value === undefined)
    return <span style={{ color:"#94a3b8", fontStyle:"italic", fontSize:12 }}>null</span>;
  if (typeof value === "boolean")
    return <span style={{ background:"rgba(59,130,246,0.1)", color:"#2563eb", padding:"1px 7px", borderRadius:4, fontSize:12, fontWeight:700 }}>{String(value)}</span>;
  if (typeof value === "number")
    return <span style={{ background:"rgba(249,115,22,0.1)", color:"#ea580c", padding:"1px 7px", borderRadius:4, fontSize:12, fontWeight:700 }}>{String(value)}</span>;
  return <span style={{ color:"#0f0a1e", fontSize:13 }}>{String(value)}</span>;
}

/* ── sub-table for array-of-objects ─────────────────── */
function ArrOfObjTable({ arr, noMargin, onEdit }: { arr: Record<string,unknown>[]; noMargin?: boolean; onEdit?: (rowIdx: number, col: string, value: unknown) => void }) {
  const cols = Array.from(new Set(arr.flatMap(r => Object.keys(r))));
  const th: React.CSSProperties = { padding:"7px 14px", textAlign:"left", fontWeight:700, fontSize:10, letterSpacing:"0.07em", textTransform:"uppercase", color:"rgba(15,10,30,0.45)", borderBottom:"1px solid rgba(124,58,237,0.12)", whiteSpace:"nowrap" };
  return (
    <div style={{ margin: noMargin ? "0" : "6px 0 6px 28px", borderRadius:10, overflowX:"auto", border:"1px solid rgba(124,58,237,0.18)" }}>
      <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
        <thead>
          <tr style={{ background:"rgba(124,58,237,0.07)" }}>
            <th style={th}>#</th>
            {cols.map(c => <th key={c} style={th}>{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {arr.map((row, i) => (
            <tr key={i} style={{ borderBottom:"1px solid rgba(0,0,0,0.04)", background: i%2===0?"#fff":"rgba(124,58,237,0.03)" }}>
              <td style={{ padding:"7px 14px", color:"rgba(15,10,30,0.3)", fontWeight:700 }}>{i+1}</td>
              {cols.map(c => (
                <td key={c} style={{ padding:"7px 14px" }}>
                  {onEdit ? (
                    <EditableCell value={row[c]} onCommit={v => onEdit(i, c, v)} />
                  ) : (
                    <ExpandableCell value={row[c]} />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {onEdit && (
        <div style={{ padding:"6px 14px", borderTop:"1px solid rgba(124,58,237,0.08)", fontSize:10.5, color:"rgba(15,10,30,0.35)", fontWeight:600 }}>
          double-click a cell to edit · click <strong style={{ color:"#7c3aed" }}>+</strong> chips to expand nested values
        </div>
      )}
    </div>
  );
}

/* can this value be opened with a + chip? (non-empty object/array that isn't a plain list of primitives) */
function isExpandable(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return value.length > 0 && !value.every(v => typeof v !== "object" || v === null);
  return Object.keys(value).length > 0;
}

/* ── NestedContent: what an opened chip shows ──────── */
function NestedContent({ value, onChange }: { value: unknown; onChange?: (v: unknown) => void }) {
  const valIsArr = Array.isArray(value);
  if (isArrOfObj(value)) return (
    <ArrOfObjTable
      arr={value as Record<string,unknown>[]}
      noMargin
      onEdit={onChange ? (rowIdx, col, v) => {
        onChange((value as Record<string,unknown>[]).map((r, i) => i === rowIdx ? { ...r, [col]: v } : r));
      } : undefined}
    />
  );
  if (valIsArr) return (
    <div style={{ fontFamily:"monospace", fontSize:12, background:"rgba(0,0,0,0.03)", borderRadius:8, padding:"8px 12px", border:"1px solid rgba(0,0,0,0.06)" }}>
      {(value as unknown[]).map((item, idx) => (
        <div key={idx} style={{ padding:"3px 0", borderBottom: idx < (value as unknown[]).length - 1 ? "1px solid rgba(0,0,0,0.04)" : "none" }}>
          <span style={{ color:"rgba(15,10,30,0.3)", marginRight:6 }}>{idx + 1}.</span>
          <span style={{ color: typeof item === "object" ? "#7c3aed" : "#0f0a1e" }}>
            {typeof item === "object" ? JSON.stringify(item) : String(item ?? "null")}
          </span>
        </div>
      ))}
    </div>
  );
  return (
    <TreeExplorer
      compact
      data={value}
      onEdit={onChange ? (path, v) => onChange(setAtPath(value, path, v)) : undefined}
    />
  );
}

/* ── ExpandableCell: cell that can expand nested data — edits bubble up via onChange.
   With `onToggle` the open state is controlled by the parent, which renders the content itself
   (the main grid shows it in a full-width row so the other columns never get pushed away). ── */
function ExpandableCell({ value, onChange, open, onToggle }: { value: unknown; onChange?: (v: unknown) => void; open?: boolean; onToggle?: () => void }) {
  const [localOpen, setLocalOpen] = useState(false);
  const controlled = onToggle !== undefined;
  const expanded = controlled ? !!open : localOpen;

  /* primitives — plain render */
  if (typeof value !== "object" || value === null) return <Cell value={value} />;

  const valIsArr = Array.isArray(value);

  /* empty */
  if (valIsArr && (value as unknown[]).length === 0)
    return <span style={{ color:"#94a3b8", fontSize:12 }}>[ ]</span>;
  if (!valIsArr && Object.keys(value as object).length === 0)
    return <span style={{ color:"#94a3b8", fontSize:12 }}>{"{}"}</span>;

  /* plain array of primitives — editable inline as a comma-separated list, no expand needed */
  if (!isExpandable(value))
    return <EditablePrimitiveArrayCell value={value as unknown[]} onChange={onChange} />;

  const size = valIsArr ? (value as unknown[]).length : Object.keys(value as object).length;
  const label = valIsArr
    ? `[ ${size} item${size !== 1 ? "s" : ""} ]`
    : `{ ${size} key${size !== 1 ? "s" : ""} }`;

  return (
    <div>
      {/* clickable chip — the + / − is part of the chip */}
      <button
        onClick={() => controlled ? onToggle!() : setLocalOpen(e => !e)}
        style={{
          display:"inline-flex", alignItems:"center", gap:5,
          fontSize:11, fontWeight:700, cursor:"pointer",
          background: expanded ? "rgba(124,58,237,0.18)" : "rgba(124,58,237,0.08)",
          color:"#7c3aed", border:"1px solid rgba(124,58,237,0.28)",
          borderRadius:6, padding:"3px 9px", lineHeight:1.4, whiteSpace:"nowrap",
        }}
      >
        <span style={{ fontWeight:900, fontSize:13, lineHeight:1 }}>{expanded ? "−" : "+"}</span>
        {label}
      </button>

      {/* uncontrolled: expanded content inline below the chip */}
      {!controlled && expanded && (
        <div style={{ marginTop:8 }}>
          <NestedContent value={value} onChange={onChange} />
        </div>
      )}
    </div>
  );
}

/* ── EditablePrimitiveArrayCell: array of strings/numbers/bools, edited as a comma-separated list ── */
function EditablePrimitiveArrayCell({ value, onChange }: { value: unknown[]; onChange?: (v: unknown[]) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) { inputRef.current?.focus(); inputRef.current?.select(); }
  }, [editing]);

  const display = value.map(v => String(v ?? "null")).join(", ");
  if (!onChange) return <span style={{ color:"#0891b2", fontSize:12 }}>{display}</span>;

  const startEdit = () => { setDraft(value.map(v => String(v ?? "")).join(", ")); setEditing(true); };
  const commit = () => {
    setEditing(false);
    const allNumbers = value.length > 0 && value.every(v => typeof v === "number");
    const parts = draft.split(",").map(s => s.trim()).filter(s => s !== "");
    onChange(allNumbers ? parts.map(Number) : parts);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") setEditing(false);
        }}
        placeholder="comma-separated values"
        style={{ width:"100%", minWidth:200, boxSizing:"border-box", fontSize:12, fontFamily:"inherit", padding:"4px 7px", borderRadius:6, border:"1px solid #7c3aed", outline:"none", background:"#fff", color:"#0f0a1e" }}
      />
    );
  }

  return (
    <span onDoubleClick={startEdit} title="Double-click to edit (comma-separated)" style={{ color:"#0891b2", fontSize:12, cursor:"text" }}>
      {display}
    </span>
  );
}

/* ── EditableCell: primitive cell that turns into an input on double-click ── */
function EditableCell({ value, onCommit, open, onToggle }: { value: unknown; onCommit: (v: unknown) => void; open?: boolean; onToggle?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) { inputRef.current?.focus(); inputRef.current?.select(); }
  }, [editing]);

  if (typeof value === "object" && value !== null) return <ExpandableCell value={value} onChange={onCommit} open={open} onToggle={onToggle} />;

  const startEdit = () => { setDraft(value === null || value === undefined ? "" : String(value)); setEditing(true); };
  const commit = () => { setEditing(false); onCommit(coerceValue(draft, value)); };

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          if (e.key === "Escape") setEditing(false);
        }}
        style={{ width:"100%", minWidth:200, boxSizing:"border-box", fontSize:13, fontFamily:"inherit", padding:"5px 8px", borderRadius:6, border:"1px solid #7c3aed", outline:"none", background:"#fff", color:"#0f0a1e" }}
      />
    );
  }

  return (
    <div onDoubleClick={startEdit} title="Double-click to edit" style={{ cursor:"text" }}>
      <Cell value={value} />
    </div>
  );
}

/* ── CSV download (Excel-openable, UTF-8 BOM) ───────── */
function downloadCsv(header: string[], body: unknown[][], filename: string) {
  const escapeCsv = (v: unknown) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + [header, ...body].map(line => line.map(escapeCsv).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ── tree helpers ───────────────────────────────────── */
type TreeCol = "value" | "type" | "path";
const TREE_COLS: { key: TreeCol; label: string }[] = [
  { key:"value", label:"Value" }, { key:"type", label:"Type" }, { key:"path", label:"Path" },
];
type TreeSort = { col: "key" | TreeCol; dir: "asc" | "desc" } | null;

const isObjVal = (v: unknown): v is object => typeof v === "object" && v !== null;
const typeOfVal = (v: unknown) => v === null || v === undefined ? "null" : Array.isArray(v) ? "array" : typeof v;

function treeEntries(data: unknown): [string, unknown][] {
  if (!isObjVal(data)) return [];
  return Array.isArray(data)
    ? data.map((v, i) => [String(i + 1), v] as [string, unknown])
    : Object.entries(data as Record<string, unknown>);
}

function sortEntries(entries: [string, unknown][], path: string, sort: TreeSort): [string, unknown][] {
  if (!sort) return entries;
  const val = ([k, v]: [string, unknown]): unknown =>
    sort.col === "key" ? k
    : sort.col === "type" ? typeOfVal(v)
    : sort.col === "path" ? (path ? `${path}.${k}` : k)
    : isObjVal(v) ? "" : v;
  return [...entries].sort((a, b) => {
    const av = val(a) ?? "", bv = val(b) ?? "";
    const an = Number(av), bn = Number(bv);
    const cmp = av !== "" && bv !== "" && !isNaN(an) && !isNaN(bn) ? an - bn : String(av).localeCompare(String(bv));
    return sort.dir === "asc" ? cmp : -cmp;
  });
}

/* every distinct key name in the document (array indexes excluded), in first-seen order */
function collectKeys(data: unknown, limit = 300): string[] {
  const seen = new Set<string>();
  const walk = (node: unknown) => {
    if (!isObjVal(node) || seen.size >= limit) return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    for (const [k, v] of Object.entries(node)) { seen.add(k); walk(v); }
  };
  walk(data);
  return Array.from(seen);
}

/* search: which paths to show (matches, their ancestors, and everything under a matching key)
   and which to force open (ancestors of a real match) */
function searchTree(data: unknown, q: string, hiddenKeys: Set<string>): { show: Set<string>; open: Set<string> } {
  const show = new Set<string>(), open = new Set<string>();
  const walk = (node: unknown, path: string, inherited: boolean): boolean => {
    let real = false;
    for (const [k, v] of treeEntries(node)) {
      if (!Array.isArray(node) && hiddenKeys.has(k)) continue;
      const fp = path ? `${path}.${k}` : k;
      const own = k.toLowerCase().includes(q) || (!isObjVal(v) && String(v ?? "null").toLowerCase().includes(q));
      const below = isObjVal(v) ? walk(v, fp, inherited || own) : false;
      if (inherited || own || below) show.add(fp);
      if (below) open.add(fp);
      if (own || below) real = true;
    }
    return real;
  };
  walk(data, "", false);
  return { show, open };
}

/* every leaf (and empty object/array) as a row — used for Excel export */
function flattenTree(data: unknown, show: Set<string> | null, sort: TreeSort, hiddenKeys: Set<string>) {
  const out: { path: string; key: string; value: unknown; type: string }[] = [];
  const walk = (node: unknown, path: string) => {
    for (const [k, v] of sortEntries(treeEntries(node), path, sort)) {
      if (!Array.isArray(node) && hiddenKeys.has(k)) continue;
      const fp = path ? `${path}.${k}` : k;
      if (show && !show.has(fp)) continue;
      if (isObjVal(v) && treeEntries(v).length) walk(v, fp);
      else out.push({ path: fp, key: k, value: v, type: typeOfVal(v) });
    }
  };
  walk(data, "");
  return out;
}

/* ── TreeBody: recursive rows ───────────────────────── */
interface TreeCtx { show: Set<string> | null; open: Set<string> | null; cols: Set<TreeCol>; sort: TreeSort; hiddenKeys: Set<string> }
const COMPACT_CTX: TreeCtx = { show: null, open: null, cols: new Set<TreeCol>(["value"]), sort: null, hiddenKeys: new Set() };

interface TBProps {
  data: unknown; path: string; depth: number;
  expanded: Set<string>; toggle: (p: string) => void;
  onEdit?: (path: string, value: unknown) => void;
  compact?: boolean;
  ctx: TreeCtx;
}
function TreeBody({ data, path, depth, expanded, toggle, onEdit, compact, ctx }: TBProps) {
  if (!isObjVal(data)) return null;
  const entries = sortEntries(treeEntries(data), path, ctx.sort);
  const span = 1 + ctx.cols.size;

  return (
    <>
      {entries.map(([key, val], idx) => {
        const fp = path ? `${path}.${key}` : key;
        if (!Array.isArray(data) && ctx.hiddenKeys.has(key)) return null;
        if (ctx.show && !ctx.show.has(fp)) return null;
        const isObj = isObjVal(val);
        /* a node opened by the search can still be collapsed by clicking it */
        const isExp = ctx.open?.has(fp) ? !expanded.has(fp) : expanded.has(fp);
        const isArrVal = Array.isArray(val);
        const isAOO = isArrVal && isArrOfObj(val);
        const size = isObj ? (isArrVal ? (val as unknown[]).length : Object.keys(val as object).length) : 0;
        const bg = idx%2===0 ? "#ffffff" : "rgba(124,58,237,0.016)";
        const cellPad = compact ? "5px 10px" : "9px 14px";
        const vAlign = compact ? "top" : "middle";
        return (
          <Fragment key={fp}>
            <tr style={{ borderBottom:"1px solid rgba(0,0,0,0.04)", background:bg }}>
              <td style={compact
                ? { padding:`5px 10px 5px ${8 + depth*16}px`, verticalAlign:"top", whiteSpace:"nowrap", width:"1%" }
                : { padding:"9px 14px 9px " + (14 + depth*22) + "px", verticalAlign:"middle", minWidth:160 }}>
                <div style={{ display:"flex", alignItems:"center", gap:7 }}>
                  {isObj ? (
                    <button onClick={() => toggle(fp)} style={{ fontSize:11, fontWeight:900, width:20, height:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, borderRadius:4, border:"1px solid rgba(124,58,237,0.28)", background:isExp?"rgba(124,58,237,0.18)":"rgba(124,58,237,0.07)", color:"#7c3aed", cursor:"pointer", lineHeight:1 }}>
                      {isExp ? "−" : "+"}
                    </button>
                  ) : <span style={{ width:20, flexShrink:0 }} />}
                  <span style={{ fontFamily:"monospace", fontSize:12, fontWeight:depth===0?700:500, color:depth===0?"#5b21b6":"rgba(15,10,30,0.65)" }}>
                    {key}
                  </span>
                </div>
              </td>
              {ctx.cols.has("value") && (
                <td style={{ padding:cellPad, verticalAlign:vAlign }}>
                  {isObj ? (
                    <span style={{ fontSize:11, color:"rgba(15,10,30,0.38)", fontFamily:"monospace" }}>
                      {isArrVal ? `[ ${size} item${size!==1?"s":""} ]` : `{ ${size} key${size!==1?"s":""} }`}
                    </span>
                  ) : onEdit ? (
                    <EditableCell value={val} onCommit={v => onEdit(fp, v)} />
                  ) : <Cell value={val} />}
                </td>
              )}
              {ctx.cols.has("type") && (
                <td style={{ padding:cellPad, verticalAlign:vAlign, whiteSpace:"nowrap" }}>
                  <span style={{ fontSize:10.5, fontWeight:700, fontFamily:"monospace", padding:"1px 7px", borderRadius:4, background:"rgba(15,10,30,0.05)", color:"rgba(15,10,30,0.55)" }}>{typeOfVal(val)}</span>
                </td>
              )}
              {ctx.cols.has("path") && (
                <td style={{ padding:cellPad, verticalAlign:vAlign, fontFamily:"monospace", fontSize:11, color:"rgba(15,10,30,0.45)", whiteSpace:"nowrap" }}>{fp}</td>
              )}
            </tr>
            {isExp && isObj && (
              isAOO ? (
                <tr style={{ background:"rgba(124,58,237,0.015)" }}>
                  <td colSpan={span} style={{ padding:0, paddingLeft:(depth+1)*(compact ? 16 : 22) }}>
                    {/* width:0 + minWidth:100% → a wide nested table scrolls on its own instead of
                        stretching the tree and pushing the Value column of every other row off-screen */}
                    <div style={{ width:0, minWidth:"100%", overflowX:"auto" }}>
                      <ArrOfObjTable
                        arr={val as Record<string,unknown>[]}
                        onEdit={onEdit ? (rowIdx, col, v) => onEdit(`${fp}.${rowIdx + 1}.${col}`, v) : undefined}
                      />
                    </div>
                  </td>
                </tr>
              ) : (
                <TreeBody data={val} path={fp} depth={depth+1} expanded={expanded} toggle={toggle} onEdit={onEdit} compact={compact} ctx={ctx} />
              )
            )}
          </Fragment>
        );
      })}
    </>
  );
}

/* ── useFitHeight: element fills the window from where it starts down to the bottom edge;
   content taller than that scrolls inside it ── */
function useFitHeight(min = 360) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [h, setH] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!el) return;
    const calc = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      setH(Math.max(min, Math.floor(window.innerHeight - top - 16)));
    };
    const raf = requestAnimationFrame(calc);
    window.addEventListener("resize", calc);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", calc); };
  }, [el, min]);
  return [setEl, h] as const;
}

/* ── TreeExplorer: full wrapper ─────────────────────── */
function TreeExplorer({ data, onEdit, compact, exportName = "tree-export.csv" }: { data: unknown; onEdit?: (path: string, value: unknown) => void; compact?: boolean; exportName?: string }) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filter, setFilter]     = useState("");
  const [hidden, setHidden]     = useState<Set<TreeCol>>(new Set(["type", "path"]));
  const [sort, setSort]         = useState<TreeSort>(null);
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [fitRef, fitH] = useFitHeight();

  const toggle = useCallback((p: string) => {
    setExpanded(prev => { const n = new Set(prev); n.has(p) ? n.delete(p) : n.add(p); return n; });
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [menuOpen]);

  const q = filter.trim().toLowerCase();
  const allKeys = useMemo(() => (compact ? [] : collectKeys(data)), [data, compact]);
  const search = useMemo(() => (q && !compact ? searchTree(data, q, hiddenKeys) : null), [data, q, compact, hiddenKeys]);
  const visibleCols = TREE_COLS.filter(c => !hidden.has(c.key));
  const ctx = useMemo<TreeCtx>(() => compact ? COMPACT_CTX : {
    show: search?.show ?? null, open: search?.open ?? null,
    cols: new Set(TREE_COLS.map(c => c.key).filter(k => !hidden.has(k))), sort, hiddenKeys,
  }, [compact, search, hidden, sort, hiddenKeys]);

  /* compact: used inside a grid cell — no own scroll box, no sticky header, no wide key column,
     so the nested values stay visible next to the parent row instead of being pushed out of view */
  if (compact) return (
    <div style={{ borderRadius:8, border:"1px solid rgba(124,58,237,0.18)", background:"#fff" }}>
      <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
        <tbody>
          <TreeBody data={data} path="" depth={0} expanded={expanded} toggle={toggle} onEdit={onEdit} compact ctx={ctx} />
        </tbody>
      </table>
    </div>
  );

  const total = countKeys(data);
  const shown = search ? search.show.size : total;
  const handleSort = (col: "key" | TreeCol) => setSort(s =>
    !s || s.col !== col ? { col, dir:"asc" } : s.dir === "asc" ? { col, dir:"desc" } : null);
  const toggleCol = (c: TreeCol) => setHidden(prev => { const n = new Set(prev); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  const toggleKey = (k: string) => setHiddenKeys(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const visibleKeyCount = allKeys.filter(k => !hiddenKeys.has(k)).length;
  /* typing a new search resets manual open/close so the matches start fully revealed */
  const changeFilter = (v: string) => { setFilter(v); setExpanded(new Set()); };
  const exportCsv = () => {
    const leaves = flattenTree(data, search?.show ?? null, sort, hiddenKeys);
    const header = ["Key", ...visibleCols.map(c => c.label)];
    downloadCsv(header, leaves.map(l => [l.key, ...visibleCols.map(c => c.key === "value" ? l.value : c.key === "type" ? l.type : l.path)]), exportName);
  };

  const thS: React.CSSProperties = { padding:"11px 16px", textAlign:"left", fontWeight:700, fontSize:11, letterSpacing:"0.07em", textTransform:"uppercase", color:"rgba(15,10,30,0.45)", borderBottom:"1px solid rgba(124,58,237,0.14)", whiteSpace:"nowrap", position:"sticky", top:0, zIndex:2, background:"rgba(248,245,255,0.98)", backdropFilter:"blur(6px)", cursor:"pointer", userSelect:"none" };
  const sortMark = (col: "key" | TreeCol) => sort?.col === col ? (sort.dir === "asc" ? "↑" : "↓") : <span style={{ opacity:0.25 }}>↕</span>;
  const headColor = (col: "key" | TreeCol) => sort?.col === col || col === "key" ? "#7c3aed" : "rgba(15,10,30,0.5)";

  return (
    <>
      {/* toolbar — same features as the grid */}
      <div style={{ display:"flex", gap:8, marginBottom:12, alignItems:"center", flexWrap:"wrap" }}>
        <input value={filter} onChange={e => changeFilter(e.target.value)} placeholder="Search keys & values…" style={{ flex:1, minWidth:180, padding:"9px 14px", borderRadius:10, border:"1px solid rgba(124,58,237,0.18)", fontSize:13, background:"#fafbff", color:"#0f0a1e", outline:"none" }} />
        {sort && (
          <span style={{ fontSize:12, fontWeight:600, padding:"7px 14px", borderRadius:9, background:"rgba(124,58,237,0.08)", border:"1px solid rgba(124,58,237,0.15)", color:"#7c3aed", display:"flex", alignItems:"center", gap:6 }}>
            Sort: {sort.col} {sort.dir==="asc"?"↑":"↓"}
            <button onClick={() => setSort(null)} style={{ background:"none", border:"none", cursor:"pointer", color:"#e11d48", fontWeight:900, fontSize:15, lineHeight:1 }}>×</button>
          </span>
        )}
        <button onClick={exportCsv} disabled={shown === 0} style={{ fontSize:12, fontWeight:700, padding:"8px 14px", borderRadius:9, cursor:shown===0?"not-allowed":"pointer", background:"rgba(5,150,105,0.08)", color:"#059669", border:"1px solid rgba(5,150,105,0.2)", opacity:shown===0?0.5:1, display:"flex", alignItems:"center", gap:6 }}>
          ⬇ Export to Excel
        </button>
        <div ref={menuRef} style={{ position:"relative" }}>
          <button onClick={() => setMenuOpen(o => !o)} style={{ fontSize:12, fontWeight:700, padding:"8px 14px", borderRadius:9, cursor:"pointer", background:menuOpen?"rgba(124,58,237,0.14)":"rgba(124,58,237,0.07)", color:"#7c3aed", border:"1px solid rgba(124,58,237,0.2)", display:"flex", alignItems:"center", gap:6 }}>
            ⚙ Columns ({visibleKeyCount}/{allKeys.length})
          </button>
          {menuOpen && (
            <div style={{ position:"absolute", top:"calc(100% + 6px)", right:0, zIndex:20, background:"#fff", border:"1px solid rgba(124,58,237,0.18)", borderRadius:12, boxShadow:"0 12px 32px rgba(15,10,30,0.16)", padding:10, minWidth:220, maxHeight:380, overflowY:"auto" }}>
              {/* the JSON's own keys — unticking hides that key (and what's under it) everywhere */}
              <div style={{ fontSize:10, fontWeight:800, letterSpacing:"0.07em", textTransform:"uppercase", color:"rgba(15,10,30,0.4)", margin:"2px 4px 6px" }}>Keys</div>
              <div style={{ display:"flex", gap:6, marginBottom:6 }}>
                <button onClick={() => setHiddenKeys(new Set())} style={{ flex:1, fontSize:11, fontWeight:700, padding:"5px 8px", borderRadius:6, cursor:"pointer", background:"rgba(5,150,105,0.08)", color:"#059669", border:"1px solid rgba(5,150,105,0.18)" }}>Show all</button>
                <button onClick={() => setHiddenKeys(new Set(allKeys))} style={{ flex:1, fontSize:11, fontWeight:700, padding:"5px 8px", borderRadius:6, cursor:"pointer", background:"rgba(225,29,72,0.06)", color:"#e11d48", border:"1px solid rgba(225,29,72,0.15)" }}>Hide all</button>
              </div>
              {allKeys.map(k => (
                <label key={k} style={{ display:"flex", alignItems:"center", gap:8, padding:"4px 4px", fontSize:12.5, color:"#0f0a1e", cursor:"pointer", fontFamily:"monospace" }}>
                  <input type="checkbox" checked={!hiddenKeys.has(k)} onChange={() => toggleKey(k)} />
                  {k}
                </label>
              ))}
              {/* extra info columns of the tree table */}
              <div style={{ fontSize:10, fontWeight:800, letterSpacing:"0.07em", textTransform:"uppercase", color:"rgba(15,10,30,0.4)", margin:"10px 4px 4px", paddingTop:8, borderTop:"1px solid rgba(124,58,237,0.1)" }}>Display</div>
              {TREE_COLS.map(c => (
                <label key={c.key} style={{ display:"flex", alignItems:"center", gap:8, padding:"4px 4px", fontSize:12.5, color:"#0f0a1e", cursor:"pointer" }}>
                  <input type="checkbox" checked={!hidden.has(c.key)} onChange={() => toggleCol(c.key)} />
                  {c.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      <div ref={fitRef} style={{ overflow:"auto", display:"flex", flexDirection:"column", height: fitH ?? "72vh", borderRadius:16, border:"1px solid rgba(124,58,237,0.14)" }}>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
          <thead>
            <tr>
              <th onClick={() => handleSort("key")} style={{ ...thS, color:headColor("key"), minWidth:180 }}>Key {sortMark("key")}</th>
              {visibleCols.map(c => (
                <th key={c.key} onClick={() => handleSort(c.key)} style={{ ...thS, color:headColor(c.key) }}>{c.label} {sortMark(c.key)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <TreeBody data={data} path="" depth={0} expanded={expanded} toggle={toggle} onEdit={onEdit} ctx={ctx} />
            {shown === 0 && (
              <tr><td colSpan={1 + visibleCols.length} style={{ padding:"40px", textAlign:"center", color:"rgba(15,10,30,0.3)", fontSize:14 }}>Nothing matches “{filter}”</td></tr>
            )}
          </tbody>
        </table>
        <div style={{ marginTop:"auto", padding:"8px 16px", borderTop:"1px solid rgba(124,58,237,0.08)", fontSize:11, color:"rgba(15,10,30,0.35)", fontWeight:600 }}>
          {search ? `${shown} of ${total} entries match` : `${total} entries`} · {visibleKeyCount}/{allKeys.length} keys shown · double-click a value to edit · click <strong style={{ color:"#7c3aed" }}>+</strong> to expand · click a header to sort
        </div>
      </div>
    </>
  );
}

/* read a value at a dot-path (array segments are 1-based) */
function getAtPath(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const key of path.split(".")) {
    if (!isObjVal(cur)) return undefined;
    cur = Array.isArray(cur) ? cur[Number(key) - 1] : (cur as Record<string, unknown>)[key];
  }
  return cur;
}

/* set a value at a dot-path (array segments are 1-based) inside a cloned copy of root */
function setAtPath(root: unknown, path: string, value: unknown): unknown {
  const clone = JSON.parse(JSON.stringify(root));
  const parts = path.split(".");
  let cur: any = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    cur = Array.isArray(cur) ? cur[Number(key) - 1] : cur[key];
  }
  const last = parts[parts.length - 1];
  if (Array.isArray(cur)) cur[Number(last) - 1] = value;
  else cur[last] = value;
  return clone;
}

/* ── XML support ─────────────────────────────────────────
   XML is mapped onto the same value shape the JSON views use:
   attributes → "@name" keys, mixed text → "#text", repeated tags → arrays,
   and a root made only of repeated records → a root array (grid view). */
interface XmlMeta { rootTag: string; itemTag?: string; decl?: string }
const DEFAULT_XML_META: XmlMeta = { rootTag: "root", itemTag: "item", decl: '<?xml version="1.0" encoding="UTF-8"?>' };

function highlightXml(xml: string) {
  return escHtml(xml).replace(
    /(&lt;!--[\s\S]*?--&gt;)|(&lt;\?[\s\S]*?\?&gt;)|(&lt;!\[CDATA\[[\s\S]*?\]\]&gt;)|(&lt;\/?)([\w:.-]+)((?:\s+[\w:.-]+="[^"]*")*)(\s*\/?&gt;)/g,
    (m, comment, pi, cdata, open, name, attrs, close) => {
      if (comment || pi) return `<span style="color:#64748b;font-style:italic">${m}</span>`;
      if (cdata) return `<span style="color:#86efac">${m}</span>`;
      const a = (attrs as string).replace(/([\w:.-]+)=("[^"]*")/g, `<span style="color:#fb923c">$1</span>=<span style="color:#86efac">$2</span>`);
      return `<span style="color:#94a3b8">${open}</span><span style="color:#f472b6">${name}</span>${a}<span style="color:#94a3b8">${close}</span>`;
    }
  );
}

function escXml(s: string, attr = false) {
  const r = s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  return attr ? r.replace(/"/g,"&quot;") : r;
}

/* JSON keys can hold characters XML names can't */
function toXmlName(k: string) {
  const n = k.replace(/[^\w.:-]/g, "_");
  return /^[A-Za-z_]/.test(n) ? n : `_${n}`;
}

function coerceXmlText(t: string): unknown {
  if (t === "true" || t === "false") return t === "true";
  if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function elementToValue(el: Element): unknown {
  const obj: Record<string, unknown> = {};
  for (const a of Array.from(el.attributes)) obj[`@${a.name}`] = coerceXmlText(a.value);
  const kids = Array.from(el.children);
  for (const k of kids) {
    const v = elementToValue(k);
    const cur = obj[k.tagName];
    // child values are never arrays themselves, so an existing array means a repeated tag
    obj[k.tagName] = cur === undefined ? v : Array.isArray(cur) ? [...cur, v] : [cur, v];
  }
  const text = Array.from(el.childNodes)
    .filter(n => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE)
    .map(n => n.textContent).join("").trim();
  if (!kids.length && !el.attributes.length) return coerceXmlText(text);
  if (text) obj["#text"] = coerceXmlText(text);
  return obj;
}

function parseXml(src: string): { value: unknown; meta: XmlMeta; doc: Document } {
  if (typeof DOMParser === "undefined") throw new Error("XML parsing needs a browser.");
  const doc = new DOMParser().parseFromString(src, "text/xml");
  const err = doc.getElementsByTagName("parsererror")[0];
  if (err) {
    // Chrome nests the message in a <div>; Firefox puts it straight in the element
    const msg = (err.querySelector("div")?.textContent ?? err.textContent ?? "").replace(/\s+/g, " ").trim();
    throw new Error(msg || "Malformed XML");
  }
  const root = doc.documentElement;
  const decl = src.trim().match(/^<\?xml[^?]*\?>/)?.[0];
  const kids = Array.from(root.children);
  const itemTag = kids[0]?.tagName;
  const hasText = Array.from(root.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
  if (kids.length >= 2 && !root.attributes.length && !hasText && kids.every(k => k.tagName === itemTag))
    return { value: kids.map(elementToValue), meta: { rootTag: root.tagName, itemTag, decl }, doc };
  const value = elementToValue(root);
  return { value: typeof value === "object" && value !== null ? value : { "#text": value }, meta: { rootTag: root.tagName, decl }, doc };
}

/* value → XML; used after edits and when converting JSON to XML */
function valueToXml(tag: string, v: unknown, depth: number, pretty: boolean): string {
  const ind = pretty ? "  ".repeat(depth) : "";
  const nl  = pretty ? "\n" : "";
  if (Array.isArray(v)) return v.map(x => valueToXml(tag, x, depth, pretty)).filter(Boolean).join(nl);
  const name = toXmlName(tag);
  if (v === null || v === undefined || v === "") return `${ind}<${name}/>`;
  if (typeof v !== "object") return `${ind}<${name}>${escXml(String(v))}</${name}>`;
  let attrs = "", text = "";
  const children: string[] = [];
  for (const [k, val] of Object.entries(v)) {
    if (k.startsWith("@")) attrs += ` ${toXmlName(k.slice(1))}="${escXml(typeof val === "object" && val !== null ? JSON.stringify(val) : String(val ?? ""), true)}"`;
    else if (k === "#text") text = escXml(String(val ?? ""));
    else { const c = valueToXml(k, val, depth + 1, pretty); if (c) children.push(c); }
  }
  if (!children.length) return text ? `${ind}<${name}${attrs}>${text}</${name}>` : `${ind}<${name}${attrs}/>`;
  const textLine = text ? `${pretty ? ind + "  " : ""}${text}${nl}` : "";
  return `${ind}<${name}${attrs}>${nl}${textLine}${children.join(nl)}${nl}${ind}</${name}>`;
}

function serializeXml(value: unknown, meta: XmlMeta, pretty = true): string {
  const nl   = pretty ? "\n" : "";
  const decl = meta.decl ? meta.decl + nl : "";
  if (!Array.isArray(value)) return decl + valueToXml(meta.rootTag, value, 0, pretty);
  const root  = toXmlName(meta.rootTag);
  const items = valueToXml(meta.itemTag ?? "item", value, 1, pretty);
  return items ? `${decl}<${root}>${nl}${items}${nl}</${root}>` : `${decl}<${root}/>`;
}

/* DOM → XML; used for Format / Minify so comments, CDATA and PIs survive */
function nodeToXml(node: Node, depth: number, pretty: boolean): string {
  const ind = pretty ? "  ".repeat(depth) : "";
  switch (node.nodeType) {
    case Node.TEXT_NODE: { const t = node.textContent!.trim(); return t ? ind + escXml(t) : ""; }
    case Node.CDATA_SECTION_NODE: return `${ind}<![CDATA[${node.textContent}]]>`;
    case Node.COMMENT_NODE: return `${ind}<!--${node.textContent}-->`;
    case Node.PROCESSING_INSTRUCTION_NODE: { const p = node as ProcessingInstruction; return `${ind}<?${p.target} ${p.data}?>`; }
    case Node.ELEMENT_NODE: {
      const el    = node as Element;
      const attrs = Array.from(el.attributes).map(a => ` ${a.name}="${escXml(a.value, true)}"`).join("");
      const kids  = Array.from(el.childNodes).filter(n => n.nodeType !== Node.TEXT_NODE || n.textContent!.trim());
      if (!kids.length) return `${ind}<${el.tagName}${attrs}/>`;
      if (kids.every(n => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE))
        return `${ind}<${el.tagName}${attrs}>${kids.map(n => nodeToXml(n, 0, false)).join("")}</${el.tagName}>`;
      const nl = pretty ? "\n" : "";
      return `${ind}<${el.tagName}${attrs}>${nl}${kids.map(n => nodeToXml(n, depth + 1, pretty)).filter(Boolean).join(nl)}${nl}${ind}</${el.tagName}>`;
    }
    default: return "";
  }
}

function formatXmlDoc(doc: Document, decl: string | undefined, pretty: boolean): string {
  const nl = pretty ? "\n" : "";
  const parts = Array.from(doc.childNodes).map(n => nodeToXml(n, 0, pretty)).filter(Boolean);
  return (decl ? decl + nl : "") + parts.join(nl);
}

function xmlDepth(el: Element): number {
  return 1 + Array.from(el.children).reduce((m, c) => Math.max(m, xmlDepth(c)), 0);
}

/* ══════════════════════════════════════════════════════ */
export default function JsonToolsPage() {
  const [format, setFormat]     = useState<DataFormat>("json");
  const [input, setInput]       = useState(SAMPLE_ARRAY);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [sortCol, setSortCol]   = useState<string | null>(null);
  const [sortDir, setSortDir]   = useState<"asc" | "desc">("asc");
  const [filter, setFilter]     = useState("");
  const [copied, setCopied]     = useState(false);
  const [splitPct, setSplitPct] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [hiddenCols, setHiddenCols]   = useState<Set<string>>(new Set());
  const [colsMenuOpen, setColsMenuOpen] = useState(false);
  const containerRef  = useRef<HTMLDivElement>(null);
  const textareaRef   = useRef<HTMLTextAreaElement>(null);
  const [gridFitRef, gridFitH] = useFitHeight();
  const [outFitRef, outFitH]   = useFitHeight();
  const colsMenuRef   = useRef<HTMLDivElement>(null);

  /* auto-resize textarea to fit content */
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const top = el.getBoundingClientRect().top + window.scrollY;
    const minH = Math.max(360, Math.floor(window.innerHeight - top - 16));
    el.style.height = Math.max(minH, el.scrollHeight) + "px";
  }, [input]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.min(78, Math.max(22, pct)));
    };
    const onUp = () => setDragging(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => { window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
  }, [dragging]);

  /* close the column-visibility menu on outside click */
  useEffect(() => {
    if (!colsMenuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (colsMenuRef.current && !colsMenuRef.current.contains(e.target as Node)) setColsMenuOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [colsMenuOpen]);

  const { parsed, error, xml } = useMemo(() => {
    if (!input.trim()) return { parsed: null, error: "", xml: null };
    try {
      if (format === "xml") {
        const r = parseXml(input);
        return { parsed: r.value, error: "", xml: r };
      }
      return { parsed: JSON.parse(input), error: "", xml: null };
    }
    catch (e) { return { parsed: null, error: String(e).replace(/^(Syntax)?Error: /,""), xml: null }; }
  }, [input, format]);

  const isXml = format === "xml";
  const fmtLabel = isXml ? "XML" : "JSON";

  /* write an edited value back into the textarea in the active format */
  const serialize = useCallback((v: unknown) =>
    isXml ? serializeXml(v, xml?.meta ?? DEFAULT_XML_META) : JSON.stringify(v, null, 2),
  [isXml, xml]);

  const resetView = () => { setSortCol(null); setFilter(""); };

  /* switching format converts valid content; anything else is left untouched */
  const switchFormat = (next: DataFormat) => {
    if (next === format) return;
    if (parsed !== null && !error)
      setInput(next === "xml" ? serializeXml(parsed, DEFAULT_XML_META) : JSON.stringify(parsed, null, 2));
    setFormat(next);
    resetView();
  };

  const isArr = Array.isArray(parsed);

  /* root is an array of objects → use flat grid; otherwise → use tree explorer */
  /* object roots get a grid too: pick a nested array of records (e.g. "data"),
     the whole object as a single row, or the plain tree */
  const [objView, setObjView] = useState<string>("");
  const isObjRoot = parsed !== null && typeof parsed === "object" && !isArr;
  /* arrays of records anywhere under the root (through nested objects), e.g. "data" or "result.items" */
  const objSources = useMemo(() => {
    const found: string[] = [];
    const walk = (o: unknown, path: string, depth: number) => {
      if (!isObjVal(o) || Array.isArray(o) || depth > 4) return;
      for (const [k, v] of Object.entries(o)) {
        if (k.includes(".")) continue;
        const fp = path ? `${path}.${k}` : k;
        if (isArrOfObj(v)) found.push(fp);
        else walk(v, fp, depth + 1);
      }
    };
    if (isObjRoot) walk(parsed, "", 0);
    return found;
  }, [parsed, isObjRoot]);
  /* a different document (different top-level keys) starts from the default view again,
     so picking "Tree" once doesn't stick to every JSON pasted afterwards */
  const docSig = isObjRoot ? Object.keys(parsed as object).join("|") : isArr ? "[]" : "";
  const [prevDocSig, setPrevDocSig] = useState(docSig);
  if (docSig !== prevDocSig) { setPrevDocSig(docSig); setObjView(""); }
  const effObjView = !isObjRoot ? ""
    : objView === "__tree" || objView === "__row" || objSources.includes(objView) ? objView
    : "__tree";

  const gridArr = useMemo<Record<string,unknown>[] | null>(() => {
    if (isArr) return isArrOfObj(parsed) ? parsed : null;
    if (!isObjRoot || effObjView === "__tree") return null;
    if (effObjView === "__row") return [parsed as Record<string,unknown>];
    return getAtPath(parsed, effObjView) as Record<string,unknown>[];
  }, [parsed, isArr, isObjRoot, effObjView]);
  const rootIsGrid = gridArr !== null;

  /* write an edited grid back into the full document */
  const writeGrid = useCallback((newArr: Record<string,unknown>[]) => {
    if (isArr) setInput(serialize(newArr));
    else if (effObjView === "__row") setInput(serialize(newArr[0]));
    else setInput(serialize(setAtPath(parsed, effObjView, newArr)));
  }, [isArr, effObjView, parsed, serialize]);

  const cols = useMemo(() => {
    if (!gridArr) return [] as string[];
    return Array.from(new Set(gridArr.flatMap(r => Object.keys(r))));
  }, [gridArr]);

  /* reset hidden-column selection whenever the actual set of columns changes
     (new JSON pasted) — but not on every edit/sort of the same columns */
  const colsSignature = cols.join("|");
  useEffect(() => { setHiddenCols(new Set()); }, [colsSignature]);

  const visibleCols = useMemo(() => cols.filter(c => !hiddenCols.has(c)), [cols, hiddenCols]);

  /* opened + chips in the main grid, keyed "rowIndexInData|column" */
  const [openCells, setOpenCells] = useState<Set<string>>(new Set());
  const toggleCell = useCallback((k: string) => {
    setOpenCells(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  }, []);
  /* close everything when a different table is shown */
  const cellSig = `${effObjView}#${colsSignature}`;
  const [prevCellSig, setPrevCellSig] = useState(cellSig);
  if (cellSig !== prevCellSig) { setPrevCellSig(cellSig); setOpenCells(new Set()); }
  const toggleCol = useCallback((c: string) => {
    setHiddenCols(prev => { const n = new Set(prev); n.has(c) ? n.delete(c) : n.add(c); return n; });
  }, []);

  const rows = useMemo(() => {
    if (!gridArr) return [] as Record<string,unknown>[];
    let r = gridArr;
    if (filter) {
      const q = filter.toLowerCase();
      r = r.filter(row => Object.values(row).some(v => {
        const s = typeof v === "object" ? JSON.stringify(v) : String(v ?? "");
        return s.toLowerCase().includes(q);
      }));
    }
    if (sortCol) {
      r = [...r].sort((a, b) => {
        const av = a[sortCol] ?? "", bv = b[sortCol] ?? "";
        const an = Number(av), bn = Number(bv);
        const cmp = !isNaN(an) && !isNaN(bn) ? an - bn : String(av).localeCompare(String(bv));
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return r;
  }, [gridArr, filter, sortCol, sortDir]);

  const handleSort = (col: string) => {
    if (sortCol === col) { if (sortDir === "asc") setSortDir("desc"); else { setSortCol(null); setSortDir("asc"); } }
    else { setSortCol(col); setSortDir("asc"); }
  };

  /* edit a single cell in the grid — writes the change back into the JSON text */
  const updateCell = useCallback((row: Record<string,unknown>, col: string, value: unknown) => {
    if (!gridArr) return;
    writeGrid(gridArr.map(r => (r === row ? { ...r, [col]: value } : r)));
  }, [gridArr, writeGrid]);

  /* export the current grid (visible cols, filtered/sorted rows) as an Excel-openable CSV */
  const exportToExcel = useCallback(() => {
    downloadCsv(visibleCols, rows.map(row => visibleCols.map(c => row[c])), `${format}-export.csv`);
  }, [rows, visibleCols, format]);

  /* auto-format valid input when pasted */
  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData("text");
    try {
      let pretty: string;
      if (format === "xml") {
        const r = parseXml(text);
        pretty = formatXmlDoc(r.doc, r.meta.decl, true);
      } else {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
      }
      e.preventDefault();
      setInput(pretty);
      setSortCol(null);
      setFilter("");
    } catch {
      /* not valid — let default paste proceed */
    }
  }, [format]);

  const formatInput = useCallback(() => {
    if (!parsed) return;
    setInput(xml ? formatXmlDoc(xml.doc, xml.meta.decl, true) : JSON.stringify(parsed, null, 2));
  }, [parsed, xml]);

  const codeOutput = useMemo(() => {
    if (!parsed) return "";
    if (xml) {
      if (viewMode === "format") return formatXmlDoc(xml.doc, xml.meta.decl, true);
      if (viewMode === "minify") return formatXmlDoc(xml.doc, xml.meta.decl, false);
      if (viewMode === "validate") {
        const all   = Array.from(xml.doc.getElementsByTagName("*"));
        const attrs = all.reduce((s, el) => s + el.attributes.length, 0);
        const shape = xml.meta.itemTag ? `${(parsed as unknown[]).length} × <${xml.meta.itemTag}> records` : "Single document";
        return `✓  Valid XML\n\nRoot    : <${xml.meta.rootTag}>\nShape   : ${shape}\nElements: ${all.length}\nAttrs   : ${attrs}\nDepth   : ${xmlDepth(xml.doc.documentElement)} level(s)\nChars   : ${input.length.toLocaleString()}\nMinified: ${formatXmlDoc(xml.doc, xml.meta.decl, false).length.toLocaleString()} chars`;
      }
      return "";
    }
    if (viewMode === "format")   return JSON.stringify(parsed, null, 2);
    if (viewMode === "minify")   return JSON.stringify(parsed);
    if (viewMode === "validate") return `✓  Valid JSON\n\nType    : ${isArr ? `Array[${(parsed as unknown[]).length}]` : "Object"}\nKeys    : ${countKeys(parsed)} (all levels)\nDepth   : ${countDepth(parsed)} level(s)\nChars   : ${input.length.toLocaleString()}\nMinified: ${JSON.stringify(parsed).length.toLocaleString()} chars`;
    return "";
  }, [parsed, xml, viewMode, isArr, input]);

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /**/ }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  const VIEWS: { key: ViewMode; label: string; color: string }[] = [
    { key:"grid",     label:"⊞ Grid View",  color:"#7c3aed" },
    { key:"format",   label:`Format ${fmtLabel}`, color:"#0891b2" },
    { key:"minify",   label:"Minify",       color:"#d97706" },
    { key:"validate", label:"Validate",     color:"#059669" },
  ];

  const thS: React.CSSProperties = {
    padding:"11px 16px", textAlign:"left", fontWeight:700, fontSize:11,
    letterSpacing:"0.07em", textTransform:"uppercase", color:"rgba(15,10,30,0.45)",
    borderBottom:"1px solid rgba(124,58,237,0.14)", whiteSpace:"nowrap",
    position:"sticky", top:0, zIndex:2, background:"rgba(248,245,255,0.98)", backdropFilter:"blur(6px)",
  };

  const statusText = error
    ? `✕ ${error}`
    : parsed
      ? `✓ Valid ${fmtLabel} — ${xml ? `<${xml.meta.rootTag}> · ` : ""}${isArr ? `Array[${(parsed as unknown[]).length}]` : "Object"}${rootIsGrid ? ` — ${cols.length} cols` : ""}`
      : "No input";

  return (
    <div style={{ background:"#ffffff" }} className="min-h-screen flex flex-col">
      <Navbar />

      {/* ── Hero (compact) ───────────────────────────────── */}
      <section style={{ background:"linear-gradient(135deg,#f5f3ff,#f0f4ff 50%,#fff)", padding:"14px 40px 12px", borderBottom:"1px solid rgba(124,58,237,0.08)" }}>
        <div style={{ display:"flex", alignItems:"baseline", gap:14, flexWrap:"wrap" }}>
          <h1 className="font-black tracking-tight" style={{ fontSize:22, color:"#0f0a1e", margin:0 }}>
            JSON / XML <span className="text-gradient-purple">Reader</span>
          </h1>
          <p style={{ color:"rgba(15,10,30,0.5)", fontSize:13, margin:0 }}>
            Paste JSON or XML — flat lists, single objects or deeply nested data — and explore it as a grid or tree.
          </p>
        </div>
      </section>

      {/* ── Tool ─────────────────────────────────────────── */}
      <div style={{ width:"100%", padding:"18px 40px 48px", flex:1, boxSizing:"border-box" }}>

        {/* mode bar */}
        <div style={{ display:"flex", gap:8, marginBottom:16, flexWrap:"wrap", alignItems:"center" }}>
          {/* data format switch */}
          <div style={{ display:"flex", padding:3, borderRadius:12, background:"rgba(15,10,30,0.05)", border:"1px solid rgba(0,0,0,0.08)", marginRight:6 }}>
            {(["json","xml"] as DataFormat[]).map(f => (
              <button key={f} onClick={() => switchFormat(f)} title={f === format ? undefined : `Switch to ${f.toUpperCase()} (valid content is converted)`} style={{ padding:"6px 18px", borderRadius:9, fontSize:13, fontWeight:800, letterSpacing:"0.04em", cursor:"pointer", border:"none", transition:"all 0.15s", background:format===f?"#fff":"transparent", color:format===f?"#7c3aed":"rgba(15,10,30,0.45)", boxShadow:format===f?"0 2px 8px rgba(15,10,30,0.12)":"none" }}>
                {f.toUpperCase()}
              </button>
            ))}
          </div>
          {VIEWS.map(v => (
            <button key={v.key} onClick={() => setViewMode(v.key)} style={{ padding:"8px 20px", borderRadius:10, fontSize:13, fontWeight:700, cursor:"pointer", transition:"all 0.15s", background:viewMode===v.key?v.color:"rgba(0,0,0,0.04)", color:viewMode===v.key?"#fff":"rgba(15,10,30,0.55)", border:viewMode===v.key?`1px solid ${v.color}`:"1px solid rgba(0,0,0,0.09)", boxShadow:viewMode===v.key?`0 4px 14px ${v.color}33`:"none" }}>
              {v.label}
            </button>
          ))}
          <div style={{ marginLeft:"auto", display:"flex", gap:8 }}>
            <button onClick={() => { setInput(SAMPLES[format].object); resetView(); }} style={{ padding:"8px 14px", borderRadius:10, fontSize:12, fontWeight:600, cursor:"pointer", background:"rgba(8,145,178,0.07)", color:"#0891b2", border:"1px solid rgba(8,145,178,0.18)" }}>
              Sample Object
            </button>
            <button onClick={() => { setInput(SAMPLES[format].array); resetView(); }} style={{ padding:"8px 14px", borderRadius:10, fontSize:12, fontWeight:600, cursor:"pointer", background:"rgba(124,58,237,0.07)", color:"#7c3aed", border:"1px solid rgba(124,58,237,0.18)" }}>
              {isXml ? "Sample Records" : "Sample Array"}
            </button>
            <button onClick={() => { setInput(""); resetView(); }} style={{ padding:"8px 14px", borderRadius:10, fontSize:12, fontWeight:600, cursor:"pointer", background:"rgba(225,29,72,0.06)", color:"#e11d48", border:"1px solid rgba(225,29,72,0.15)" }}>
              Clear
            </button>
          </div>
        </div>

        {/* ── LEFT / RIGHT resizable two-panel ──────────── */}
        <div ref={containerRef} style={{ display:"flex", gap:0, alignItems:"start", userSelect: dragging ? "none" : "auto" }}>

          {/* ── LEFT: input ──── */}
          <div style={{ width:`${splitPct}%`, minWidth:220, flexShrink:0 }}>
            {/* label + format button */}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:6 }}>
              <label style={{ fontSize:11, fontWeight:700, color:"rgba(15,10,30,0.4)", letterSpacing:"0.07em", textTransform:"uppercase" }}>
                Input {fmtLabel}
              </label>
              {parsed && (
                <button
                  onClick={formatInput}
                  style={{ fontSize:11, fontWeight:700, padding:"4px 11px", borderRadius:7, cursor:"pointer", background:"rgba(124,58,237,0.07)", color:"#7c3aed", border:"1px solid rgba(124,58,237,0.2)" }}
                >
                  ⌥ Format
                </button>
              )}
            </div>
            <textarea
              ref={textareaRef}
              className="field field-mono"
              value={input}
              onChange={e => { setInput(e.target.value); setSortCol(null); setFilter(""); }}
              onPaste={handlePaste}
              placeholder={isXml
                ? "Paste any XML here — it will auto-format on paste.\n\nExamples:\n• Repeated records (<items><item>…)  → sortable grid\n• Single document                    → tree explorer with + / − buttons\n• Attributes show as @name keys"
                : "Paste any JSON here — it will auto-format on paste.\n\nExamples:\n• Array of objects  → sortable grid, nested cells expand inline\n• Single object     → tree explorer with + / − buttons\n• Deeply nested     → expand each level inline"}
              style={{ borderRadius:14, fontSize:12.5, resize:"none", width:"100%", minHeight:420, overflow:"hidden", boxSizing:"border-box" }}
            />

            {/* status */}
            <div style={{ marginTop:10, padding:"9px 14px", borderRadius:10, background:error?"rgba(225,29,72,0.06)":parsed?"rgba(5,150,105,0.06)":"rgba(0,0,0,0.03)", border:`1px solid ${error?"rgba(225,29,72,0.18)":parsed?"rgba(5,150,105,0.18)":"rgba(0,0,0,0.08)"}`, fontSize:12, color:error?"#e11d48":parsed?"#059669":"rgba(15,10,30,0.4)", fontFamily:"monospace", lineHeight:1.5 }}>
              {statusText}
            </div>

            {/* stats */}
            {parsed && rootIsGrid && (
              <div style={{ marginTop:8, display:"flex", gap:8, flexWrap:"wrap" }}>
                <span style={{ fontSize:11, fontWeight:700, padding:"5px 11px", borderRadius:7, background:"rgba(124,58,237,0.07)", border:"1px solid rgba(124,58,237,0.12)", color:"#7c3aed" }}>{rows.length}/{gridArr?.length ?? 0} rows</span>
                <span style={{ fontSize:11, fontWeight:700, padding:"5px 11px", borderRadius:7, background:"rgba(8,145,178,0.07)", border:"1px solid rgba(8,145,178,0.12)", color:"#0891b2" }}>{visibleCols.length}/{cols.length} cols</span>
              </div>
            )}
          </div>

          {/* ── DRAG HANDLE ─── */}
          <div
            onMouseDown={e => { e.preventDefault(); setDragging(true); }}
            style={{ width:22, flexShrink:0, cursor:"col-resize", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:6, padding:"12px 0", alignSelf:"stretch", minHeight:200 }}
          >
            <button onClick={() => setSplitPct(p => Math.max(22, p - 5))} title="Shift left" style={{ width:18, height:18, borderRadius:4, border:"1px solid rgba(124,58,237,0.25)", background:"rgba(124,58,237,0.07)", color:"#7c3aed", cursor:"pointer", fontSize:10, fontWeight:900, display:"flex", alignItems:"center", justifyContent:"center", padding:0, lineHeight:1 }}>◀</button>
            <div style={{ display:"flex", flexDirection:"column", gap:3, alignItems:"center" }}>
              {[0,1,2,3,4].map(i => (
                <div key={i} style={{ width: dragging ? 6 : 4, height:2, borderRadius:2, background: dragging ? "#7c3aed" : "rgba(124,58,237,0.3)", transition:"all 0.15s" }} />
              ))}
            </div>
            <span style={{ fontSize:9, fontWeight:700, color: dragging ? "#7c3aed" : "rgba(124,58,237,0.45)", fontFamily:"monospace", writingMode:"vertical-rl", letterSpacing:"0.05em" }}>
              {Math.round(splitPct)}%
            </span>
            <button onClick={() => setSplitPct(p => Math.min(78, p + 5))} title="Shift right" style={{ width:18, height:18, borderRadius:4, border:"1px solid rgba(124,58,237,0.25)", background:"rgba(124,58,237,0.07)", color:"#7c3aed", cursor:"pointer", fontSize:10, fontWeight:900, display:"flex", alignItems:"center", justifyContent:"center", padding:0, lineHeight:1 }}>▶</button>
          </div>

          {/* ── RIGHT: output ─── */}
          <div style={{ flex:1, minWidth:200 }}>
            {viewMode === "grid" ? (
              <>
                {/* object root → choose what to show */}
                {isObjRoot && (
                  <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:10, flexWrap:"wrap" }}>
                    <span style={{ fontSize:11, fontWeight:700, color:"rgba(15,10,30,0.4)", letterSpacing:"0.07em", textTransform:"uppercase", marginRight:4 }}>Show</span>
                    {[{ key:"__tree", label:"Tree" },
                      ...objSources.map(k => ({ key:k, label:`${k} [${(getAtPath(parsed, k) as unknown[]).length}]` })),
                      { key:"__row",  label:"Whole object (1 row)" }].map(o => (
                      <button key={o.key} onClick={() => { setObjView(o.key); setSortCol(null); setFilter(""); }}
                        style={{ fontSize:12, fontWeight:700, padding:"5px 12px", borderRadius:8, cursor:"pointer",
                          background: effObjView===o.key ? "#7c3aed" : "rgba(124,58,237,0.07)",
                          color: effObjView===o.key ? "#fff" : "#7c3aed",
                          border:"1px solid " + (effObjView===o.key ? "#7c3aed" : "rgba(124,58,237,0.2)") }}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}
                {rootIsGrid ? (
                  <>
                    {/* edit hint */}
                    <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:10, fontSize:12, fontWeight:600, color:"#7c3aed" }}>
                      💡 Double-click any cell to edit it — including values inside expanded <strong>+</strong> chips.
                    </div>
                    {/* filter bar */}
                    <div style={{ display:"flex", gap:8, marginBottom:12, alignItems:"center", flexWrap:"wrap" }}>
                      <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search / filter rows…" style={{ flex:1, minWidth:180, padding:"9px 14px", borderRadius:10, border:"1px solid rgba(124,58,237,0.18)", fontSize:13, background:"#fafbff", color:"#0f0a1e", outline:"none" }} />
                      {sortCol && (
                        <span style={{ fontSize:12, fontWeight:600, padding:"7px 14px", borderRadius:9, background:"rgba(124,58,237,0.08)", border:"1px solid rgba(124,58,237,0.15)", color:"#7c3aed", display:"flex", alignItems:"center", gap:6 }}>
                          Sort: {sortCol} {sortDir==="asc"?"↑":"↓"}
                          <button onClick={() => { setSortCol(null); setSortDir("asc"); }} style={{ background:"none", border:"none", cursor:"pointer", color:"#e11d48", fontWeight:900, fontSize:15, lineHeight:1 }}>×</button>
                        </span>
                      )}
                      {/* export to Excel */}
                      <button onClick={exportToExcel} disabled={rows.length === 0} style={{ fontSize:12, fontWeight:700, padding:"8px 14px", borderRadius:9, cursor:rows.length===0?"not-allowed":"pointer", background:"rgba(5,150,105,0.08)", color:"#059669", border:"1px solid rgba(5,150,105,0.2)", opacity:rows.length===0?0.5:1, display:"flex", alignItems:"center", gap:6 }}>
                        ⬇ Export to Excel
                      </button>
                      {/* column visibility picker */}
                      <div ref={colsMenuRef} style={{ position:"relative" }}>
                        <button onClick={() => setColsMenuOpen(o => !o)} style={{ fontSize:12, fontWeight:700, padding:"8px 14px", borderRadius:9, cursor:"pointer", background:colsMenuOpen?"rgba(124,58,237,0.14)":"rgba(124,58,237,0.07)", color:"#7c3aed", border:"1px solid rgba(124,58,237,0.2)", display:"flex", alignItems:"center", gap:6 }}>
                          ⚙ Columns ({visibleCols.length}/{cols.length})
                        </button>
                        {colsMenuOpen && (
                          <div style={{ position:"absolute", top:"calc(100% + 6px)", right:0, zIndex:20, background:"#fff", border:"1px solid rgba(124,58,237,0.18)", borderRadius:12, boxShadow:"0 12px 32px rgba(15,10,30,0.16)", padding:10, minWidth:200, maxHeight:320, overflowY:"auto" }}>
                            <div style={{ display:"flex", gap:6, marginBottom:8 }}>
                              <button onClick={() => setHiddenCols(new Set())} style={{ flex:1, fontSize:11, fontWeight:700, padding:"5px 8px", borderRadius:6, cursor:"pointer", background:"rgba(5,150,105,0.08)", color:"#059669", border:"1px solid rgba(5,150,105,0.18)" }}>Show all</button>
                              <button onClick={() => setHiddenCols(new Set(cols))} style={{ flex:1, fontSize:11, fontWeight:700, padding:"5px 8px", borderRadius:6, cursor:"pointer", background:"rgba(225,29,72,0.06)", color:"#e11d48", border:"1px solid rgba(225,29,72,0.15)" }}>Hide all</button>
                            </div>
                            {cols.map(c => (
                              <label key={c} style={{ display:"flex", alignItems:"center", gap:8, padding:"5px 4px", fontSize:12.5, color:"#0f0a1e", cursor:"pointer" }}>
                                <input type="checkbox" checked={!hiddenCols.has(c)} onChange={() => toggleCol(c)} />
                                {c}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    {/* flat grid table — its own scroll box, header frozen to the top of it */}
                    <div ref={gridFitRef} style={{ overflow:"auto", display:"flex", flexDirection:"column", height: gridFitH ?? "72vh", borderRadius:16, border:"1px solid rgba(124,58,237,0.14)" }}>
                      <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                        <thead>
                          <tr>
                            <th style={{ ...thS, textAlign:"center", width:48, color:"rgba(15,10,30,0.3)" }}>#</th>
                            {visibleCols.map(c => (
                              <th key={c} onClick={() => handleSort(c)} style={{ ...thS, cursor:"pointer", userSelect:"none", color:sortCol===c?"#7c3aed":"rgba(15,10,30,0.5)", background:sortCol===c?"rgba(124,58,237,0.06)":"rgba(248,245,255,0.98)" }}>
                                {c} {sortCol===c?(sortDir==="asc"?"↑":"↓"):<span style={{ opacity:0.25 }}>↕</span>}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row, i) => {
                            const ri = gridArr ? gridArr.indexOf(row) : i;
                            const bg = i%2===0 ? "#ffffff" : "rgba(124,58,237,0.016)";
                            const opened = visibleCols.filter(c => openCells.has(`${ri}|${c}`) && isExpandable(row[c]));
                            return (
                              <Fragment key={i}>
                                <tr style={{ borderBottom: opened.length ? "none" : "1px solid rgba(0,0,0,0.042)", background:bg }}>
                                  <td style={{ padding:"10px 14px", textAlign:"center", color:"rgba(15,10,30,0.25)", fontWeight:600, fontSize:11, verticalAlign:"top" }}>{i+1}</td>
                                  {visibleCols.map(c => (
                                    <td key={c} style={{ padding:"10px 16px", verticalAlign:"top" }}>
                                      <EditableCell value={row[c]} onCommit={v => updateCell(row, c, v)}
                                        open={openCells.has(`${ri}|${c}`)} onToggle={() => toggleCell(`${ri}|${c}`)} />
                                    </td>
                                  ))}
                                </tr>
                                {/* opened nested values — full width, so no column gets pushed out of view */}
                                {opened.map((c, oi) => (
                                  <tr key={c} style={{ background:bg, borderBottom: oi === opened.length - 1 ? "1px solid rgba(0,0,0,0.042)" : "none" }}>
                                    <td />
                                    <td colSpan={visibleCols.length} style={{ padding:"2px 16px 12px" }}>
                                      <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
                                        <span style={{ fontSize:10.5, fontWeight:800, letterSpacing:"0.06em", textTransform:"uppercase", color:"#7c3aed" }}>{c}</span>
                                        <span style={{ fontSize:10.5, color:"rgba(15,10,30,0.35)" }}>row {i+1}</span>
                                        <button onClick={() => toggleCell(`${ri}|${c}`)} title="Close" style={{ marginLeft:"auto", background:"none", border:"none", cursor:"pointer", color:"rgba(15,10,30,0.4)", fontSize:15, fontWeight:900, lineHeight:1 }}>×</button>
                                      </div>
                                      <div style={{ width:0, minWidth:"100%", overflowX:"auto" }}>
                                        <NestedContent value={row[c]} onChange={v => updateCell(row, c, v)} />
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </Fragment>
                            );
                          })}
                          {rows.length === 0 && (
                            <tr><td colSpan={visibleCols.length+1} style={{ padding:"40px", textAlign:"center", color:"rgba(15,10,30,0.3)", fontSize:14 }}>No rows match the filter</td></tr>
                          )}
                        </tbody>
                      </table>
                      <div style={{ marginTop:"auto", padding:"8px 16px", borderTop:"1px solid rgba(124,58,237,0.08)", fontSize:11, color:"rgba(15,10,30,0.35)", fontWeight:600 }}>
                        {rows.length} of {gridArr?.length ?? 0} rows · {visibleCols.length}/{cols.length} columns · double-click a cell to edit · click <strong style={{ color:"#7c3aed" }}>+</strong> chips to expand nested values
                      </div>
                    </div>
                  </>
                ) : parsed !== null ? (
                  <TreeExplorer data={parsed} exportName={`${format}-tree-export.csv`} onEdit={(path, value) => setInput(serialize(setAtPath(parsed, path, value)))} />
                ) : (
                  <div ref={outFitRef} style={{ background:"#fafbff", border:"1px dashed rgba(124,58,237,0.18)", borderRadius:16, height: outFitH ?? "72vh", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:12, color:"rgba(15,10,30,0.3)", fontSize:15, fontWeight:600 }}>
                    <span style={{ fontSize:48 }}>⊞</span>
                    Paste {fmtLabel} on the left to see the grid
                    <span style={{ fontSize:12, fontWeight:400, maxWidth:300, textAlign:"center", lineHeight:1.6 }}>
                      {isXml ? <>Repeated records → sortable grid<br/>Single document → tree explorer with expandable nodes</>
                             : <>Arrays of objects → sortable grid<br/>Single objects → tree explorer with expandable nodes</>}
                    </span>
                  </div>
                )}
              </>
            ) : viewMode === "validate" ? (
              <div ref={outFitRef} style={{ background:error?"rgba(225,29,72,0.04)":"#f0fdf4", border:`1px solid ${error?"rgba(225,29,72,0.2)":"rgba(5,150,105,0.22)"}`, borderRadius:16, padding:"28px 32px", fontFamily:"monospace", fontSize:13, lineHeight:2.1, color:error?"#b91c1c":"#065f46", height: outFitH ?? "72vh", overflow:"auto", boxSizing:"border-box", whiteSpace:"pre" }}>
                {error ? `✕ Invalid ${fmtLabel}\n\n${error}` : parsed ? codeOutput : `Paste ${fmtLabel} to validate`}
              </div>
            ) : (
              <div>
                <div style={{ display:"flex", justifyContent:"flex-end", marginBottom:10 }}>
                  {codeOutput && (
                    <button onClick={() => copy(codeOutput)} style={{ fontSize:12, fontWeight:600, color:copied?"#059669":"#7c3aed", background:copied?"rgba(5,150,105,0.07)":"rgba(124,58,237,0.07)", border:`1px solid ${copied?"rgba(5,150,105,0.2)":"rgba(124,58,237,0.14)"}`, borderRadius:8, padding:"5px 14px", cursor:"pointer" }}>
                      {copied?"✓ Copied!":"Copy"}
                    </button>
                  )}
                </div>
                <div ref={outFitRef} style={{ background:"#0f172a", borderRadius:16, padding:"22px 26px", height: outFitH ?? "72vh", boxSizing:"border-box", overflowY:"auto", overflowX:"auto", lineHeight:1.9, fontSize:13, fontFamily:"monospace", whiteSpace:"pre", color:"#e2e8f0" }}
                  dangerouslySetInnerHTML={{ __html: codeOutput ? (isXml ? highlightXml(codeOutput) : highlight(codeOutput)) : `<span style="color:rgba(226,232,240,0.3)">// Paste ${fmtLabel} on the left</span>` }}
                />
                {codeOutput && <div style={{ marginTop:8, textAlign:"right", fontSize:11, color:"rgba(15,10,30,0.35)" }}>{codeOutput.length.toLocaleString()} chars</div>}
              </div>
            )}
          </div>
        </div>

        <div style={{ marginTop:40 }}>
          <Link href="/" style={{ display:"inline-flex", alignItems:"center", gap:6, fontSize:13, fontWeight:600, color:"#7c3aed", textDecoration:"none" }}>← Back to iNeedTools</Link>
        </div>
      </div>

      <footer className="mt-auto py-8 text-center" style={{ borderTop:"1px solid rgba(124,58,237,0.1)", fontSize:13, color:"rgba(15,10,30,0.35)" }}>
        <p>© 2026 iNeedTools · JSON / XML Reader</p>
      </footer>
    </div>
  );
}
