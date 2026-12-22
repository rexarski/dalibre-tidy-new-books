// @ts-check
// 新书整理：先给建议，由 Dalibre 列出来，用户确认后才写入（library: "read"）。
import { readFile } from "node:fs/promises";
import { parseOwn, spellings, tidyAuthors, key } from "./authors.js";
import { fakeDate, guessLang, tidyDesc, tidyTitle } from "./text.js";
import { isbn13, readIsbn } from "./isbn.js";
import { Budget, budget, englishName, fill } from "./lookup.js";
import { setOwn } from "./names.js";
import { pick } from "./pick.js";

const RULES = [
  { value: "authors", title: "作者名：去国家括号、拆开多人、统一写法" },
  { value: "title", title: "标题：去掉 (Z-Library)、.epub、尾巴上的宣传语" },
  { value: "comments", title: "简介：去掉 HTML、广告和推荐语" },
  { value: "date", title: "日期：清掉 0101 年这种假日期" },
  { value: "language", title: "语言：没填的按内容判断" },
  { value: "isbn", title: "ISBN：没有的从书里读，用它查准版本（只在选中书时）" },
  { value: "fill", title: "联网补缺：简介、出版社、日期、英文作者名" },
];

/** @param {string} action @param {Dalibre.ActionInput} input @returns {Promise<Dalibre.ActionResult>} */
export async function run(action, input) {
  // 整个书库的动作拿不到书的文件，读不了 ISBN
  const rules = action === "recent" ? RULES.filter((r) => r.value !== "isbn") : RULES;
  const fields = /** @type {any[]} */ ([{ key: "rules", title: "整理", type: "multiselect", value: rules.map((r) => r.value), options: rules }]);
  if (action === "recent") fields.unshift({
    key: "days", title: "哪些书", type: "select", value: "30",
    options: [{ value: "7", title: "最近 7 天加的" }, { value: "30", title: "最近 30 天加的" }, { value: "90", title: "最近 90 天加的" }, { value: "0", title: "全部" }],
  });
  const a = await dalibre.form({ submit: "检查（先不写入）", remember: true, fields });
  const on = new Set(/** @type {string[]} */ (a.rules ?? []));
  if (!on.size) throw dalibre.error("invalid", "至少选一项。");

  const library = [];
  for await (const b of dalibre.library.books({ comments: action === "recent" })) library.push(b);
  const since = action === "recent" && a.days !== "0" ? Date.now() - Number(a.days) * 864e5 : 0;
  const books = action === "recent" ? library.filter((b) => !since || Date.parse(b.added || "") >= since) : input.books;
  if (!books.length) return { message: "这段时间没有新书" };

  const set = dalibre.settings, western = set.western === "keep" ? "keep" : "en", useGoodreads = set.goodreads === "true";
  let file = "";
  if (set.namesFile) try { file = await readFile(set.namesFile, "utf8"); } catch { throw dalibre.error("settings", "读不了作者名对照文件，请在插件设置里重新选。"); }
  const own = { ...parseOwn(file), ...parseOwn(String(set.names ?? "")) }, spelling = spellings(library);
  setOwn(own);
  budget(48);
  let online = on.has("fill");
  const changes = [], check = [], skipped = [], untagged = [], noIsbn = [];
  let n = 0;
  for (const book of books) {
    dalibre.progress(++n, books.length);
    /** @type {any} */ const md = {};
    const notes = [];
    let names = book.authors || [];

    if (on.has("authors")) {
      const r = tidyAuthors(book.authors || [], { own, spelling, western });
      for (const cjk of new Set(r.unknown)) {
        let en = "";
        if (online) try { en = await englishName(cjk); } catch (e) { if (e instanceof Budget) online = false; }
        if (en) r.authors = r.authors.map((x) => (x === cjk ? spelling.get(key(en)) || en : x));
        else notes.push(`没查到「${cjk}」的英文名`);
      }
      r.authors = [...new Set(r.authors)];
      names = [...names, ...r.authors];
      if (r.authors.join("\n") !== (book.authors || []).join("\n")) md.authors = r.authors;
    }
    if (on.has("title")) { const t = tidyTitle(book.title); if (t !== book.title) md.title = t; }
    if (on.has("comments")) { const d = tidyDesc(book.comments); if (d.comments) md.comments = d.comments; if (d.warn) notes.push(d.warn); }
    const fake = fakeDate(book.pubdate);
    if (on.has("date") && fake) md.pubdate = "";
    if (on.has("language") && !(book.languages || []).length) { const l = guessLang(book); if (l) md.languages = [l]; }

    const had = book.identifiers?.isbn || "", good = isbn13(had);
    let isbn = good, fromFile = false;
    if (on.has("isbn")) {
      const file = input.files?.[book.id];
      if (!good && file) try {
        const r = readIsbn(file.format, new Uint8Array(await readFile(file.path)));
        if (r.isbn) { isbn = r.isbn; fromFile = true; } else noIsbn.push({ id: book.id, note: r.why || "书里没印" });
      } catch (e) { notes.push("读不了这个文件：" + String(e?.message || e).slice(0, 60)); }
      if (isbn !== had) md.identifiers = { isbn };          // 新读到的、改成 13 位的，或清掉无效的
    }

    const need = new Set();
    if (!(book.comments || "").trim()) need.add("comments");
    if (!book.publisher) need.add("publisher");
    if (!book.pubdate || fake) need.add("pubdate");
    if (on.has("fill") && (need.size || fromFile)) {
      if (!online) skipped.push({ id: book.id });
      else try {
        const r = await fill({ ...book, identifiers: { ...book.identifiers, isbn }, title: md.title || book.title, authors: md.authors || book.authors, pubdate: fake ? "" : book.pubdate }, names, need, { fromFile, useGoodreads });
        if (r?.wrong && fromFile) delete md.identifiers;
        if (r) { Object.assign(md, r.metadata); if (r.note) notes.push(r.note); }
        const still = [["comments", "简介"], ["publisher", "出版社"], ["pubdate", "日期"]].filter(([k]) => need.has(k) && !md[k]).map(([, t]) => t);
        if (still.length) notes.push("还缺" + still.join("、"));
      } catch (e) { if (!(e instanceof Budget)) throw e; online = false; skipped.push({ id: book.id }); }
    }
    if (Object.keys(md).length) changes.push({ book: book.id, metadata: md });
    if (notes.length) check.push({ id: book.id, note: notes.join("；") });
    if (!(book.tags || []).length) untagged.push({ id: book.id });
  }

  // 有窗口时先让用户逐条挑；AI 或命令行来跑时原样返回
  const found = changes.length;
  if (found && dalibre.interactive) {
    const kept = await pick(changes, new Map(books.map((b) => [b.id, b])), new Map(check.map((c) => [c.id, c.note])));
    changes.splice(0, found, ...kept);
  }

  const groups = [];
  if (check.length) groups.push({ title: "要你看一眼", books: check });
  if (skipped.length) groups.push({ title: "这次没轮到联网，再运行一次", books: skipped });
  if (noIsbn.length) groups.push({ title: "没读到 ISBN", books: noIsbn });
  if (untagged.length) groups.push({ title: "还没打标签", books: untagged });
  const message = `看了 ${books.length} 本，${found} 本有修改建议` + (check.length ? `，${check.length} 本要你看一眼` : "");
  /** @type {Dalibre.ActionResult} */ const out = { message };
  if (changes.length) out.changes = changes;
  if (groups.length) out.groups = groups;
  return out;
}
