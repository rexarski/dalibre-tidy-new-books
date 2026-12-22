// 作者名：去国家括号、拆开多人、统一写法。纯函数，不联网。
import { NAMES } from "./names.js";

export const CJK = /[\u3400-\u9fff]/;
const KANA = /[\u3040-\u30ff]/;
export const key = (s) => s.normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
const latinKey = (s) => key(s.normalize("NFD").replace(/\p{M}/gu, ""));

const OPEN = "[\\[〔【（(［]", CLOSE = "[\\]〕】）)］]";
const EAST = "日本?|韩国?|韓國?|朝鲜|朝鮮|中国?|中國|台湾|臺灣|香港|古代|先秦|春秋|战国|戰國|秦|汉|漢|东汉|西汉|三国|晋|东晋|西晋|南朝宋|南朝梁|南朝|北魏|北齐|隋|唐|五代|宋|北宋|南宋|辽|金|元|明|清|民国";
const WEST = "美国?|美國|英国?|英國|法国?|法國|德国?|德國|意(?:大利)?|俄国?|俄罗斯|苏联?|蘇聯|白俄(?:罗斯)?|奥(?:地利)?|澳(?:大利亚)?|澳洲|加(?:拿大)?|西(?:班牙)?|葡(?:萄牙)?|荷(?:兰)?|比(?:利时)?|瑞士|瑞典|挪(?:威)?|丹(?:麦)?|芬(?:兰)?|冰岛|爱尔兰|波(?:兰)?|捷(?:克)?|匈(?:牙利)?|罗马尼亚|罗|保加利亚|希腊|古希腊|古罗马|以(?:色列)?|土(?:耳其)?|印度?|伊朗|埃及|南非|尼日利亚|哥伦比亚|智利|阿根廷|秘鲁|墨西哥|巴西|古巴|牙买加|新西兰|乌克兰|立陶宛|塞尔维亚|克罗地亚|黎巴嫩|叙利亚|阿富汗|巴基斯坦|越南|泰国?";
const COUNTRY = new RegExp(`${OPEN}\\s*(?:(${EAST})|(${WEST}))\\s*${CLOSE}`, "u");
const COUNTRY_SPLIT = new RegExp(`(?=${OPEN}\\s*(?:${EAST}|${WEST})\\s*${CLOSE})`, "u");
const ROLE_PAREN = new RegExp(`${OPEN}\\s*(?:讲述|口述|笔录|整理|编著|主编|原著|著|译|编|绘|导读|校订|注释)\\s*${CLOSE}`, "gu");
const ROLE_END = /\s*(?:编著|主编|原著|等著|等编|著|译|编|绘)$/u;
const EDITOR = /\s*[（(](?:eds?|edt|editors?|trans(?:lator)?|aut)\.?[）)]/gi;
const DEGREE = /,?\s+(?:M\.?D\.?|R\.?N\.?|Ph\.?\s?D\.?|Psy\.?D\.?|M\.?B\.?A\.?)(?=$|,)/g;

function commas(s) {
  if (!/[,，]/.test(s)) return [s];
  const parts = s.split(/\s*[,，]\s*/).filter(Boolean);
  if (parts.length < 2) return parts;
  if (parts.every((p) => CJK.test(p))) return parts;
  if (parts.length === 2 && !CJK.test(s)) {
    if (/^(jr|sr)\.?$/i.test(parts[1])) return [`${parts[0]} ${parts[1]}`];
    if (!/\s/.test(parts[0]) && parts[1].split(/\s+/).length <= 3) return [`${parts[1]} ${parts[0]}`];   // Last, First
  }
  return parts.every((p) => /\s/.test(p)) ? parts : [s];     // 拿不准就不拆
}

