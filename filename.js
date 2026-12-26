// 拖进来的 PDF 常常只有文件名：作者是 Unknown，书名是 "Reis Housley FundamentalsOfDataEngineering 2022"。
import { CJK, key } from "./authors.js";

export const unknown = (authors) => !(authors || []).some((a) => a.trim() && !/^(unknown|未知|佚名|anonymous)$/i.test(a.trim()));

const WHOLE = ["DEVONthink", "PyTorch", "PySpark", "JavaScript", "TypeScript", "TensorFlow", "PostgreSQL", "MySQL", "NoSQL", "SQLite", "MongoDB", "DuckDB", "GraphQL", "GitHub", "GitLab", "FastAPI", "NumPy", "SciPy", "XGBoost", "LightGBM", "MLOps", "DevOps", "LaTeX", "LangChain", "OpenAI", "ChatGPT", "PowerPoint", "YouTube", "WordPress", "iPhone", "iPad", "macOS", "iOS"];
const SMALL = /^(a|an|and|as|at|by|for|from|in|of|on|or|the|to|vs|with)$/i;

/** "FundamentalsOfDataEngineering" → "Fundamentals of Data Engineering" */
export function uncamel(s) {
  const kept = [];
  s = s.replace(new RegExp(WHOLE.join("|"), "g"), (w) => ` \u0001${kept.push(w) - 1}\u0002 `);
  s = s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/([a-z]{2})(\d)/g, "$1 $2").replace(/(\d)([A-Z][a-z])/g, "$1 $2").replace(/(\d{4})([A-Z])/g, "$1 $2");
  s = s.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[+i]).replace(/([\u3400-\u9fff])\s+|\s+(?=[\u3400-\u9fff])/g, "$1");
  return s.trim().split(/\s+/).map((w, i) => (i && SMALL.test(w) ? w.toLowerCase() : w)).join(" ");
}

const nth = (n) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");
const CAMEL = /[a-z][A-Z]|\d[A-Z][a-z]/;
/**
 * @param {string} title
 * @returns {{ title: string, authors: string[], year: string, edition: number, extra: string[] } | null} null：不像文件名
 */
export function parseName(title) {
  const words = title.replace(/_/g, " ").trim().split(/\s+/);
  let year = "", ed = 0;
  const extra = [];
  for (;;) {
    const w = words.at(-1) || "";
    let m;
    if (words.length < 2) break;
    if (!year && /^[（(]?(19|20)\d\d[）)]?$/.test(w)) year = w.replace(/\D/g, "");
    else if ((m = w.match(/^(\d{1,2})(?:st|nd|rd|th)?ed$/i))) ed = +m[1];
    else if (/^v\d+(\.\w+)*$/i.test(w)) extra.unshift(w);
    else if ((m = w.match(/^(Issue|Vol|Part)0*(\d+)$/i))) extra.unshift(`${m[1]} ${m[2]}`);
    else if (/^EarlyRelease$/i.test(w)) extra.unshift("Early Release");
    else break;
    words.pop();
  }
  const name = words.at(-1), before = words.slice(0, -1);
  const camel = words.some((w) => CAMEL.test(w));
  if (!year && !camel) return null;
  // 前面几个词是作者的姓，最后一个词是连在一起的书名
  const people = before.filter((w) => !/^(et\.?al\.?|et|al\.?|等)$/i.test(w));
  const split = CAMEL.test(name) ? people.every((w) => /^[\p{Lu}\u3400-\u9fff][\p{L}'’.-]*$/u.test(w)) : !!year && CJK.test(name) && people.every((w) => /^[\u3400-\u9fff]{2,4}$|^[A-Z][a-z]+$/.test(w));
  return { title: split ? uncamel(name) : words.map(uncamel).join(" "), authors: split ? people : [], year, edition: ed, extra };
}

/** 把文件名里的版次、版本号加回书名后面；书名里已经写了版次就不重复。 */
export function labelled(title, name) {
  if (!name) return title;
  const more = [...(name.edition && !edition(title) ? [`${nth(name.edition)} ed.`] : []), ...name.extra];
  return more.length ? `${title} (${more.join(", ")})` : title;
}

/** 正式书名里跟文件名对得上的那一段：文件名没带副标题，就不带。对不上返回 ""。 */
export function proper(guess, full) {
  full = full.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const k = key(guess), short = full.split(/\s*[:：]\s|：|\s[–—-]\s/)[0].trim();
  if (k.length < 2) return "";
  for (const t of [short, full]) if (key(t) === k) return t;
  return key(full).startsWith(k) && key(short).startsWith(k) ? short : "";
}

// ---- 库里是不是已经有了
const NUM = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8 };
const ED = /[,，:：(（]?\s*(?:(\d{1,2})(?:st|nd|rd|th)?\s*(?:ed(?:ition)?\b\.?)|(first|second|third|fourth|fifth|sixth|seventh|eighth)\s+edition|第\s*([一二三四五六七八\d]+)\s*版)\s*[)）]?/i;
const edition = (t) => { const m = t.match(ED); const v = m && (m[1] || m[2] || m[3]); return v ? +v || NUM[v.toLowerCase()] || 0 : 0; };
const bare = (t) => key(t.replace(ED, "").replace(/\s*[(（][^)）]*[)）]\s*$/, ""));

/**
 * 比 book 先加进来的同一本书。
 * @param {any} book @param {{ title: string, authors: string[], edition: number } | null} name
 * @param {any[]} library
 * @returns {{ book: any, same: boolean } | null} same：文件大小一个字节不差
 */
export function already(book, name, library) {
  const t = name?.title || book.title, k = bare(t), ed = name?.edition || edition(book.title);
  const people = (name ? name.authors : unknown(book.authors) ? [] : book.authors.map((a) => (CJK.test(a) ? a : a.split(/\s+/).pop()))).map(key).filter((x) => x.length > 1);
  let best = null, top = 0;
  for (const o of library) {
    if (o.id >= book.id) continue;
    const same = !!book.size && book.size > 50000 && o.size === book.size && o.formats.some((f) => book.formats.includes(f));
    let s = same ? 10 : 0;
    if (!same) {
      const full = bare(o.title), head = key(o.title.split(/[:：(（]/)[0]);
      const title = k.length > 1 && (full === k || head === k) ? 3 : k.length >= 10 && (full.startsWith(k) || (full.length >= 10 && k.startsWith(full))) ? 2 : 0;
      const by = o.authors.map(key).join(" "), author = people.some((p) => by.includes(p));
      const oed = edition(o.title);
      if (!title || !author || (ed && oed && ed !== oed)) continue;
      s = title + (ed === oed ? 1 : 0);
    }
    if (s > top) { top = s; best = { book: o, same }; }
  }
  return best;
}
