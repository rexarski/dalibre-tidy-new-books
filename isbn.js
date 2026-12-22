// 从书的文件里找 ISBN：EPUB / KEPUB、MOBI / AZW3、PDF。不联网。
import { inflateSync, unzipSync, unzlibSync } from "./vendor/fflate.js";
import { unesc } from "./text.js";

const digits = (s) => s.replace(/[^0-9Xx]/g, "").toUpperCase();
/** 校验并统一成 13 位；不合法返回 ""。 */
export function isbn13(raw) {
  const s = digits(raw || "");
  if (/^97[89]\d{10}$/.test(s)) { let n = 0; for (let i = 0; i < 13; i++) n += +s[i] * (i % 2 ? 3 : 1); return n % 10 === 0 && !/^(\d)\1+$/.test(s.slice(3, 12)) ? s : ""; }
  if (/^\d{9}[\dX]$/.test(s) && !/^(\d)\1{8}/.test(s)) {
    let n = 0; for (let i = 0; i < 10; i++) n += (s[i] === "X" ? 10 : +s[i]) * (10 - i);
    if (n % 11) return "";
    const d = "978" + s.slice(0, 9); let m = 0; for (let i = 0; i < 12; i++) m += +d[i] * (i % 2 ? 3 : 1);
    return d + ((10 - (m % 10)) % 10);
  }
  return "";
}

const DASH = "[-‐‑‒–—―−－\\s·.]?";
const RE13 = new RegExp(`97[89](?:${DASH}\\d){10}(?!\\d)`, "g");
const RE10 = new RegExp(`ISBN(?:-?10)?[^0-9]{0,12}(\\d(?:${DASH}\\d){8}${DASH}[\\dXx])(?![\\d])`, "gi");
/** 一段文字里的 ISBN，电子书的排前面。 */
export function inText(text) {
  const out = [];
  const add = (raw, at) => {
    const v = isbn13(raw);
    if (!v || out.some((x) => x.v === v)) return;
    const near = text.slice(Math.max(0, at - 25), at + raw.length + 25);
    if (/ISSN/i.test(text.slice(Math.max(0, at - 12), at)) || /\/\s?$/.test(text.slice(0, at).slice(-2))) return;   // 参考文献里的 doi.org/10.1787/978…
    out.push({ v, e: /e-?book|e-?pub|electronic|digital|kindle|eISBN|e-ISBN|电子|電子/i.test(near) ? 0 : 1 });
  };
  for (const m of text.matchAll(RE13)) add(m[0], m.index);
  for (const m of text.matchAll(RE10)) add(m[1], m.index);
  return out.sort((a, b) => a.e - b.e).map((x) => x.v);
}
const COPYRIGHT = /copyright|all rights reserved|©|library of congress|cataloging|first published|图书在版编目|圖書在版編目|版权|版權|CIP|出版发行|出版社|出版時間|书号|書號|定价|定價/i;

/**
 * @param {string[]} pages 按阅读顺序
 * @returns {{ isbn?: string, why?: string }}
 */
function choose(pages, own) {
  // 版权页优先；书后广告里也有 ISBN，那是别的书的
  const strong = [], weak = [];
  for (const p of pages) { const v = inText(p); if (v.length) { if (COPYRIGHT.test(p)) strong.push(v); else if (/ISBN/i.test(p)) weak.push(v); } }
  const hits = strong.length ? strong : weak;
  // 套装：几个版权页各有各的 ISBN，挑哪个都不对
  const books = [];
  for (const v of hits) if (!books.some((b) => b.some((x) => v.includes(x)))) books.push(v);
  if (own && (!books.length || books.length > 1 || books[0].includes(own))) return { isbn: own };
  if (books.length > 2) return { why: `像是套装，书里有 ${books.length} 组 ISBN，没填` };
  if (books.length > 1 && !strong.length) return { why: "书里有几个 ISBN，分不清哪个是它的，没填" };
  if (books.length) return { isbn: books[0][0] };
  return {};
}

