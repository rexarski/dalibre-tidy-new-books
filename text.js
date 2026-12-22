// 简介、标题、日期、语言。纯函数，不联网。
import { CJK } from "./authors.js";

const ENT = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", mdash: "—", ndash: "–", hellip: "…", middot: "·", bull: "•" };
const MARK = { acute: "\u0301", grave: "\u0300", circ: "\u0302", uml: "\u0308", tilde: "\u0303", cedil: "\u0327", ring: "\u030a", caron: "\u030c" };
export function unesc(s) {
  return (s || "").replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+);/gi, (a, n) => ENT[n.toLowerCase()] ?? a)
    .replace(/&([a-z])(acute|grave|circ|uml|tilde|cedil|ring|caron);/gi, (_, c, m) => (c + MARK[m.toLowerCase()]).normalize("NFC"));
}
export function plain(html) {
  return unesc((html || "").replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/\s*(p|div|li|h\d)\s*>/gi, "\n\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ").replace(/<[^>]+>/g, "")).replace(/\u00a0/g, " ").replace(/\r/g, "");
}

const AD = /(https?:\/\/|www\.|公众号|微信号|扫码|扫描二维码|免费下载|下载地址|z-?lib(?:rary)?\b|libgen|sobooks|书伴|kindbook|epubw|免费赠送|QQ群|资源来自网络)/i;
const PRAISE_HEAD = /^[【\[※◎★☆●■◆\s]*(praise for|advance praise|what (people|readers|critics) are saying|reviews?\s*[::]|amazon\.com review|editorial reviews|编辑推荐|媒体推荐|名人推荐|名家推荐|推荐语|专家推荐|赞誉|各界(好评|推荐|赞誉)|推荐理由|获奖记录|作品看点|本书看点)/i;
const BODY_HEAD = /^[【\[※◎★☆●■◆\s]*(内容简介|内容介绍|内容提要|简介|about the book|synopsis|description|book description)[】\]※\s]*[::]?\s*/i;
const EN_BANNER = /(bestsell|best[- ]sell|#1 (?=new york|best|inter|national|sunday|usa|amazon|in )|national book award|pulitzer|booker prize|finalist for|winner of|longlisted|shortlisted|named (one of )?the best|best books? of|critically acclaimed|one of the best|must[- ]read|instant classic|now a major|soon to be a|starred review|book club pick)/i;
const ZH_BANNER = /(联袂|倾情|鼎力|重磅|诚意|隆重|一致|强烈|真诚)(推荐|推薦|力荐)|力荐|(推荐|推薦)(序|语|人|给|給|阅读)|(推荐|推薦)[。！!”」\s]*$|畅销|暢銷|热销|销量|榜单|榜首|豆瓣|评分|好评如潮|大奖得主|必读|必讀|口碑|现象级|年度好书|年度图书/;
// 长句里多半有正文：只剪掉这些宣传词，句子留下。
const EN_TRIM = [
  [/\b(from|by) (the )?(#1 |instant |international(ly)? |national )*((new york times|usa today|sunday times|wall street journal|washington post|amazon)[\s,&and]*)*\s*best-?selling (and [\w-]+-winning )?(author|coauthor|co-author|writer)s? (of [^,.;—–]{3,80}?(?=[,;—–])[,;]? ?)?/gi, "$1 "],
  [/(?<=^|[\s“"‘'(—–])(?<!and )(the |an? )?(#1 |instant |international(ly)? |national )*((new york times|usa today|sunday times|wall street journal|washington post|amazon)[\s,&and]*)*best-?selling (and [\w-]+-winning )?(author|coauthor|co-author|writer)s?\s+(?=[A-Z])/gi, ""],
  [/(?<=^|[\s“"‘'(—–])(#1 |instant |international(ly)? |national )*((new york times|usa today|sunday times)[\s,&and]*)*(best-?selling|critically acclaimed)[\s,]+(?!and\b)/gi, ""],
];
function dropPromo(l, zh) {
  const sents = l.match(zh ? /[^。!?！？]+[。!?！？”」』]*/g : /.+?[.!?]+["”’')*]*(?=\s|$)\s*|.+$/g) || [l];
  return sents.map((s) => {
    if (!(zh ? ZH_BANNER : EN_BANNER).test(s)) return s;
    if (s.trim().length <= (zh ? 45 : 110)) return "";
    if (zh) return s;
    const t = EN_TRIM.reduce((x, [re, to]) => x.replace(re, to), s).replace(/^\s*[a-z]/, (c) => c.toUpperCase());
    return t;
  }).join("");
}
const BIO_HEAD = /^[【\[※◎★☆●■◆\s]*(作者(简介|介绍)|译者简介|about the authors?)/i;
const isAttr = (l) => /^[*\s]*(——|—|–|―|-{1,2})\s*\S/.test(l) && l.length < 120;
const isQuote = (l) => /^[“"‘'*]/.test(l) && (/(——|—|–|--|―|\s-\s)\s*\S.{0,80}$/.test(l) || /[”"’'][*\s]*(\([^)]{2,60}\)|[A-Z][\w.\s&'*]{2,50})?\s*$/.test(l));

export function cleanDesc(raw) {
  const lines = plain(raw).split("\n").map((l) => l.trim());
  const at = lines.map((l, i) => (l ? i : -1)).filter((i) => i >= 0);
  for (let k = 0; k + 1 < at.length; k++) if (isAttr(lines[at[k + 1]]) && /^[“"‘'「『]/.test(lines[at[k]])) lines[at[k]] = "";
  const out = [];
  let skip = false;
  for (let l of lines) {
    if (!l) { if (out.length && out.at(-1) !== "") out.push(""); continue; }
    if (PRAISE_HEAD.test(l)) { skip = true; continue; }
    if (BIO_HEAD.test(l)) skip = false;
    if (BODY_HEAD.test(l)) { skip = false; l = l.replace(BODY_HEAD, "").trim(); if (!l) continue; }
    if (skip || AD.test(l) || isAttr(l) || isQuote(l)) continue;
    if (/^[^a-z\u3400-\u9fff]{12,}$/.test(l) && /[A-Z]/.test(l)) continue;                     // 全大写的横幅
    if (/^[*\s·•\-—=_.…]+$/.test(l)) continue;
    const zh = CJK.test(l);
    const kept = dropPromo(l, zh).trim();
    l = kept.replace(/\*{1,3}(?=\S)|(?<=\S)\*{1,3}/g, "").replace(/[★☆]/g, "").replace(/^[●■◆：:，,、；;\s]+/, "").replace(/[ \t]{2,}/g, " ");
    if (l.length > 1) out.push(l);
  }
  while (out.length && out.at(-1) === "") out.pop();
  return out.join("\n").replace(/([^\n])\n(?!\n|• )/g, "$1\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

const flat = (s) => s.replace(/[^\p{L}\p{N}]+/gu, "");
/** @returns {{ comments?: string, warn?: string }} */
export function tidyDesc(raw) {
  if (!raw || !raw.trim()) return {};
  const before = plain(raw), after = cleanDesc(raw);
  const messy = /<(?!\/?(p|br|em|i|b|strong|ul|ol|li|h\d)\b)[a-z]/i.test(raw) || /<[a-z]+\s[^>]*(class|style)=/i.test(raw) || /\*\*\S/.test(before);
  if (flat(before) === flat(after) && !messy) return {};
  if (flat(after).length < 30 || flat(after).length < flat(before).length * 0.3) return { warn: "简介大半像宣传语，清理后剩不下多少，没动" };
  return { comments: after };
}

export function tidyTitle(title) {
  let t = title.replace(/\s*[（(\[【]\s*(z-?lib(?:rary)?(?:\.\w+)?|1lib\.\w+|libgen[^）)\]】]*|epub|mobi|azw3|pdf|文字版|扫描版|完整版|精校版?|高清)\s*[）)\]】]/gi, "")
    .replace(/\.(epub|mobi|azw3|pdf)$/i, "");
  // 尾巴上的【一长串宣传语】
  t = t.replace(/\s*【([^】]{8,})】\s*$/u, (a, x) => (/[，。！？!,]|推荐|畅销|豆瓣|出品|得主|代表作/.test(x) ? "" : a));
  t = t.replace(/\s{2,}/g, " ").trim();
  return t || title;
}

export const fakeDate = (d) => !!d && +d.slice(0, 4) <= 200;

export function guessLang(book) {
  const s = book.title + " " + plain(book.comments || "").slice(0, 300);
  if (/[\u3040-\u30ff]{2,}/.test(s)) return "jpn";
  if (/[\uac00-\ud7af]{2,}/.test(s)) return "kor";
  if (CJK.test(book.title)) return "zho";
  return /\b(the|and|of|a|with|to|in|for)\b/i.test(s) && !/[àâçéèêëîïôûùüÿñæœäöß¿¡]/i.test(s) ? "eng" : "";
}
