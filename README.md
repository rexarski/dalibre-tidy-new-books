# Tidy New Books 新书整理

A [Dalibre](https://github.com/djyde/dalibre) plugin that tidies the metadata of newly added books, made for libraries that mix Chinese and English books. It only suggests: you tick what to keep, and nothing is written until you confirm. **Its interface is in Chinese.**

[中文](#中文) · [English](#english)

## 中文

整理新加进 Dalibre 的书。只提建议，你确认后才写入。

### 安装

在 Dalibre 里选 **插件 › 从 GitHub 安装**，填 `rexarski/dalibre-tidy-new-books`。需要 Dalibre 0.4.0 或更新。

### 用法

- **选中书 › 插件 › 整理这些书…**：只看选中的。只有这个入口能读书的文件（ISBN、PDF 自带的书名和作者），推荐用它。
- **工具 › 整理新书…**：看最近 7 / 30 / 90 天加的书，或全部。

查完先列出每本书的每处改动，不要的取消勾选。简介会写明删掉了哪几句。选好后 Dalibre 再让你确认一次（那个窗口里的简介只显示前 80 个字符，是 Dalibre 的限制）。

| 规则 | 做什么 |
|---|---|
| 作者名 | 去掉国家括号和“著/译/编”，拆开挤在一起的多个人，统一写法 |
| 标题 | 去掉 (Z-Library)、.epub 和尾巴上的宣传语；作者是 Unknown 时，把 `Reis Housley FundamentalsOfDataEngineering 2022` 这种文件名还原成书名、作者和年份 |
| 简介 | 去掉 HTML、广告、推荐语 |
| 日期 | 清掉 0101 年这种假日期 |
| 语言 | 没填的按内容判断 |
| ISBN | 没有的从书里读（EPUB、KEPUB、MOBI、AZW3、PDF），再上网核对是不是这本书 |
| 标签 | 没打的，照书库里最像的 10 本推荐，只用你已有的标签；拿不准就不推荐 |
| 联网补缺 | 缺简介、出版社、日期时去查；英文作者名查 Wikidata |

**先查重。** 跟库里已有的书文件大小一模一样的单独列出，不再整理；书名、作者相同但版本或格式不同的也会提示。插件不删书，要删请自己选中删除。

拿不准的会注明原因：ISBN 对不上或像是套装的不填；网上查不到的 ISBN 注明没核对过。扫描版 PDF、加密 PDF 和少数 Kindle 格式读不了 ISBN。

### 设置

- **西方作者的名字**：用英文名（默认），或保留中文译名。日韩和华人作者都保留汉字名。
- **英文书也查 Goodreads**：默认关。Goodreads 没有公开接口，插件读的是网页，可能不符合它的使用条款，也可能随时失效。
- **作者名对照文件**：文本文件，一行一个 `中文名=English Name`，`#` 开头的是说明。
- **作者名对照（少量）**：直接填，用分号隔开，优先于文件。
- **不推荐的标签**：表示读没读过之类的标签，默认有 Read、已读等。

英文作者名依次看：自己的对照 → 自带对照表 → 书里括号中的原名 → Wikidata。都没有就保留原样并注明。

### 隐私

书的文件只在本机读，不上传。联网时发出去的只有：书名或 ISBN（给 NeoDB；打开后也给 Goodreads），和查不到英文名的作者中文名（给 Wikidata）。一次最多 48 个请求，没轮到的会列出来，再运行一次即可。

## English

Suggests cleanups for newly added books, and writes only what you keep.

**Install:** Plugins › Install from GitHub, `rexarski/dalibre-tidy-new-books`. Needs Dalibre 0.4.0 or later.

**Use:** choose books, then Plugins › 整理这些书… (the only entry that can read ISBNs from the files), or Tools › 整理新书… for the books added in the last 7, 30 or 90 days. Untick any change you don't want, then confirm in Dalibre's own dialog.

**What it does**

- Authors: drops country brackets and role words such as 著 and 译, splits several people in one field, and uses one spelling per person.
- Titles: drops `(Z-Library)`, file extensions and trailing slogans. When the author is Unknown, turns file names such as `Reis Housley FundamentalsOfDataEngineering 2022` into a title, authors and a year.
- Duplicates: lists new books whose file is the same size as one already in the library, and other editions or formats of books you have. It never deletes anything.
- Descriptions: drops HTML, ads and blurbs, and shows exactly which sentences go.
- Dates and languages: clears placeholder dates such as year 0101, and guesses a missing language.
- ISBN: reads it from EPUB, KEPUB, MOBI, AZW3 and PDF files, then checks online that it belongs to that book.
- Tags: for untagged books, suggests tags you already use, from the ten most similar books in your library.
- Missing descriptions, publishers and dates: looks them up on NeoDB.

**Settings:** English or translated Chinese names for Western authors; a text file of your own name pairs; and Goodreads lookups, off by default because Goodreads has no public API and reading its pages may go against its terms.

**Privacy:** book files are read on your computer and never uploaded. Only titles, ISBNs and some author names are sent, to NeoDB, Wikidata and, if you turn it on, Goodreads.

## 开发 Development

```sh
npm test         # 不联网的测试 offline tests
npm run check    # 按 Dalibre 的要求检查 check against the plugin API
npm run dev      # 装进 Dalibre，保存就重新加载 live reload; needs Settings › MCP on
npm run pack     # 打包到 dist/
```

发布：改 `plugin.json` 的 `version` 和 `CHANGELOG.md`，提交后 `git tag v0.4.0 && git push origin v0.4.0`。GitHub Actions 会检查、打包并建好 release。

To release: bump `version` in `plugin.json`, commit, then push a tag of the same version.

## License

[MIT](LICENSE). `vendor/fflate.js` is part of [fflate](https://github.com/101arrowz/fflate), MIT.
