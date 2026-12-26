// 不联网：NeoDB、Goodreads、Wikidata 都是假的。运行：npm test
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { parseOwn, spellings, tidyAuthors } from "../authors.js";
import { inText, isbn13, readIsbn } from "../isbn.js";
import * as L from "../lookup.js";
import { NAMES, setOwn } from "../names.js";
import { already, labelled, parseName, proper } from "../filename.js";
import { pdfInfo } from "../pdfinfo.js";
import { describe } from "../pick.js";
import { tagger } from "../tags.js";
import { cleanDesc, fakeDate, guessLang, tidyDesc, tidyTitle } from "../text.js";

const A = "9787208061644", B = "9780141439518";
const LONG = "小说讲述一个年轻人离开故乡，在陌生的城市里寻找父亲的下落，途中遇见形形色色的人，也慢慢看清了自己。";
let neo, wiki, good, asked, status;
const J = (o) => new Response(JSON.stringify(o));
globalThis.fetch = async (url) => {
  const u = new URL(url);
  asked.push(u.host);
  if (status.length) return new Response("", { status: status.shift() });
  if (u.host === "neodb.social") return J({ data: neo[u.searchParams.get("query")] || [] });
  if (u.host === "www.wikidata.org") return J({ search: wiki[u.searchParams.get("search")] || [] });
  if (u.pathname.startsWith("/book/auto_complete")) return J(good ? [{ bookId: "1", title: good.title, bookTitleBare: good.title, author: { name: good.author }, ratingsCount: 9 }] : []);
  return new Response(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { apolloState: { b: { __typename: "Book", title: good.title, details: { publisher: good.publisher, publicationTime: good.time, isbn13: good.isbn }, description: good.desc } } } } })}</script>`);
};
beforeEach(() => { neo = {}; wiki = {}; good = null; asked = []; status = []; L.forget(); L.budget(48); setOwn({}); });
const item = (title, author, pub_house, pub_year, isbn, description = "") => ({ title, author: [author], pub_house, pub_year, pub_month: 5, isbn, description });
const all = new Set(["comments", "publisher", "pubdate"]);
const fill = (b, need = all, o = {}) => L.fill({ identifiers: {}, ...b }, b.authors, need, o);
const fromFile = (title, authors, isbn) => fill({ title, authors, identifiers: { isbn } }, new Set(), { fromFile: true });

test("作者名", () => {
  const t = (...a) => tidyAuthors(a).authors;
  assert.deepEqual(t("[英] 乔治·奥威尔 著"), ["George Orwell"]);
  assert.deepEqual(t("[日] 夏目漱石"), ["夏目漱石"]);
  assert.deepEqual(t("村上春树(Haruki Murakami)"), ["村上春树"]);
  assert.deepEqual(t("某某·甲乙（Jane Example）"), ["Jane Example"]);
  assert.deepEqual(t("Austen, Jane"), ["Jane Austen"]);
  assert.deepEqual(t("William Strunk Jr."), ["William Strunk Jr."]);
  assert.deepEqual(tidyAuthors(["[美] 约翰·某某"]).unknown, ["约翰·某某"]);
  assert.deepEqual(tidyAuthors(["乔治·奥威尔"], { own: parseOwn("乔治·奥威尔=Eric Blair") }).authors, ["Eric Blair"]);
  assert.deepEqual(tidyAuthors(["JANE AUSTEN"], { spelling: spellings([{ authors: ["Jane Austen"] }, { authors: ["Jane Austen"] }]) }).authors, ["Jane Austen"]);
});

test("保留中文译名", () => {
  const t = (...a) => tidyAuthors(a, { western: "keep" });
  assert.deepEqual(t("[英] 乔治·奥威尔 著"), { authors: ["乔治·奥威尔"], unknown: [] });
  assert.deepEqual(t("某某·甲乙（Jane Example）").authors, ["某某·甲乙"]);
  assert.deepEqual(t("Jane Austen").authors, ["Jane Austen"]);
  assert.deepEqual(tidyAuthors(["乔治·奥威尔"], { western: "keep", own: parseOwn("乔治·奥威尔=George Orwell") }).authors, ["George Orwell"]);
});

test("对照表的键都是去掉标点的", () => {
  for (const [k, v] of Object.entries(NAMES)) assert.deepEqual(parseOwn(`${k}=${v}`), { [k]: v });
  assert.deepEqual(parseOwn("# 说明\n甲·乙=A B\r\n丙=C; 丁=D"), { 甲乙: "A B", 丙: "C", 丁: "D" });
});

test("标题、日期、语言", () => {
  assert.equal(tidyTitle("傲慢与偏见 (Z-Library)"), "傲慢与偏见");
  assert.equal(tidyTitle("Emma.epub"), "Emma");
  assert.equal(tidyTitle("战争与和平（卷一）"), "战争与和平（卷一）");
  assert(fakeDate("0101-01-01") && !fakeDate("1951-07-16") && !fakeDate(undefined));
  assert.equal(guessLang({ title: "雪国" }), "zho");
  assert.equal(guessLang({ title: "ノルウェイの森" }), "jpn");
});

test("简介去掉推荐语，只写明删了什么", () => {
  const body = "Two sisters inherit a lighthouse and slowly learn why their grandmother never spoke of the winter of 1932.";
  const raw = `<p>“A stunning debut.” —Some Reviewer</p><p>${body}</p>`;
  assert.equal(cleanDesc(raw), body);
  const said = describe(raw, tidyDesc(raw).comments);
  assert.match(said, /删掉[\s\S]*A stunning debut/); assert.match(said, /其余不变/); assert(!said.includes("lighthouse"));
  assert.match(describe("", body), /补上/);
  assert.match(describe(`<div class="x">${body}</div>`, body), /只清理格式/);
  assert.deepEqual(tidyDesc(body), {});
});

test("ISBN 校验和提取", () => {
  assert.equal(isbn13("0-205-30902-X"), "9780205309023");
  assert.equal(isbn13("9787208061645"), "");
  assert.equal(isbn13("0000000000000"), "");
  assert.deepEqual(inText("ISBN 978-1-4521-7041-1 (paperback) ISBN 978-1-4521-7049-7 (epub)"), ["9781452170497", "9781452170411"]);
  assert.deepEqual(inText("https://doi.org/10.1787/9789264301085-en"), []);
});

/** 不压缩的 zip，够读 EPUB 用。 */
function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, e]));
}
const epub = (...pages) => zip({
  "a.opf": `<package><manifest>${pages.map((_, i) => `<item id="p${i}" href="p${i}.xhtml"/>`).join("")}</manifest><spine>${pages.map((_, i) => `<itemref idref="p${i}"/>`).join("")}</spine></package>`,
  ...Object.fromEntries(pages.map((p, i) => [`p${i}.xhtml`, `<html><body>${p}</body></html>`])),
});

test("从 EPUB 读 ISBN", () => {
  assert.equal(readIsbn("EPUB", epub("正文", `版权 图书在版编目 ISBN 978-7-208-06164-4`)).isbn, A);
  assert.equal(readIsbn("EPUB", epub("Copyright. ISBN 9780141439518", "Also by us: ISBN 9780205309023")).isbn, B, "版权页优先于广告页");
  const set = readIsbn("EPUB", epub(...["9780141439518", "9780205309023", "9781452170411"].map((v) => "版权 ISBN " + v)));
  assert(!set.isbn); assert.match(set.why, /套装/);
  assert(!readIsbn("EPUB", epub("没有")).isbn);
});

test("联网补缺", async () => {
  neo["寻父记"] = [item("寻父记", "某作者", "某某出版社", 2007, A, LONG)];
  let r = await fill({ title: "寻父记", authors: ["某作者"] });
  assert.equal(r.metadata.publisher, "某某出版社"); assert.equal(r.metadata.pubdate, "2007-05"); assert(r.metadata.comments); assert.match(r.note, /没有 ISBN/);
  r = await fill({ title: "寻父记", authors: ["某作者"], publisher: "另一家出版社" }, new Set(["pubdate"]));
  assert(!r.metadata.pubdate); assert.match(r.note, /另一版/);
  assert.equal(await fill({ title: "寻父记", authors: ["别人"] }), null);
});

test("从书里读到的 ISBN 要核对", async () => {
  neo[A] = [item("菜谱大全", "王二", "x", 2014, A)];
  let r = await fromFile("寻父记", ["某作者"], A);
  assert(r.wrong); assert.match(r.note, /菜谱大全/);
  L.forget(); neo[A] = [item("沙海", "某作者", "x", 2014, A)];
  r = await fromFile("沙海三部曲", ["某作者"], A);
  assert(r.wrong); assert.match(r.note, /套装/);
  assert(!(await fromFile("沙海", ["某作者"], A)).wrong);
  L.forget(); neo = {};
  r = await fromFile("沙海", ["某作者"], A);
  assert(!r.wrong); assert.match(r.note, /没核对/);
});

test("Goodreads 默认不查，开了才查", async () => {
  good = { title: "Lighthouse Winter", author: "Jane Example", publisher: "Example Press", time: 1684972800000, isbn: B, desc: "Two sisters inherit a lighthouse and slowly learn why their grandmother never spoke of the winter of 1932." };
  const b = { title: "Lighthouse Winter", authors: ["Jane Example"] };
  assert.equal(await fill(b), null); assert(!asked.includes("www.goodreads.com"));
  assert.equal((await fill(b, all, { useGoodreads: true })).metadata.publisher, "Example Press");
});

test("请求：不重复查，5xx 再试一次，429 就停", async () => {
  wiki["甲·乙"] = [{ label: "A B", description: "American novelist", match: { text: "甲·乙" } }];
  assert.equal(await L.englishName("甲·乙"), "A B"); assert.equal(await L.englishName("甲·乙"), "A B"); assert.equal(asked.length, 1);
  L.forget(); status = [503]; assert.equal(await L.englishName("甲·乙"), "A B");
  L.forget(); status = [429]; await assert.rejects(L.englishName("甲·乙"), L.Budget);
  const n = asked.length; await assert.rejects(L.englishName("丙·丁"), L.Budget); assert.equal(asked.length, n);
});

test("整个流程：挑选、设置、对照文件", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tidy-")), file = join(dir, "names.txt");
  writeFileSync(file, "甲·乙=Jane Example\n");
  const book = { id: 1, title: "寻父记.epub", authors: ["[英] 甲·乙 著"], publisher: "p", pubdate: "2007-05-01", comments: `<p>★重磅推荐★</p><p>${LONG}</p>`, languages: ["zho"], identifiers: {}, tags: ["x"] };
  let picked = (f) => f.value, forms = [];
  globalThis.dalibre = {
    interactive: true, settings: { namesFile: file }, progress() {}, error: (kind, m) => Object.assign(new Error(m), { kind }),
    library: { async *books() { yield book; } },
    async form(f) { forms.push(f); return forms.length === 1 ? { checks: ["authors", "title", "comments"] } : Object.fromEntries(f.fields.map((x) => [x.key, picked(x)])); },
  };
  const { run } = await import("../main.js");
  const go = () => { forms = []; return run("chosen", { books: [book], files: {} }); };
  let r = await go();
  assert.deepEqual(r.changes[0].metadata, { title: "寻父记", authors: ["Jane Example"], comments: LONG });
  assert.match(forms[1].fields[0].options.map((o) => o.title).join("\n"), /寻父记\.epub → 寻父记[\s\S]*重磅推荐/);
  picked = (f) => f.value.filter((v) => v !== "comments");
  assert.deepEqual(Object.keys((await go()).changes[0].metadata).sort(), ["authors", "title"]);
  picked = () => []; assert(!(await go()).changes);
  dalibre.interactive = false; dalibre.settings = { western: "keep" };
  r = await go(); assert.equal(forms.length, 1); assert.deepEqual(r.changes[0].metadata.authors, ["甲·乙"]);
  dalibre.settings = { namesFile: join(dir, "没有") }; await assert.rejects(go(), { kind: "settings" });
});

test("文件名还原成书名和作者", () => {
  const p = (t) => { const r = parseName(t); return r && [labelled(r.title, r), r.authors, r.year]; };
  assert.deepEqual(p("Smith Jones IntroductionToTheTheoryOfLamps 2022"), ["Introduction to the Theory of Lamps", ["Smith", "Jones"], "2022"]);
  assert.deepEqual(p("Smith etal LearningPyTorchWithR 2ed 2020"), ["Learning PyTorch with R (2nd ed.)", ["Smith"], "2020"]);
  assert.deepEqual(p("Smith LampManual4 v1.0.2 2025"), ["Lamp Manual 4 (v1.0.2)", ["Smith"], "2025"]);
  assert.deepEqual(p("ACME 2026LampRules Issue08 2024"), ["2026 Lamp Rules (Issue 8)", ["ACME"], "2024"]);
  assert.deepEqual(p("张三 台灯之美 3ed 2020"), ["台灯之美 (3rd ed.)", ["张三"], "2020"]);
  assert.deepEqual(p("张三 Hello台灯Python版 2023"), ["Hello台灯Python版", ["张三"], "2023"]);
  assert.deepEqual(p("Deep Learning 2016"), ["Deep Learning", [], "2016"]);
  assert.equal(p("Pride and Prejudice"), null);
  assert.equal(labelled("Lamps, Second Edition", parseName("Smith LampsAndLight 2ed 2020")), "Lamps, Second Edition");
});

test("正式书名只取对得上的那段", () => {
  assert.equal(proper("Hands on Lamps", "Hands-On Lamps: A Practical Guide"), "Hands-On Lamps");
  assert.equal(proper("Lamps the Definitive Guide", "Lamps: The Definitive Guide"), "Lamps: The Definitive Guide");
  assert.equal(proper("Hands on Lamps", "lampcover-final"), "");
});

test("查重", () => {
  const lib = [
    { id: 1, title: "Learning Lamps", authors: ["Ann Smith"], formats: ["PDF"], size: 900000 },
    { id: 2, title: "Learning Lamps, Second Edition", authors: ["Ann Smith"], formats: ["EPUB"], size: 800000 },
  ];
  const at = (title, size, id = 9) => { const r = already({ id, title, authors: ["Unknown"], formats: ["PDF"], size }, parseName(title), lib); return r && [r.book.id, r.same]; };
  assert.deepEqual(at("Smith LearningLamps 2016", 900000), [1, true]);
  assert.deepEqual(at("Smith LearningLamps 2016", 5), [1, false]);
  assert.deepEqual(at("Smith LearningLamps 2ed 2020", 5), [2, false]);
  assert.equal(at("Brown LearningLamps 2016", 5), null, "作者不同");
  assert.equal(at("Smith LearningLamps 2016", 900000, 1), null, "只提示后加的那本");
});

test("PDF 自带的书名和作者", () => {
  const pdf = (info) => new Uint8Array(Buffer.from(`%PDF-1.4\n5 0 obj\n<<${info}>>\nendobj\ntrailer <</Info 5 0 R>>`, "latin1"));
  assert.deepEqual(pdfInfo(pdf("/Title (Lamps \\(2nd\\)) /Author (Smith, Ann; Bob Jones)")), { title: "Lamps (2nd)", author: "Smith, Ann; Bob Jones" });
  assert.deepEqual(pdfInfo(pdf("/Title <FEFF53F0706F> /Creator (x)")), { title: "台灯", author: "" });
  assert.deepEqual(pdfInfo(pdf("")), { title: "", author: "" });
});

test("拖进来的 PDF：查重、还原、联网补缺", async () => {
  neo["Lighthouse Winter"] = [item("Lighthouse Winter", "Jane Éxample", "\u200e Example Press", 2022, B, "Two sisters inherit a lighthouse and slowly learn why their grandmother never spoke of the winter of 1932.")];
  const raw = { authors: ["Unknown"], tags: [], identifiers: {}, languages: [], formats: ["PDF"], comments: "" };
  const lib = [{ ...raw, id: 1, title: "Learning Lamps", authors: ["Ann Smith"], size: 900000 }, { ...raw, id: 2, title: "Smith LearningLamps 2016", size: 900000 }, { ...raw, id: 3, title: "Example LighthouseWinter 2022", size: 70000 }];
  globalThis.dalibre = { interactive: false, settings: {}, progress() {}, error: (kind, m) => Object.assign(new Error(m), { kind }), library: { async *books() { yield* lib; } }, async form(f) { return Object.fromEntries(f.fields.map((x) => [x.key, x.value])); } };
  const { run } = await import("../main.js");
  const r = await run("chosen", { books: lib.slice(1), files: {} });
  assert.deepEqual(r.groups[0].books.map((b) => b.id), [2]); assert.equal(r.changes.length, 1);
  const m = r.changes[0].metadata;
  assert.equal(m.title, "Lighthouse Winter"); assert.deepEqual(m.authors, ["Jane Éxample"]); assert.equal(m.publisher, "Example Press"); assert.equal(m.pubdate, "2022-05");
});

test("标签照相似的书推荐", () => {
  const lib = [];
  for (let i = 0; i < 15; i++) lib.push({ id: i, title: `Lamp Wiring ${"abcdefghijklmno"[i]}`, authors: [], tags: i < 5 ? ["Lamps", "Read"] : ["Lamps"], comments: "wiring sockets bulbs" }, { id: 100 + i, title: `Bread Baking ${"abcdefghijklmno"[i]}`, authors: [], tags: ["Food"], comments: "flour yeast ovens" });
  const f = tagger(lib, new Set(["read"]));
  assert.deepEqual(f({ id: 999, title: "Wiring Bulbs", authors: [], comments: "" }), ["Lamps"]);
  assert.deepEqual(f({ id: 999, title: "Quantum Chromodynamics", authors: [], comments: "" }), []);
  assert.deepEqual(tagger(lib.slice(0, 5), new Set())({ id: 9, title: "Wiring", authors: [] }), []);
});
