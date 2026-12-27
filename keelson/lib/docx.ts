// Turns a rendered document on the page (the manual, the inspection pack)
// into a Word file the operator can edit. No library: a .docx is a zip of a
// few XML files, written here without compression.

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ── Minimal zip (stored, no compression) ────────────────────────────
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files: { name: string; data: string }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = enc.encode(f.data);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

// ── HTML to WordprocessingML ────────────────────────────────────────
interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

const SKIP = new Set(["SCRIPT", "STYLE", "BUTTON", "SVG", "svg", "IMG", "INPUT", "SELECT", "TEXTAREA", "FORM", "DIALOG", "NOSCRIPT"]);
const INLINE = new Set(["SPAN", "B", "STRONG", "I", "EM", "A", "TIME", "SMALL", "CODE", "ABBR", "SUP", "SUB", "LABEL", "MARK", "S", "U", "BR"]);

const hidden = (el: Element) => el.classList.contains("no-print") || el.classList.contains("sr") || el.getAttribute("aria-hidden") === "true";

function runs(node: Node, style: { bold?: boolean; italic?: boolean } = {}, out: Run[] = []): Run[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = (node.textContent || "").replace(/\s+/g, " ");
    if (t) out.push({ text: t, ...style });
    return out;
  }
  if (!(node instanceof Element) || SKIP.has(node.tagName) || hidden(node)) return out;
  if (node.tagName === "BR") {
    out.push({ text: "\n", ...style });
    return out;
  }
  const s = {
    bold: style.bold || ["B", "STRONG", "TH", "DT"].includes(node.tagName) || node.classList.contains("label"),
    italic: style.italic || ["I", "EM"].includes(node.tagName),
  };
  node.childNodes.forEach((c) => runs(c, s, out));
  if (node.classList.contains("label")) out.push({ text: ": " });
  else if (node.tagName === "SPAN" && node.nextSibling && node.parentElement?.classList.contains("tb__cell")) out.push({ text: " " });
  return out;
}

function runXml(r: Run) {
  const props = `${r.bold ? "<w:b/>" : ""}${r.italic ? "<w:i/>" : ""}`;
  return r.text
    .split("\n")
    .map((t, i) => `${i ? "<w:r><w:br/></w:r>" : ""}<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`)
    .join("");
}

function para(rs: Run[], opts: { style?: string; indent?: number; prefix?: string } = {}) {
  const trimmed = [...rs];
  if (trimmed.length) trimmed[0] = { ...trimmed[0], text: trimmed[0].text.replace(/^\s+/, "") };
  if (trimmed.length) trimmed[trimmed.length - 1] = { ...trimmed[trimmed.length - 1], text: trimmed[trimmed.length - 1].text.replace(/\s+$/, "") };
  const body = trimmed.filter((r) => r.text).map(runXml).join("");
  if (!body && !opts.prefix) return "";
  const pPr = `${opts.style ? `<w:pStyle w:val="${opts.style}"/>` : ""}${opts.indent ? `<w:ind w:left="${opts.indent}" w:hanging="300"/>` : ""}`;
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${opts.prefix ? runXml({ text: opts.prefix }) : ""}${body}</w:p>`;
}

const isInlineOnly = (el: Element) => Array.from(el.childNodes).every((c) => c.nodeType === Node.TEXT_NODE || (c instanceof Element && (INLINE.has(c.tagName) || SKIP.has(c.tagName) || hidden(c))));

function blocks(el: Element, depth = 0): string {
  if (SKIP.has(el.tagName) || hidden(el)) return "";
  const t = el.tagName;
  const heading: Record<string, string> = { H1: "Title", H2: "Heading1", H3: "Heading2", H4: "Heading3", H5: "Heading3" };
  if (heading[t]) return para(runs(el), { style: heading[t] });
  if (t === "UL" || t === "OL") {
    let n = 0;
    return Array.from(el.children)
      .map((li) => {
        if (li.tagName !== "LI" || hidden(li)) return "";
        n++;
        const inline: Run[] = [];
        let nested = "";
        li.childNodes.forEach((c) => {
          if (c instanceof Element && (c.tagName === "UL" || c.tagName === "OL")) nested += blocks(c, depth + 1);
          else runs(c, {}, inline);
        });
        return para(inline, { indent: 360 + depth * 360, prefix: t === "OL" ? `${n}. ` : "• " }) + nested;
      })
      .join("");
  }
  if (t === "TABLE") return table(el as HTMLTableElement);
  if (t === "BLOCKQUOTE") return para(runs(el), { style: "Quote" });
  if (isInlineOnly(el)) return para(runs(el));
  // Mixed content: text bits become their own paragraphs.
  let out = "";
  let pending: Run[] = [];
  const flush = () => {
    if (pending.length) out += para(pending);
    pending = [];
  };
  el.childNodes.forEach((c) => {
    if (c.nodeType === Node.TEXT_NODE || (c instanceof Element && INLINE.has(c.tagName))) runs(c, {}, pending);
    else if (c instanceof Element) {
      flush();
      out += blocks(c, depth);
    }
  });
  flush();
  return out;
}

function table(tb: HTMLTableElement) {
  const rows = Array.from(tb.rows).filter((r) => !hidden(r));
  if (!rows.length) return "";
  const cols = Math.max(...rows.map((r) => r.cells.length));
  // Keep the column proportions the table has on screen.
  const model = rows.find((r) => r.cells.length === cols) ?? rows[0];
  const px = Array.from(model.cells).map((c) => c.getBoundingClientRect().width || 1);
  const total = px.reduce((a, b) => a + b, 0) || cols;
  const widths = Array.from({ length: cols }, (_, i) => Math.round((10080 * (px[i] ?? total / cols)) / total));
  const w = Math.floor(10080 / cols);
  const border = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="111416"/>`).join("")}</w:tblBorders>`;
  const body = rows
    .map((r) => {
      const head = r.parentElement?.tagName === "THEAD";
      return `<w:tr>${head ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${Array.from(r.cells)
        .map((c, ci) => {
          const inner = isInlineOnly(c) ? para(runs(c, { bold: head })) : blocks(c);
          return `<w:tc><w:tcPr><w:tcW w:w="${c.colSpan > 1 ? w * c.colSpan : widths[ci] ?? w}" w:type="dxa"/>${c.colSpan > 1 ? `<w:gridSpan w:val="${c.colSpan}"/>` : ""}${head ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF0EC"/>' : ""}</w:tcPr>${inner || "<w:p/>"}</w:tc>`;
        })
        .join("")}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="fixed"/>${border}<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((x) => `<w:gridCol w:w="${x}"/>`).join("")}</w:tblGrid>${body}</w:tbl><w:p/>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="111416"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="160"/></w:pPr><w:rPr><w:b/><w:sz w:val="44"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="2" w:color="111416"/></w:pBdr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="25"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="360"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="111416"/></w:pBdr></w:pPr></w:style>
</w:styles>`;

export function docxFrom(el: Element, title: string): Blob {
  const body = blocks(el);
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    },
    {
      name: "docProps/core.xml",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title><dc:creator>Keelson</dc:creator></cp:coreProperties>`,
    },
    {
      name: "word/_rels/document.xml.rels",
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    { name: "word/styles.xml", data: STYLES },
    { name: "word/document.xml", data: doc },
  ]);
}

export function downloadDocx(el: Element | null, title: string, filename: string) {
  if (!el) return;
  const url = URL.createObjectURL(docxFrom(el, title));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
