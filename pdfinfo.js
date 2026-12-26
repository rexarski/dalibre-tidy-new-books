// PDF 自带的书名和作者。很多是空的或乱写的，用之前要跟文件名核对。
import { inflateSync, unzlibSync } from "./vendor/fflate.js";
import { unesc } from "./text.js";

const latin = (u) => Buffer.from(u.buffer, u.byteOffset, u.byteLength).toString("latin1");
function utf16(s) { let o = ""; for (let i = 2; i + 1 < s.length; i += 2) o += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1)); return o; }
const text = (s) => {
  if (s.startsWith("\xfe\xff")) return utf16(s);
  if (/[\x80-\xff]/.test(s)) { const u = Buffer.from(s, "latin1").toString("utf8"); if (!u.includes("\ufffd")) return u; }
  return s;
};
function value(dict, name) {
  const at = dict.search(new RegExp(`/${name}\\s*[(<]`));
  if (at < 0) return "";
  const s = dict.slice(at + name.length + 1).trimStart();
  if (s[0] === "<") return s[1] === "<" ? "" : text((s.slice(1, s.indexOf(">")).match(/[0-9a-f]{2}/gi) || []).map((h) => String.fromCharCode(parseInt(h, 16))).join(""));
  let out = "", deep = 0;
  for (let i = 1; i < s.length && i < 3000; i++) {
    const c = s[i];
    if (c === "\\") {
      const oct = s.slice(i + 1, i + 4).match(/^[0-7]{1,3}/);
      if (oct) { out += String.fromCharCode(parseInt(oct[0], 8) & 255); i += oct[0].length; } else { const e = s[++i]; out += { n: "\n", r: "\r", t: "\t", "\n": "", "\r": "" }[e] ?? e; }
    } else if (c === "(") { deep++; out += c; } else if (c === ")") { if (!deep--) break; out += c; } else out += c;
  }
  return text(out);
}
const tidy = (s) => unesc(s).replace(/[\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim();

/** @param {Uint8Array} bytes @returns {{ title: string, author: string }} */
export function pdfInfo(bytes) {
  const raw = latin(bytes), none = { title: "", author: "" };
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(raw.slice(-4096))) return none;
  const read = (d) => ({ title: tidy(value(d, "Title")), author: tidy(value(d, "Author")) });
  let ref = null;
  for (const m of raw.matchAll(/\/Info\s+(\d+)\s+(\d+)\s+R/g)) ref = m;
  if (ref) {
    const at = raw.lastIndexOf(`\n${ref[1]} ${ref[2]} obj`), alt = at < 0 ? raw.lastIndexOf(`\r${ref[1]} ${ref[2]} obj`) : at;
    if (alt >= 0) { const r = read(raw.slice(alt, Math.min(alt + 6000, raw.indexOf("endobj", alt) + 1 || undefined))); if (r.title || r.author) return r; }
    // 压缩在对象流里
    const until = Date.now() + 4000;
    for (let i = raw.lastIndexOf("/ObjStm"); i >= 0 && Date.now() < until; i = raw.lastIndexOf("/ObjStm", i - 1)) {
      const from = raw.lastIndexOf(" obj", i), s = raw.indexOf("stream", i), e = raw.indexOf("endstream", s), dict = raw.slice(from, s);
      const n = +(dict.match(/\/N\s+(\d+)/) || [])[1], first = +(dict.match(/\/First\s+(\d+)/) || [])[1];
      if (s < 0 || e < 0 || !n || !first) continue;
      let at2 = s + 6; if (raw[at2] === "\r") at2++; if (raw[at2] === "\n") at2++;
      let d = bytes.subarray(at2, e);
      if (/FlateDecode/.test(dict)) try { d = unzlibSync(d); } catch { try { d = inflateSync(d.subarray(2)); } catch { continue; } }
      const body = latin(d), nums = body.slice(0, first).trim().split(/\s+/).map(Number);
      for (let j = 0; j < n; j++) if (nums[2 * j] === +ref[1]) return read(body.slice(first + nums[2 * j + 1], j + 1 < n ? first + nums[2 * j + 3] : undefined));
      if (i === 0) break;
    }
  }
  const x = raw.match(/<dc:title>[\s\S]{0,200}?<rdf:li[^>]*>([^<]{2,300})</), y = raw.match(/<dc:creator>([\s\S]{0,1500}?)<\/dc:creator>/);
  return { title: x ? tidy(text(x[1])) : "", author: y ? tidy(text([...y[1].matchAll(/<rdf:li[^>]*>([^<]+)</g)].map((m) => m[1]).join("; "))) : "" };
}