const dec = new TextDecoder("utf-8");
const strip = (html) => unesc(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<\/?(sup|sub|span|b|i|em|strong|a|font|small)\b[^>]*>/gi, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");

function epub(bytes) {
  const small = (f) => f.originalSize < 3e6;
  const meta = unzipSync(bytes, { filter: (f) => /\.opf$/i.test(f.name) && small(f) });
  const [opfName, opfBytes] = Object.entries(meta)[0] || [];
  let own = "", order = [];
  if (opfBytes) {
    const opf = dec.decode(opfBytes);
    for (const m of opf.matchAll(/<dc:(identifier|source)\b([^>]*)>([^<]*)</gi)) if (/isbn/i.test(m[2] + m[3]) || /^97[89]/.test(m[3].trim())) own = own || isbn13(m[3].replace(/^.*?isbn:?/i, ""));
    const base = opfName.includes("/") ? opfName.slice(0, opfName.lastIndexOf("/") + 1) : "";
    const href = {};
    for (const m of opf.matchAll(/<item\b[^>]*>/gi)) { const id = m[0].match(/\bid="([^"]*)"/), h = m[0].match(/\bhref="([^"]*)"/); if (id && h) { let x = h[1]; try { x = decodeURIComponent(x); } catch {} href[id[1]] = base + unesc(x); } }
    for (const m of opf.matchAll(/<itemref\b[^>]*\bidref="([^"]*)"/gi)) if (href[m[1]]) order.push(href[m[1]]);
  }
  const docs = unzipSync(bytes, { filter: (f) => /\.x?html?$/i.test(f.name) && small(f) });
  if (!order.length) order = Object.keys(docs).sort();
  return choose(order.filter((n) => docs[n]).map((n) => strip(dec.decode(docs[n]))), own);
}

/** PalmDOC 解压。 */
function palmdoc(d) {
  const out = new Uint8Array(8192); let n = 0;
  for (let i = 0; i < d.length && n < 8000;) {
    const c = d[i++];
    if (c >= 1 && c <= 8) for (let k = 0; k < c; k++) out[n++] = d[i++];
    else if (c < 0x80) out[n++] = c;
    else if (c >= 0xc0) { out[n++] = 32; out[n++] = c ^ 0x80; }
    else { const x = (c << 8) | d[i++], dist = (x >> 3) & 0x7ff, len = (x & 7) + 3; if (!dist || dist > n) break; for (let k = 0; k < len; k++, n++) out[n] = out[n - dist]; }
  }
  return out.subarray(0, n);
}
/** 记录末尾的附加数据要去掉。 */
function trail(rec, flags) {
  let end = rec.length;
  for (let f = flags >> 1; f; f >>= 1) if (f & 1) { let v = 0, s = 0; for (let k = 1; k <= 4; k++) { const b = rec[end - k]; v |= (b & 0x7f) << s; s += 7; if (b & 0x80) break; } end -= v; }
  if (flags & 1) end -= (rec[end - 1] & 3) + 1;
  return rec.subarray(0, Math.max(0, end));
}
function mobi(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = dv.getUint16(76);
  const at = (i) => (i < n ? dv.getUint32(78 + i * 8) : b.length);
  const r0 = at(0), comp = dv.getUint16(r0), textRecs = dv.getUint16(r0 + 8);
  let own = "", flags = 0, utf8 = true;
  if (dec.decode(b.subarray(r0 + 16, r0 + 20)) === "MOBI") {
    const len = dv.getUint32(r0 + 20); utf8 = dv.getUint32(r0 + 28) === 65001;
    if (len >= 0xe4) flags = dv.getUint16(r0 + 0xf2);
    if (dv.getUint32(r0 + 0x80) & 0x40) {
      let p = r0 + 16 + len;
      if (dec.decode(b.subarray(p, p + 4)) === "EXTH") {
        const c = dv.getUint32(p + 8); p += 12;
        for (let i = 0; i < c; i++) { const t = dv.getUint32(p), l = dv.getUint32(p + 4); if (l < 8) break; if (t === 104) own = isbn13(dec.decode(b.subarray(p + 8, p + l))); p += l; }
      }
    }
  }
  if (comp !== 1 && comp !== 2) return own ? { isbn: own } : { why: "这种 Kindle 压缩方式读不了正文" };
  const td = utf8 ? dec : latin;
  const read = (from, to) => { const parts = []; let size = 0; for (let i = from; i < to; i++) { const r = trail(b.subarray(at(i), at(i + 1)), flags); const u = comp === 2 ? palmdoc(r) : r; parts.push(u); size += u.length; } const all = new Uint8Array(size); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; } return td.decode(all); };
  const pages = (s) => s.split(/<mbp:pagebreak[^>]*>|<\/body>/i).map(strip);
  const head = Math.min(textRecs + 1, 26), tail = Math.max(head, textRecs - 8);
  return choose([...pages(read(1, head)), ...pages(tail < textRecs + 1 ? read(tail, textRecs + 1) : "")], own);
}

