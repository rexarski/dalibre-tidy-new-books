// @ts-check
// 新书整理：先给建议，由 Dalibre 列出来，用户确认后才写入（library: "read"）。
import { readFile } from "node:fs/promises";
import { CJK, parseOwn, spellings, tidyAuthors, key } from "./authors.js";
import { fakeDate, guessLang, tidyDesc, tidyTitle } from "./text.js";
import { isbn13, readIsbn } from "./isbn.js";
import { Budget, budget, englishName, fill } from "./lookup.js";
import { setOwn } from "./names.js";
import { pick } from "./pick.js";
import { already, labelled, parseName, proper, unknown } from "./filename.js";
import { pdfInfo } from "./pdfinfo.js";
import { tagger } from "./tags.js";

const RULES = [
  { value: "authors", title: "作者名：去国家括号、拆开多人、统一写法" },
  { value: "title", title: "标题：去掉 (Z-Library)、.epub、宣传语；文件名还原成书名和作者" },
  { value: "comments", title: "简介：去掉 HTML、广告和推荐语" },
  { value: "date", title: "日期：清掉 0101 年这种假日期" },
  { value: "language", title: "语言：没填的按内容判断" },
  { value: "isbn", title: "ISBN：没有的从书里读，用它查准版本（只在选中书时）" },
  { value: "fill", title: "联网补缺：简介、出版社、日期、英文作者名" },
  { value: "tags", title: "标签：没打的，照书库里相似的书推荐" },
];

