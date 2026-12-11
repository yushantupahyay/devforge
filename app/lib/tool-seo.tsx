import type { Metadata } from "next";

/* ─────────────────────────────────────────────────────────────
   Per-tool SEO data — one entry per tool route.
   Used by:
     • app/<tool>/layout.tsx  → <title>, description, keywords,
       canonical URL, Open Graph and JSON-LD for that tool page
     • the home page search    → extra search keywords per tool
   ───────────────────────────────────────────────────────────── */

export const SITE = "https://ineedtools.in";

export type ToolSeo = {
  /** short tool name (breadcrumb / JSON-LD name) */
  name: string;
  /** page <title> (the root layout appends " | iNeedTools") */
  title: string;
  description: string;
  /** search phrases people type into Google and into the home search */
  keywords: string[];
  category: string;
};

/** brand variants added to every tool's keywords: "i need tools json reader", "ineedtools json reader", … */
const BRANDS = ["ineedtools", "i need tools", "i need tool"];

export const TOOL_SEO: Record<string, ToolSeo> = {
  "/json-tools": {
    name: "JSON / XML Reader",
    title: "JSON Reader & Viewer Online – JSON Formatter, Validator, JSON to Table",
    description:
      "Free online JSON reader and XML reader. Paste JSON or XML to format, beautify, validate and minify it, view nested data as a tree or table, search, edit values and export to Excel (CSV). Runs in your browser — nothing is uploaded.",
    keywords: ["json reader", "json viewer", "json formatter", "json beautifier", "json validator", "json parser", "json to table", "json to excel", "json tree viewer", "json editor", "json minify", "pretty print json", "xml reader", "xml viewer", "xml formatter", "xml validator", "read json online", "view json online"],
    category: "DeveloperApplication",
  },
  "/jwt-decoder": {
    name: "JWT Decoder",
    title: "JWT Decoder Online – Decode JWT Token, Header, Payload & Expiry",
    description:
      "Free online JWT decoder. Paste a JSON Web Token to decode its header and payload, see expiry (exp), issued-at (iat) and key claims in plain dates. Decoding happens in your browser — your token is never sent anywhere.",
    keywords: ["jwt decoder", "jwt decode", "decode jwt", "jwt token decoder", "jwt parser", "jwt viewer", "jwt reader", "json web token decoder", "jwt debugger", "jwt expiry checker", "bearer token decoder", "jwt io alternative", "decode token online"],
    category: "DeveloperApplication",
  },
  "/sql-generator": {
    name: "SQL Generator",
    title: "SQL Generator Online – CREATE TABLE & CRUD Stored Procedure Generator",
    description:
      "Free online SQL generator. Define columns and instantly get a SQL Server CREATE TABLE script and a CREATE OR ALTER CRUD stored procedure (insert, update, delete, select). No sign-up.",
    keywords: ["sql generator", "sql query generator", "create table generator", "stored procedure generator", "crud stored procedure generator", "sql server stored procedure", "t-sql generator", "sql script generator", "insert update delete procedure", "mssql generator"],
    category: "DeveloperApplication",
  },
  "/model-generator": {
    name: "Model Generator",
    title: "Model Generator – SQL / JSON / XML to C#, TypeScript, Java, Python Classes",
    description:
      "Convert CREATE TABLE SQL (SQL Server, MySQL, PostgreSQL, Oracle, SQLite), JSON or XML into typed model classes in C#, TypeScript, Java, Python, Go, Kotlin and more. Free and runs in your browser.",
    keywords: ["model generator", "class generator", "sql to c# class", "json to c#", "json to typescript", "json to typescript interface", "json to java class", "json to python class", "json to go struct", "xml to c# class", "sql to model", "entity generator", "poco generator", "dto generator"],
    category: "DeveloperApplication",
  },
  "/word-to-pdf": {
    name: "Word to PDF",
    title: "Word to PDF Converter Online – Convert DOCX to PDF Free",
    description:
      "Free Word to PDF converter. Upload a .docx file or type text and download a print-ready PDF with your chosen page size and margins. Converted in your browser — no upload, no sign-up.",
    keywords: ["word to pdf", "docx to pdf", "convert word to pdf", "doc to pdf", "word to pdf converter", "text to pdf", "make pdf online", "create pdf"],
    category: "UtilitiesApplication",
  },
  "/pdf-to-word": {
    name: "PDF to Word",
    title: "PDF to Word Converter Online – Convert PDF to Editable DOCX Free",
    description:
      "Free PDF to Word converter. Turn a PDF into an editable .docx with text, fonts, bold/italic and paragraphs kept — or an exact-look copy. Converted in your browser; your PDF is never uploaded.",
    keywords: ["pdf to word", "pdf to docx", "convert pdf to word", "pdf to editable word", "pdf to doc", "pdf converter", "pdf to word converter free", "extract text from pdf"],
    category: "UtilitiesApplication",
  },
  "/image-tools": {
    name: "Image Size Adjuster",
    title: "Image Size Reducer – Compress or Resize Image to Exact KB / MB",
    description:
      "Free image compressor and resizer. Reduce or increase a JPG, PNG or WebP image to an exact file size like 20 KB, 50 KB, 100 KB or 1 MB — perfect for forms and exam uploads. Runs in your browser.",
    keywords: ["image compressor", "reduce image size", "compress image to 20kb", "compress image to 50kb", "compress image to 100kb", "image size reducer", "resize image in kb", "increase image size in kb", "photo size reducer", "jpg compressor", "image to 1mb"],
    category: "MultimediaApplication",
  },
  "/pdf-tools": {
    name: "PDF Size Adjuster",
    title: "PDF Compressor – Reduce PDF Size to Exact KB / MB Online Free",
    description:
      "Free PDF compressor. Reduce (or increase) a PDF to an exact target size in KB or MB — e.g. 100 KB, 200 KB, 1 MB — for form and portal uploads. Runs in your browser, nothing is uploaded.",
    keywords: ["pdf compressor", "reduce pdf size", "compress pdf", "compress pdf to 100kb", "compress pdf to 200kb", "pdf size reducer", "reduce pdf size in kb", "pdf to 1mb", "increase pdf size", "shrink pdf"],
    category: "UtilitiesApplication",
  },
  "/qr-tools": {
    name: "QR Code Generator & Scanner",
    title: "QR Code Generator & Scanner Online – Create and Scan QR Codes Free",
    description:
      "Free QR code generator and QR code scanner. Create QR codes for URLs, text, Wi-Fi and phone numbers, or scan a QR code with your phone or laptop camera or from an image. No sign-up, works on mobile.",
    keywords: ["qr code generator", "qr code scanner", "qr scanner", "scan qr code online", "qr code reader", "create qr code", "wifi qr code", "qr code maker", "scan qr from image", "qr code generator free"],
    category: "UtilitiesApplication",
  },
  "/age-calculator": {
    name: "Age Calculator",
    title: "Age Calculator – Calculate Exact Age from Date of Birth",
    description:
      "Free age calculator. Enter a date of birth to get your exact age in years, months and days, total days/weeks/hours lived, next birthday countdown, zodiac sign and generation.",
    keywords: ["age calculator", "calculate age", "age from date of birth", "dob calculator", "how old am i", "birthday calculator", "date of birth calculator", "exact age calculator", "age in days"],
    category: "UtilitiesApplication",
  },
  "/regex-tester": {
    name: "Regex Tester",
    title: "Regex Tester Online – Test Regular Expressions with Live Highlighting",
    description:
      "Free online regex tester. Write a regular expression and see matches highlighted live, with capture groups, flags and replace preview. JavaScript regex syntax, runs in your browser.",
    keywords: ["regex tester", "regex test online", "regular expression tester", "regex checker", "regex validator", "regex101 alternative", "regex match", "javascript regex tester", "regex replace"],
    category: "DeveloperApplication",
  },
  "/base64": {
    name: "Base64 Encoder / Decoder",
    title: "Base64 Encode & Decode Online – Base64 Encoder / Decoder",
    description:
      "Free Base64 encoder and decoder. Encode text or files to Base64 and decode Base64 back to text, with URL-safe support. Runs in your browser.",
    keywords: ["base64 decode", "base64 encode", "base64 decoder", "base64 encoder", "base64 converter", "base64 to text", "text to base64", "file to base64", "url safe base64"],
    category: "DeveloperApplication",
  },
  "/uuid-generator": {
    name: "UUID Generator",
    title: "UUID Generator Online – Generate Random v4 UUID / GUID in Bulk",
    description:
      "Free UUID generator. Generate cryptographically secure random v4 UUIDs (GUIDs) one at a time or in bulk and copy them with one click.",
    keywords: ["uuid generator", "guid generator", "generate uuid", "random uuid", "uuid v4", "bulk uuid generator", "online guid", "unique id generator"],
    category: "DeveloperApplication",
  },
  "/hash-generator": {
    name: "Hash Generator",
    title: "Hash Generator Online – SHA-256, SHA-512, SHA-1 Hash Calculator",
    description:
      "Free online hash generator. Create SHA-256, SHA-512 and SHA-1 hashes of text or files to verify checksums and integrity. Runs in your browser.",
    keywords: ["hash generator", "sha256 generator", "sha256 hash", "sha512 generator", "sha1 generator", "checksum calculator", "hash calculator", "file hash", "online hash"],
    category: "DeveloperApplication",
  },
  "/timestamp": {
    name: "Timestamp Converter",
    title: "Unix Timestamp Converter – Epoch to Date & Date to Timestamp",
    description:
      "Free Unix timestamp converter. Convert epoch seconds or milliseconds to a readable date and back, with ISO 8601 output and time zones.",
    keywords: ["timestamp converter", "unix timestamp converter", "epoch converter", "epoch to date", "date to timestamp", "unix time", "milliseconds to date", "iso 8601 converter"],
    category: "DeveloperApplication",
  },
  "/color-tools": {
    name: "Color Tools",
    title: "Color Picker & Converter – HEX to RGB, RGB to HSL, Palette Generator",
    description:
      "Free color tools: pick colors, convert between HEX, RGB and HSL, and generate color palettes for your designs.",
    keywords: ["color picker", "hex to rgb", "rgb to hex", "rgb to hsl", "color converter", "color palette generator", "hex color picker", "colour picker"],
    category: "DesignApplication",
  },
  "/text-tools": {
    name: "Text Tools",
    title: "Text Tools – Word Counter, Case Converter, Remove Duplicate Lines, Sort",
    description:
      "Free online text tools: word and character counter, upper/lower/title case converter, remove duplicate lines, sort lines and more.",
    keywords: ["word counter", "character counter", "case converter", "uppercase to lowercase", "remove duplicate lines", "sort lines", "text tools", "letter counter", "title case converter"],
    category: "UtilitiesApplication",
  },
  "/csv-tools": {
    name: "CSV Tools",
    title: "CSV Viewer & Converter – CSV to JSON, JSON to CSV Online",
    description:
      "Free CSV tools: view a CSV file as a table, convert CSV to JSON, or convert a JSON array back to CSV. Runs in your browser.",
    keywords: ["csv to json", "json to csv", "csv viewer", "csv reader", "csv converter", "open csv online", "csv to table"],
    category: "DeveloperApplication",
  },
  "/markdown": {
    name: "Markdown Preview",
    title: "Markdown Editor & Live Preview Online",
    description:
      "Free online Markdown editor with live preview. Write Markdown and see it rendered instantly, with code blocks, tables and lists.",
    keywords: ["markdown preview", "markdown editor", "markdown viewer", "md preview", "markdown to html", "readme editor", "live markdown"],
    category: "DeveloperApplication",
  },
  "/image-converter": {
    name: "Image Converter",
    title: "Image Converter Online – JPG to PNG, PNG to WebP, WebP to JPG",
    description:
      "Free image converter. Convert images between JPG, PNG, WebP and BMP, in bulk, with quality control. Converted in your browser — nothing is uploaded.",
    keywords: ["image converter", "jpg to png", "png to jpg", "png to webp", "webp to jpg", "webp to png", "jpeg to png", "bmp converter", "image format converter", "convert image online"],
    category: "MultimediaApplication",
  },
  "/html-compiler": {
    name: "HTML Compiler",
    title: "Online HTML Compiler – HTML, CSS & JavaScript Editor with Live Preview",
    description:
      "Free online HTML compiler and code editor. Write HTML, CSS and JavaScript side by side and see a live preview instantly — a mini code playground in your browser.",
    keywords: ["html compiler", "online html editor", "html css js editor", "html viewer", "codepen alternative", "html playground", "run html online", "javascript compiler online", "live html preview"],
    category: "DeveloperApplication",
  },
  "/bird-dash": {
    name: "Bird Dash",
    title: "Bird Dash – Free Flappy Bird Style Game Online",
    description:
      "Play Bird Dash, a free flappy-bird-style browser game. Tap or press space to flap past the pipes and beat your high score.",
    keywords: ["flappy bird game", "flappy bird online", "bird game", "browser game", "free online game", "tap game"],
    category: "GameApplication",
  },
  "/stopwatch": {
    name: "Stopwatch",
    title: "Online Stopwatch with Laps – Free Stopwatch Timer",
    description:
      "Free online stopwatch with lap times, split analysis and keyboard shortcuts. Keeps running even if you refresh the page.",
    keywords: ["online stopwatch", "stopwatch", "stopwatch with laps", "lap timer", "timer online", "stop watch", "split timer"],
    category: "UtilitiesApplication",
  },
  "/coin-flip": {
    name: "Coin Flip",
    title: "Coin Flip Online – Flip a Coin, Heads or Tails",
    description:
      "Flip a fair virtual coin with a 3D animation — heads or tails. Track stats and streaks, or flip 10 or 100 coins at once.",
    keywords: ["coin flip", "flip a coin", "heads or tails", "coin toss", "toss a coin", "virtual coin", "random coin flip", "coin flipper"],
    category: "GameApplication",
  },
  "/video-to-audio": {
    name: "Video to Audio",
    title: "Video to MP3 Converter – Extract Audio from Video Online",
    description:
      "Free video to audio converter. Extract the sound from an MP4 or other video as MP3 or WAV, trim the clip and choose the bitrate. Runs in your browser, nothing is uploaded.",
    keywords: ["video to mp3", "video to audio", "mp4 to mp3", "extract audio from video", "video to audio converter", "convert video to mp3", "video to wav", "audio extractor"],
    category: "MultimediaApplication",
  },
  "/xml-to-xsd": {
    name: "XML to XSD",
    title: "XML to XSD Generator – Create XSD Schema from XML Online",
    description:
      "Free XML to XSD converter. Upload or paste XML and get an XSD schema inferred from it, with data types, required attributes and repeating elements. Download as .xsd.",
    keywords: ["xml to xsd", "xsd generator", "generate xsd from xml", "xml schema generator", "xml to schema", "xsd from xml online"],
    category: "DeveloperApplication",
  },
  "/api-tester": {
    name: "API Tester",
    title: "API Tester Online – Free REST Client & Postman Alternative",
    description:
      "Free online API tester. Send GET, POST, PUT, PATCH and DELETE requests with params, headers, JSON or form bodies and auth, then inspect the status, headers and response — right in your browser.",
    keywords: ["api tester", "online api tester", "rest client", "postman online", "postman alternative", "http request tester", "test api online", "rest api tester", "api testing tool"],
    category: "DeveloperApplication",
  },
};

