// 联网查资料：NeoDB、Wikidata，和默认关闭的 Goodreads。请求数有上限，查过的不再查。
import { CJK, key } from "./authors.js";
import { names as nameTable } from "./names.js";
import { isbn13 } from "./isbn.js";
import { cleanDesc, unesc } from "./text.js";

export class Budget extends Error {}
let left = 0;
export function budget(n) { left = n; }
/** @type {Map<string, string>} */
const seen = new Map();
/** 清掉查过的结果，测试用。 */
export function forget() { seen.clear(); }
/** 网页或 JSON 的原文。 @param {string} url */
async function get(url) {
  const had = seen.get(url);
  if (had !== undefined) return had;
  if (left-- <= 0) throw new Budget("requests used up");
  const ask = () => fetch(url, { headers: { Accept: "application/json, text/html" } });
  let r = await ask();
  if (r.status === 429) { left = 0; throw new Budget("rate limited"); }      // 对方嫌太快：这次不再联网，剩下的列出来下次再查
  if (r.status >= 500 && left-- > 0) { await new Promise((ok) => setTimeout(ok, 1500)); r = await ask(); }   // 多半是一时忙
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  const text = await r.text();
  if (seen.size > 500) seen.clear();
  seen.set(url, text);
  return text;
}

const head = (t) => t.split(/[:：(（【\[;；]/)[0].trim();
/** 重音不计：Gullí 和 Gulli 是同一个人。 */
const fold = (s) => key((s || "").normalize("NFD").replace(/\p{M}/gu, ""));
const last = (a) => fold((a || "").split(/\s+/).pop() || "");
const isbnOf = (b) => isbn13(b.identifiers?.isbn || b.identifiers?.isbn13 || "");
const VOLUME = /^(\d|[ivx]+$|[上中下]|[一二三四五六七八九十]$|第)/;     // 后面跟着卷号的是另一本
const sameTitle = (a, b) => {
  const [x, y] = [key(head(a)), key(head(b))].sort((p, q) => p.length - q.length);
  return !!x && (x === y || (x.length >= 4 && y.startsWith(x) && !VOLUME.test(y.slice(x.length))));
};
/** 出版社栏有时是 "理想国 | 台海出版社"：取真正的出版社。 */
const house = (s) => { const p = (s || "").replace(/[\u200e\u200f"“”]/g, "").trim().split(/\s*[丨|/]\s*/).filter(Boolean); return p.filter((x) => /出版/.test(x)).pop() || p.pop() || ""; };
/** 已经改成英文名的作者，按对照表找回中文译名，才能跟中文书目核对。 */
const zhNames = (names) => { const ks = new Set(names.map(key)); return Object.entries(nameTable()).filter(([, v]) => ks.has(key(v))).map(([k]) => k); };
const loose = (a, b) => { const x = key(a || ""), y = key(b || ""); return !!x && !!y && (x.includes(y) || y.includes(x)); };

/** 按已有的出版社、年份挑最像的版本。 */
function rank(book, c) {
  let s = 0;
  if (isbnOf(book) && isbnOf(book) === isbn13(c.isbn)) s += 10;
  if (loose(book.publisher, c.publisher)) s += 3;
  if (book.pubdate && c.date && book.pubdate.slice(0, 4) === c.date.slice(0, 4)) s += 2;
  if (key(head(c.title)) === key(head(book.title))) s += 2;
  if (c.desc) s += 0.5;
  return s;
}

async function neodb(book, names) {
  const ask = async (q) => JSON.parse(await get("https://neodb.social/api/catalog/search?category=book&query=" + encodeURIComponent(q))).data || [];
  const isbn = isbnOf(book);
  names = [...names, ...zhNames(names)];
  let items = isbn ? await ask(isbn) : [];
  const byIsbn = items.length > 0;
  if (!byIsbn) items = await ask(head(book.title));
  const list = items.map((it) => ({
    src: "NeoDB", title: it.title || it.display_title || "", author: (it.author || []).join(" "), authors: it.author || [],
    publisher: house(it.pub_house),
    date: it.pub_year ? `${it.pub_year}${it.pub_month ? "-" + String(it.pub_month).padStart(2, "0") : ""}` : "",
    isbn: it.isbn || "", desc: it.description || "",
  })).filter((c) => isbn && isbn13(c.isbn) === isbn || (sameTitle(book.title, c.title) && names.some((n) => { const k = fold(n); return k.length > 1 && fold(c.author).includes(k.length > 4 && CJK.test(n) ? k.slice(-3) : k); })));
  return list.sort((a, b) => rank(book, b) - rank(book, a))[0] || null;
}

const JUNK = /^(summary|study guide|workbook|analysis|book analysis|quicklet)|summary (of|&)|\(summary\)| by [A-Z]\w+ [A-Z]/i;
async function goodreads(book) {
  const ac = async (q) => JSON.parse(await get("https://www.goodreads.com/book/auto_complete?format=json&q=" + encodeURIComponent(q)));
  const isbn = isbnOf(book), au = last(book.authors?.[0]);
  let list = isbn ? await ac(isbn) : [];
  const byIsbn = list.length > 0;
  if (!byIsbn) {
    list = (await ac(head(book.title))).filter((x) => !JUNK.test(x.title || "") && au && fold(x.author?.name).includes(au) && sameTitle(book.title, x.bookTitleBare || x.title));
    list.sort((a, b) => (b.ratingsCount || 0) - (a.ratingsCount || 0));
  }
  if (!list.length) return null;
  const html = await get("https://www.goodreads.com/book/show/" + list[0].bookId);
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  const st = JSON.parse(m[1]).props?.pageProps?.apolloState || {};
  const b = Object.values(st).find((v) => v && v.__typename === "Book" && v.title && v.details);
  if (!b) return null;
  const d = b.details;
  return {
    src: "Goodreads", title: b.titleComplete || b.title, author: list[0].author?.name || "", authors: [], publisher: d.publisher || "",
    date: d.publicationTime ? new Date(d.publicationTime).toISOString().slice(0, 10) : "", isbn: d.isbn13 || d.isbn || "",
    desc: unesc(b['description({"stripped":true})'] || b.description || ""),
  };
}

/** ISBN 查到的是不是这本书。同一作者的另一本书也算对不上，所以书名总得沾边（繁简不同时看有多少字相同）。 */
function sameBook(book, names, c) {
  const x = key(book.title), y = key(head(c.title));
  if (y.length > 1 && (x.includes(y) || key(c.title).includes(key(head(book.title))))) return true;
  const parts = (t) => new Set(CJK.test(t) ? [...key(t)] : t.toLowerCase().match(/\p{L}{4,}/gu) || []);
  const p = parts(head(book.title));
  // 有些书名开头是丛书名（Make: …），所以整个书名也比一次
  const share = Math.max(...[head(c.title), c.title].map((t) => { const q = parts(t); return [...p].filter((w) => q.has(w)).length / Math.max(1, Math.min(p.size, q.size)); }));
  const by = fold(c.author);
  const author = [...names, ...zhNames(names)].some((n) => { const k = CJK.test(n) ? fold(n) : last(n); return k.length > 1 && by.includes(k); });
  return share >= (author ? 0.3 : 0.6);
}

const SET = /全集|作品集|套装|套裝|系列|[二三四五六七八九十]部曲|[全共][\d一二三四五六七八九十]+[册冊辑輯卷部]|box(ed)? set|trilogy|complete series/i;

/**
 * 只补缺的。没有 ISBN 时，出版社和日期必须跟已有的那一项对得上才补。
 * @param {{ fromFile?: boolean, useGoodreads?: boolean }} [o] fromFile: ISBN 是刚从书里读到的，还没核实
 * @returns {Promise<{ metadata: any, note: string, wrong?: boolean, title?: string, authors?: string[] } | null>} wrong: 这个 ISBN 是别的书的；title、authors: 查到的那本的
 */
export async function fill(book, names, need, { fromFile = false, useGoodreads = false } = {}) {
  const zh = CJK.test(book.title), isbn = isbnOf(book);
  const errors = [], found = [];
  for (const f of zh || !useGoodreads ? [neodb] : [goodreads, neodb]) {
    try { const c = await f(book, names); if (c) found.push(c); } catch (e) { if (e instanceof Budget) throw e; errors.push(String(e.message || e)); }
    const c = found[0];
    if (c && (!need.has("comments") || c.desc) && (!need.has("publisher") || c.publisher) && (!need.has("pubdate") || c.date)) break;
  }
  if (!found.length && !fromFile) return errors.length ? { metadata: {}, note: "查询出错：" + errors.join("；") } : null;
  const hit = found.find((c) => isbn && isbn13(c.isbn) === isbn);
  if (hit && !sameBook(book, names, hit)) return { metadata: {}, wrong: true, note: `ISBN ${isbn} 查到的是《${head(hit.title)}》，对不上` + (fromFile ? "，没填" : "") };
  if (hit && fromFile && SET.test(book.title) && !SET.test(hit.title) && key(hit.title) !== key(book.title)) return { metadata: {}, wrong: true, note: `像是套装，ISBN ${isbn} 查到的是《${hit.title}》，没填` };
  const md = {}, notes = [];
  if (fromFile && !hit) notes.push(`网上没查到 ISBN ${isbn}，没核对过` + (errors.length ? "（查询出错：" + errors.join("；") + "）" : ""));
  for (const c of found) {
    const exact = !!isbn && isbn === isbn13(c.isbn);
    if (need.has("comments") && !md.comments) {
      const d = cleanDesc(c.desc), hans = (d.match(/[\u3400-\u9fff]/g) || []).length;
      if (d.replace(/\s/g, "").length >= 30 && (zh ? hans > d.length * 0.3 : hans < d.length * 0.1)) md.comments = d;
    }
    const pub = !!book.publisher && loose(book.publisher, c.publisher);
    const year = !!book.pubdate && !!c.date && book.pubdate.slice(0, 4) === c.date.slice(0, 4);
    if (exact || ((!book.publisher || pub) && (!book.pubdate || !c.date || year))) {
      let took = false;
      if (need.has("publisher") && !md.publisher && c.publisher) { md.publisher = c.publisher; took = true; }
      if (need.has("pubdate") && !md.pubdate && c.date) { md.pubdate = c.date; took = true; }
      if (took && !exact) notes.push("版本没有 ISBN 可核对");
      if (!isbn && pub && year && isbn13(c.isbn)) md.identifiers = { isbn: isbn13(c.isbn) };      // 出版社和年份都一致，才敢用查到的 ISBN
      // 出版社名常有母公司、子品牌之分，年份也差得远才值得提
      if (exact && book.publisher && c.publisher && !pub && book.pubdate && c.date && Math.abs(book.pubdate.slice(0, 4) - c.date.slice(0, 4)) > 1) notes.push(`按 ISBN 查到的是 ${c.publisher} ${c.date.slice(0, 4)} 年版，跟现在写的不一样`);
    } else if ((need.has("publisher") && c.publisher) || (need.has("pubdate") && c.date)) notes.push(`${c.src} 上是另一版（${[c.publisher, c.date].filter(Boolean).join(" ")}），没填`);
  }
  const c = hit || found[0];
  return { metadata: md, note: [...new Set(notes)].join("；"), title: c?.title || "", authors: found.find((f) => f.authors.length)?.authors || [] };
}

const PERSON = /\b(writer|author|novelist|poet|journalist|essayist|playwright|philosopher|historian|scientist|economist|psychologist|biochemist|physicist|biologist|anthropologist|sociologist|professor|critic|director|artist|illustrator|photographer|actor|chef|barista|entrepreneur|politician|mathematician|linguist|translator|screenwriter|musician|cartoonist|neuroscientist|physician|theologian|activist|academic|scholar|researcher|engineer|lawyer|diplomat|born \d|b\. ?\d{4}|\d{4}\s?[–-])/i;
const WORK = /\b(article|book by|film|bibliography|episode|song|album|disambiguation|novel by|list of|TED)\b/i;
/** 中文译名 → 英文名；要求名字完全一致、是人，而且没有歧义。 */
export async function englishName(cjk) {
  const j = JSON.parse(await get("https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=zh&uselang=en&limit=7&search=" + encodeURIComponent(cjk)));
  const hits = (j.search || []).filter((x) => key(x.match?.text || "") === key(cjk) && x.label && !CJK.test(x.label) && PERSON.test(x.description || "") && !WORK.test(x.description || ""));
  const labels = [...new Set(hits.map((x) => x.label))];
  return labels.length === 1 ? labels[0] : "";
}
