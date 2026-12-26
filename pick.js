// 写入前逐条挑：每本书一栏，每处改动一个勾，简介写明删了哪几句。
import { CJK } from "./authors.js";
import { plain } from "./text.js";

const NAMES = { title: "标题", authors: "作者", publisher: "出版社", pubdate: "日期", languages: "语言", identifiers: "ISBN", comments: "简介", tags: "标签" };
const flat = (s) => s.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
const show = (v) => (Array.isArray(v) ? v.join("、") : v && typeof v === "object" ? v.isbn || "" : String(v || "")) || "（空）";

/** a 里有、b 里没有的句子，挨着的连成一段。 */
function missing(a, b) {
  const have = flat(b), out = [];
  let run = "";
  const end = () => { if (run.trim()) out.push(run.trim()); run = ""; };
  for (const line of a.split("\n")) {
    for (const s of line.match(/[^.!?。！？…]+[.!?。！？…]*["”’」』)）]*\s*|[^\s]+\s*/gu) || []) {
      const f = flat(s);
      if (!f) { if (run) run += s; } else if (have.includes(f)) end(); else run += s;
    }
    if (run) run += " ";
  }
  end();
  return out;
}

/** 简介改了什么，全文写出来，不截断。 */
export function describe(before, after) {
  const old = plain(before || "").trim();
  if (!old) return `简介：补上\n${after}`;
  const gone = missing(old, after), added = missing(after, old);
  if (!gone.length && !added.length) return "简介：只清理格式，文字不变";
  return [
    gone.length ? "简介：删掉\n" + gone.map((s) => (CJK.test(s) ? `「${s}」` : `[ ${s} ]`)).join("\n") : "简介：",
    added.length ? "改成\n" + added.map((s) => (CJK.test(s) ? `「${s}」` : `[ ${s} ]`)).join("\n") : "",
    "其余不变",
  ].filter(Boolean).join("\n");
}

export function line(field, book, value) {
  if (field === "comments") return describe(book.comments, value);
  if (field === "pubdate") return `日期：${show((book.pubdate || "").slice(0, 10))} → ${show(value)}`;
  return `${NAMES[field] || field}：${show(book[field])} → ${show(value)}`;
}

const PAGE = 20;      // 一个表单最多 24 栏
/**
 * @param {{ book: number, metadata: any }[]} changes
 * @param {Map<number, any>} books
 * @param {Map<number, string>} notes
 * @returns {Promise<{ book: number, metadata: any }[]>} 勾着的
 */
export async function pick(changes, books, notes) {
  const out = [], pages = Math.ceil(changes.length / PAGE);
  for (let p = 0; p < pages; p++) {
    const part = changes.slice(p * PAGE, (p + 1) * PAGE);
    const a = await dalibre.form({
      submit: p + 1 < pages ? "下一页" : "选好了",
      note: pages > 1 ? `第 ${p + 1}/${pages} 页，不要的取消勾选` : "不要的取消勾选",
      fields: part.map((c) => {
        const book = books.get(c.book), keys = Object.keys(c.metadata), note = notes.get(c.book);
        return { key: "b" + c.book, title: book.title + (note ? `（留意：${note}）` : ""), type: "multiselect", value: keys, options: keys.map((k) => ({ value: k, title: line(k, book, c.metadata[k]) })) };
      }),
    });
    for (const c of part) {
      const on = /** @type {string[]} */ (a["b" + c.book] ?? []);
      const metadata = Object.fromEntries(Object.entries(c.metadata).filter(([k]) => on.includes(k)));
      if (on.length) out.push({ book: c.book, metadata });
    }
  }
  return out;
}