/** @param {string} action @param {Dalibre.ActionInput} input @returns {Promise<Dalibre.ActionResult>} */
export async function run(action, input) {
  // 整个书库的动作拿不到书的文件，读不了 ISBN
  const rules = action === "recent" ? RULES.filter((r) => r.value !== "isbn") : RULES;
  const fields = /** @type {any[]} */ ([{ key: "checks", title: "整理", type: "multiselect", value: rules.map((r) => r.value), options: rules }]);
  if (action === "recent") fields.unshift({
    key: "days", title: "哪些书", type: "select", value: "30",
    options: [{ value: "7", title: "最近 7 天加的" }, { value: "30", title: "最近 30 天加的" }, { value: "90", title: "最近 90 天加的" }, { value: "0", title: "全部" }],
  });
  const a = await dalibre.form({ submit: "检查（先不写入）", remember: true, fields });
  const on = new Set(/** @type {string[]} */ (a.checks ?? []));
  if (!on.size) throw dalibre.error("invalid", "至少选一项。");

  const library = [];
  for await (const b of dalibre.library.books({ comments: action === "recent" || on.has("tags") })) library.push(b);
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
  const changes = [], check = [], skipped = [], untagged = [], noIsbn = [], coverless = [], twins = [], maybe = [];
  let bare = 0;
  const never = String(set.skipTags ?? "").split(/[;；]/).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const suggest = on.has("tags") && books.some((b) => !(b.tags || []).length) ? tagger(library, new Set(never)) : null;
  let n = 0;
  for (const book of books) {
    dalibre.progress(++n, books.length);
    /** @type {any} */ const md = {};
    const notes = [];
    // 作者是 Unknown 的，多半是拖进来的文件：从文件名和 PDF 自带的信息里找书名、作者
    const nameless = unknown(book.authors), name = nameless ? parseName(book.title) : null;
    const twin = already(book, name, library);
    if (twin) (twin.same ? twins : maybe).push({ id: book.id, note: `已有 ${twin.book.id}《${twin.book.title}》（${twin.book.formats.join("、")}）` });
    if (twin?.same) continue;                              // 重复的，不值得再查

    const file = input.files?.[book.id];
    let bytes = null, authors = nameless ? name?.authors || [] : book.authors, title = tidyTitle(book.title), sure = !nameless;
    if (file) try { bytes = new Uint8Array(await readFile(file.path)); } catch (e) { notes.push("读不了这个文件：" + String(e?.message || e).slice(0, 60)); }
    if (nameless) {
      if (name) title = name.title;
      if (!bytes) bare++;
      if (bytes && file.format.toUpperCase() === "PDF") {
        const info = pdfInfo(bytes), t = proper(title, info.title), by = tidyAuthors([info.author.replace(/\s+and\s+/g, "; ")]).authors.filter(Boolean);
        if (t) title = t;
        if (info.author && (authors.length ? authors.some((a) => key(info.author).includes(key(a))) : t)) { authors = by; sure = true; }
      }
    }
    let names = authors;

    if (on.has("authors") && authors.length) {
      const r = tidyAuthors(authors, { own, spelling, western });
      for (const cjk of new Set(r.unknown)) {
        let en = "";
        if (online) try { en = await englishName(cjk); } catch (e) { if (e instanceof Budget) online = false; }
        if (en) r.authors = r.authors.map((x) => (x === cjk ? spelling.get(key(en)) || en : x));
        else notes.push(`没查到「${cjk}」的英文名`);
      }
      r.authors = [...new Set(r.authors)];
      names = [...names, ...r.authors];
      authors = r.authors;
      if (r.authors.join("\n") !== (book.authors || []).join("\n")) md.authors = r.authors;
    }
    if (on.has("title") && labelled(title, name) !== book.title) md.title = labelled(title, name);
    if (on.has("comments")) { const d = tidyDesc(book.comments); if (d.comments) md.comments = d.comments; if (d.warn) notes.push(d.warn); }
    const fake = fakeDate(book.pubdate);
    if (on.has("date") && fake) md.pubdate = "";
    if (on.has("language") && !(book.languages || []).length) { const l = guessLang({ ...book, title }); if (l) md.languages = [l]; }

    const had = book.identifiers?.isbn || "", good = isbn13(had);
    let isbn = good, fromFile = false;
    if (on.has("isbn")) {
      if (!good && bytes) try {
        const r = readIsbn(file.format, bytes);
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
        const r = await fill({ ...book, identifiers: { ...book.identifiers, isbn }, title, authors, pubdate: (!fake && book.pubdate) || name?.year || "" }, names, need, { fromFile, useGoodreads });
        if (r?.wrong && fromFile) delete md.identifiers;
        if (r) { Object.assign(md, r.metadata); if (r.note) notes.push(r.note); }
        if (r && !r.wrong && nameless) {
          const t = proper(title, r.title || "");
          if (t && on.has("title")) md.title = labelled(t, name);
          if (!sure && r.authors?.length && on.has("authors")) { md.authors = tidyAuthors(r.authors, { own, spelling, western }).authors; sure = true; }
        }
        if (name?.year && !md.pubdate && need.has("pubdate")) md.pubdate = name.year;
        const still = [["comments", "简介"], ["publisher", "出版社"], ["pubdate", "日期"]].filter(([k]) => need.has(k) && !md[k]).map(([, t]) => t);
        if (still.length) notes.push("还缺" + still.join("、"));
      } catch (e) { if (!(e instanceof Budget)) throw e; online = false; skipped.push({ id: book.id }); }
    }
    if (nameless && !sure && on.has("authors")) notes.push(!md.authors ? "不知道作者" : md.authors.some((x) => !CJK.test(x)) ? "作者只有文件名里的写法，可能只是姓" : "作者按文件名写的，可能不全");
    if (suggest && !(book.tags || []).length) {
      const t = twin ? twin.book.tags.filter((x) => !never.includes(x.toLowerCase())) : [];
      const tags = t.length ? t : suggest({ ...book, title: md.title || title, authors: md.authors || authors, comments: md.comments || book.comments });
      if (tags.length) md.tags = tags;
    }
    if (Object.keys(md).length) changes.push({ book: book.id, metadata: md });
    if (notes.length) check.push({ id: book.id, note: notes.join("；") });
    if (!(book.tags || []).length && !md.tags) untagged.push({ id: book.id });
    if (book.hasCover === false) coverless.push({ id: book.id });
  }

  // 有窗口时先让用户逐条挑；AI 或命令行来跑时原样返回
  const found = changes.length;
  if (found && dalibre.interactive) {
    const kept = await pick(changes, new Map(books.map((b) => [b.id, b])), new Map(check.map((c) => [c.id, c.note])));
    changes.splice(0, found, ...kept);
  }

  const groups = [];
  if (twins.length) groups.push({ title: "跟库里的文件大小一样，多半是重复的", books: twins });
  if (maybe.length) groups.push({ title: "库里可能已有，版本或格式不同", books: maybe });
  if (check.length) groups.push({ title: "要你看一眼", books: check });
  if (skipped.length) groups.push({ title: "这次没轮到联网，再运行一次", books: skipped });
  if (noIsbn.length) groups.push({ title: "没读到 ISBN", books: noIsbn });
  if (coverless.length) groups.push({ title: "没有封面", books: coverless });
  if (untagged.length) groups.push({ title: "还没打标签", books: untagged });
  const message = `看了 ${books.length} 本，${found} 本有修改建议` + (twins.length ? `，${twins.length} 本库里已有` : "") + (check.length ? `，${check.length} 本要你看一眼` : "")
    + (bare ? "。选中这些书再点“整理这些书…”，还能读 PDF 里的书名、作者和 ISBN" : "");
  /** @type {Dalibre.ActionResult} */ const out = { message };
  if (changes.length) out.changes = changes;
  if (groups.length) out.groups = groups;
  return out;
}