const latin = { decode: (u) => Buffer.from(u.buffer, u.byteOffset, u.byteLength).toString("latin1") };
const u16 = (h) => { let s = ""; for (let i = 0; i + 3 < h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return s; };
/** 字体的 ToUnicode 表。 */
function cmap(t) {
  const map = new Map();
  for (const m of t.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of m[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) map.set(x[1].toLowerCase(), u16(x[2]));
  for (const m of t.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const x of m[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
    const a = parseInt(x[1], 16), z = Math.min(parseInt(x[2], 16), a + 512), w = x[1].length;
    const list = x[4] ? [...x[4].matchAll(/<([0-9a-f]+)>/gi)].map((y) => u16(y[1])) : null;
    for (let c = a; c <= z; c++) map.set(c.toString(16).padStart(w, "0"), list ? list[c - a] || "" : String.fromCharCode(parseInt(x[3], 16) + c - a));
  }
  return map;
}
/** 取出一页的文字；map 是某个字体的编码表。 */
function pdfText(s, map) {
    const w = map ? [...map.keys()][0]?.length || 4 : 2;
    let out = "";
    for (const m of s.matchAll(/\[((?:\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]*>|[^\]()<>])*)\]\s*TJ|(\((?:\\[\s\S]|[^\\()])*\)|<[0-9a-fA-F\s]+>)\s*(?:Tj|'|")|(T\*|Td|TD|Tm|ET)\b/g)) {
      if (m[3]) { out += " "; continue; }
      const body = m[1] ?? m[2];
      for (const q of body.matchAll(/\(((?:\\[\s\S]|[^\\()])*)\)|<([0-9a-fA-F\s]+)>|(-\d{3,})/g)) {
        if (q[3]) { if (+q[3] < -200) out += " "; continue; }
        let hex = q[2] !== undefined ? q[2].replace(/\s/g, "").toLowerCase() : "";
        if (q[1] !== undefined) {
          const raw = q[1].replace(/\\([0-7]{1,3}|[\s\S])/g, (_, e) => (/^[0-7]/.test(e) ? String.fromCharCode(parseInt(e, 8) & 255) : { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "\n": "", "\r": "" }[e] ?? e));
          if (!map) { out += raw; continue; }
          for (let i = 0; i < raw.length; i++) hex += raw.charCodeAt(i).toString(16).padStart(2, "0");
        }
        if (map) for (let i = 0; i < hex.length; i += w) out += map.get(hex.slice(i, i + w)) ?? "";
        else for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      }
    }
    return out.replace(/[ \u00a0]+/g, " ");
}
const PDF_MS = 12000;
function pdf(b) {
  const until = Date.now() + PDF_MS, raw = latin.decode(b);
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(raw.slice(-4096))) return { why: "PDF 加了密，读不了 ISBN" };
  const weak = [];
  const test = (t) => {
    if (!/97[89]|ISBN/i.test(t)) return "";
    const v = inText(t);
    if (v.length && COPYRIGHT.test(t)) return v[0];
    if (v.length) weak.push(t);
    return "";
  };
  const contents = [], maps = [], tail = [];
  let late = false;
  for (let at = raw.indexOf("stream"); at >= 0; at = raw.indexOf("stream", at + 6)) {
    if (Date.now() > until) { late = true; break; }
    if (raw.slice(at - 3, at) === "end") continue;
    let dict = raw.slice(Math.max(0, at - 1200), at);
    dict = dict.slice(Math.max(0, dict.lastIndexOf(" obj")));
    let start = at + 6; if (raw[start] === "\r") start++; if (raw[start] === "\n") start++;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    at = end + 3;
    if (end - start > 400000 || /\/Image|\/FontFile|\/Length1|\/XRef|\/ObjStm|DCTDecode|JPXDecode|JBIG2|CCITT|\/Metadata|\/OutputIntent/.test(dict)) continue;
    let d = b.subarray(start, end);
    if (/FlateDecode/.test(dict)) { try { d = unzlibSync(d); } catch { try { d = inflateSync(d.subarray(2)); } catch { continue; } } } else if (/\/Filter/.test(dict)) continue;
    const t = latin.decode(d);
    if (t.includes("begincmap")) { if (maps.length < 25) maps.push(cmap(t)); continue; }
    if (!/\bBT\b/.test(t)) continue;
    const page = contents.length < 40;
    if (page) contents.push(t); else { tail.push(t); if (tail.length > 12) tail.shift(); }
    const v = test(pdfText(t, null));
    if (v) return { isbn: v };
  }
  for (const c of [...contents, ...tail]) for (const m of [null, ...maps]) {
    if (Date.now() > until) { late = true; break; }
    const v = test(pdfText(c, m));
    if (v) return { isbn: v };
  }
  if (weak.length) return choose([...new Set(weak)], "");
  return late ? { why: "PDF 太大，没在限定时间里找到 ISBN" } : contents.length < 3 ? { why: "PDF 像是扫描件，没有文字可读" } : {};
}

/** @param {{ format: string }} file @param {Uint8Array} bytes @returns {{ isbn?: string, why?: string }} */
export function readIsbn(format, bytes) {
  const f = format.toUpperCase().replace(/^ORIGINAL_/, "");
  if (f === "EPUB" || f === "KEPUB") return epub(bytes);
  if (f === "MOBI" || f === "AZW" || f === "AZW3") return mobi(bytes);
  if (f === "PDF") return pdf(bytes);
  return {};
}