/** 一个作者字段 → 若干 { name, country: "east" | "west" | "" } */
function split(raw) {
  let s = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  const manyRoles = /[;；|]/.test(s) || /\s(?:著|译|编|绘|主编|编著)(?=\s|$)/u.test(s);
  s = s.replace(ROLE_PAREN, ";").replace(/\s(?:编著|主编|著|译|编|绘)(?=\s|$)/gu, ";").replace(EDITOR, "").replace(DEGREE, "");
  const out = [];
  for (let chunk of s.split(/\s*(?:[;；|、]|\s&\s)\s*/)) {
    for (let p of chunk.split(COUNTRY_SPLIT)) {
      const m = p.match(COUNTRY);
      const country = m ? (m[1] ? "east" : "west") : "";
      p = p.replace(COUNTRY, " ").trim();
      if (manyRoles) p = p.replace(ROLE_END, "").trim();
      p = p.replace(/\s*等$/u, "").trim();
      if (!p) continue;
      // 括号里的逗号（"Siegel,D.J."）不参与拆分
      const held = [];
      const masked = p.replace(/[（(][^）)]*[）)]/g, (x) => `\u0001${held.push(x) - 1}\u0002`);
      for (let q of commas(masked)) {
        q = q.replace(/\u0001(\d+)\u0002/g, (_, i) => held[+i]).trim();
        const toks = q.split(" ");
        if (toks.length > 1 && toks.every((t) => /^[\u3400-\u9fff]{3,5}$/.test(t))) for (const t of toks) out.push({ name: t, country });
        else if (q) out.push({ name: q, country });
      }
    }
  }
  return out;
}

/** 把 "柳原汉雅（Hanya Yanagihara）" 这类分成中文和拉丁两部分。 */
function halves(name) {
  if (!CJK.test(name)) return { cjk: "", latin: name, first: false };
  let latin = "";
  let cjk = name.replace(/[（(]([^）)]*)[）)]/g, (all, inner) => {
    if (!CJK.test(inner) && /[A-Za-z]/.test(inner)) { latin = inner.trim(); return ""; }
    return all;
  });
  let first = false;
  const m = cjk.match(/^([\p{Script=Latin}.'’\- ]*\p{Ll}{2}[\p{Script=Latin}.'’\- ]*?)\s*(?=[\u3400-\u9fff])|\s([\p{Script=Latin}.'’\- ]*\p{Ll}{2}[\p{Script=Latin}.'’\- ]*)$/u);
  if (m) { first = !!m[1]; latin = latin || (m[1] || m[2]).trim(); cjk = cjk.replace(m[0], ""); }
  if (/,/.test(latin) || !/\s/.test(latin)) { latin = ""; first = false; }     // 只有姓，或 "Siegel,D.J."
  return { cjk: cjk.trim(), latin, first };
}

export function parseOwn(text) {
  const own = {};
  for (const line of (text || "").split(/[;；\n]/)) {
    const i = line.indexOf("=");
    if (i > 0 && line.slice(i + 1).trim()) own[key(line.slice(0, i))] = line.slice(i + 1).trim();
  }
  return own;
}

/**
 * @param {string[]} authors
 * @param {{ own?: Record<string,string>, spelling?: Map<string,string>, western?: string }} o spelling: 书库里已有的拉丁名写法；western: "en" 西方作者用英文名，"keep" 保留中文译名
 * @returns {{ authors: string[], unknown: string[] }} unknown: 需要去查英文名的中文译名
 */
export function tidyAuthors(authors, { own = {}, spelling = new Map(), western = "en" } = {}) {
  const out = [], unknown = [];
  for (const raw of authors) {
    if (raw.trim() === "等") continue;
    for (const { name, country } of split(raw)) {
      const { cjk, latin, first } = halves(name);
      let res;
      const k = key(cjk);
      const named = cjk && (own[k] || (western === "en" && NAMES[k]));
      if (named) res = named;
      else if (!cjk) {
        res = latin.replace(/^Dr\.?\s+/i, "").trim() || name;
        res = own[key(res)] || spelling.get(latinKey(res)) || res;
      } else if (western !== "en" || country === "east" || KANA.test(cjk)) res = cjk;
      else if (latin && (first || country === "west" || /[·•．・‧]/.test(cjk))) res = spelling.get(latinKey(latin)) || latin;
      else {
        res = cjk;
        if (country === "west" || /[·•．・‧]/.test(cjk) || latin) unknown.push(cjk);
      }
      if (res && !out.some((x) => latinKey(x) === latinKey(res))) out.push(res);
    }
  }
  return { authors: out.length ? out : authors, unknown };
}

/** 书库里同一个拉丁名有几种写法时，用最常见的那种。 */
export function spellings(books) {
  const count = new Map();
  for (const b of books) for (const a of b.authors || []) if (!CJK.test(a) && !/[,;|]/.test(a)) {
    const k = latinKey(a); if (!count.has(k)) count.set(k, new Map());
    const m = count.get(k); m.set(a, (m.get(a) || 0) + 1);
  }
  const out = new Map();
  for (const [k, m] of count) out.set(k, [...m].sort((x, y) => y[1] - x[1])[0][0]);
  return out;
}