/** keywords incl. brand variants ("i need tools json reader", "ineedtools json reader", …) */
export function allKeywords(seo: ToolSeo): string[] {
  const main = seo.keywords.slice(0, 3);
  const branded = BRANDS.flatMap(b => [b + " " + seo.name.toLowerCase(), ...main.map(k => b + " " + k)]);
  return Array.from(new Set([...seo.keywords, ...branded, "free " + seo.keywords[0], seo.keywords[0] + " online"]));
}

/** Next.js metadata for a tool route — use in app/<tool>/layout.tsx */
export function toolMetadata(path: string): Metadata {
  const seo = TOOL_SEO[path];
  if (!seo) return {};
  const url = SITE + path;
  return {
    title: seo.title,
    description: seo.description,
    keywords: allKeywords(seo),
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      url,
      siteName: "iNeedTools",
      title: seo.title + " | iNeedTools",
      description: seo.description,
    },
    twitter: {
      card: "summary_large_image",
      title: seo.title + " | iNeedTools",
      description: seo.description,
    },
  };
}

/** JSON-LD (WebApplication + breadcrumb) for a tool page */
export function ToolJsonLd({ path }: { path: string }) {
  const seo = TOOL_SEO[path];
  if (!seo) return null;
  const url = SITE + path;
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": url + "#app",
        name: seo.name,
        alternateName: [seo.keywords[0], "iNeedTools " + seo.name],
        url,
        description: seo.description,
        applicationCategory: seo.category,
        operatingSystem: "Any (web browser)",
        browserRequirements: "Requires JavaScript",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        publisher: { "@id": SITE + "/#organization" },
        isPartOf: { "@id": SITE + "/#website" },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "iNeedTools", item: SITE },
          { "@type": "ListItem", position: 2, name: seo.name, item: url },
        ],
      },
    ],
  };
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />
  );
}
