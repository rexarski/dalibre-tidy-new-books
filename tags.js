// 标签：看书库里最像的几本书打了什么标签，照着推荐。只用已有的标签，不造新的。
import { key } from "./authors.js";
import { plain } from "./text.js";

// 看最像的 10 本；太不像就不推荐；标签要占到将近一半的票
const K = 10, MIN = 0.08, SHARE = 0.45;
const STOP = new Set("the and for with that this from are was were has have had his her its their they you your our who whom which what when where how why not but all can will into about than then them she him out more most one two new book books author reader readers also been over only through between these those such other some any each every first world story life time work edition guide using use learn learning".split(" "));
/** @param {any} book @returns {string[]} 书名里的词算三次 */
function words(book) {
  const cut = (s) => {
    const out = [];
    for (const w of s.toLowerCase().match(/[a-z][a-z+#]{2,}/g) || []) if (!STOP.has(w)) out.push(w.replace(/(?<=\w{3})s$/, ""));
    for (const run of s.match(/[\u3400-\u9fff]{2,}/g) || []) for (let i = 0; i + 1 < run.length; i++) out.push(run.slice(i, i + 2));
    return out;
  };
  const t = cut(book.title);
  return [...t, ...t, ...t, ...cut(plain(book.comments || "").slice(0, 1500))];
}

/**
 * @param {any[]} library 带简介的全部书
 * @param {Set<string>} never 不推荐的标签（小写），比如“已读”
 * @returns {(book: any) => string[]} 拿不准时返回空的
 */
export function tagger(library, never) {
  const docs = [], df = new Map(), by = new Map();
  for (const b of library) {
    const tags = (b.tags || []).filter((t) => !never.has(t.toLowerCase()));
    if (!tags.length) continue;
    const n = new Map();
    for (const w of words(b)) n.set(w, (n.get(w) || 0) + 1);
    for (const w of n.keys()) df.set(w, (df.get(w) || 0) + 1);
    const d = { id: b.id, tags, n, authors: (b.authors || []).map(key) };
    docs.push(d);
  }
  const idf = (w) => Math.log((docs.length + 1) / ((df.get(w) || 0) + 0.5));
  for (const [i, d] of docs.entries()) {
    let len = 0;
    for (const [w, c] of d.n) { const v = (1 + Math.log(c)) * idf(w); len += v * v; if (!by.has(w)) by.set(w, []); by.get(w).push([i, v]); }
    d.len = Math.sqrt(len) || 1;
  }
  return (book) => {
    if (docs.length < 20) return [];
    const n = new Map(), score = new Map();
    for (const w of words(book)) n.set(w, (n.get(w) || 0) + 1);
    let len = 0;
    for (const [w, c] of n) { const v = (1 + Math.log(c)) * idf(w); len += v * v; for (const [i, u] of by.get(w) || []) score.set(i, (score.get(i) || 0) + u * v); }
    len = Math.sqrt(len) || 1;
    const people = new Set((book.authors || []).map(key));
    const near = [...score].filter(([i]) => docs[i].id !== book.id).map(([i, s]) => [docs[i], s / len / docs[i].len + (docs[i].authors.some((a) => people.has(a)) ? 0.15 : 0)]).sort((a, b) => b[1] - a[1]).slice(0, K);
    let all = 0; const vote = new Map();
    for (const [d, s] of near) { all += s; for (const t of d.tags) vote.set(t, (vote.get(t) || 0) + s); }
    if (!near.length || near[0][1] < MIN) return [];
    return [...vote].filter(([, s]) => s / all >= SHARE).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t);
  };
}
