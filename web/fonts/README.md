# web/fonts/

界面用的离线字体子集：四款字体、四个文件。插件完全离线，`web/` 一律经本地 `@font-face` 引用它们，不得出现任何在线字体服务的域名。
许可：四款都是 SIL Open Font License 1.1，逐个版权行见 `REUSE.toml`，说明与改名依据见 `THIRD-PARTY-NOTICES.md`。

| 文件 | 来源 | 字形数 | 字节数 | 用途 |
| --- | --- | --- | --- | --- |
| `SpaceGrotesk.woff2` | Space Grotesk，固定到 wght=600 | 354 | 19200 | 品牌名与大读数 |
| `RinneSans.woff2` | Source Sans 3，可变字体，字重轴收窄到 400 到 600，改名 | 355 | 47744 | 全部词语与句子：正文、标题、小标、标签、胶囊、按钮 |
| `RinneMono.woff2` | DM Mono Medium，改名 | 320 | 17480 | 数值与紧跟的单位、刻度、版本号 |
| `NotoSansSC.woff2` | Noto Sans SC，字重轴收窄到 300 到 700 | 4178 | 1072200 | 汉字与全角标点，三条字体栈共同的内嵌回退 |

字形数是 cmap 里的码位数；字节数是 `scripts/fetch_fonts.py` 当前产出的大小，重跑后在同一个 PR 里更新这张表。

单行状态文字与读数里的数值经 `web/shared/value-text.js` 包等宽；成段说明与 toast 里的数字跟正文，完整的单位词（samples、échantillons）留在 Rinne Sans。

## 命名

Rinne Sans 派生自 Source Sans 3，Rinne Mono 派生自 DM Mono。Source Sans 3 的保留字体名是「Source」，按 OFL-1.1 第 3 条，
改过的版本不得用含这个词的名字分发，所以改名是许可要求；DM Mono 没有保留字体名，改名是为了让 CSS 族名不随上游字体变。
`name` 表的 nameID 1、3、4、6、16、17（可变字体另有 nameID 25，具名实例的 PostScript 名前缀）、文件名和 CSS 族名都是
Rinne Sans 与 Rinne Mono，样式名按默认实例写（Rinne Sans 是 Regular，Rinne Mono 是 Medium），
别的 `name` 记录里残留的上游族名与保留字体名一并清掉。
版权、商标声明、许可证声明与网址（nameID 0、7、13、14）原样保留，按 OFL-1.1 第 2 条随分发物带走。
`scripts/check-font-names.py` 检查这些，包括 `name` 表里除 nameID 0（版权行，本身带保留字体名声明）与 nameID 7（商标声明）外不得再出现上游族名与保留字体名（13、14 也不行），以及 nameID 0 与 `REUSE.toml` 的登记一致。

## 字符集

字符集宽覆盖，让页面实现时不必因为缺字回头改字体。拉丁字体的三个文件拿到全部非汉字字符，Noto Sans SC 拿到全集：

1. `web/` 下 js、mjs、html、css 去掉注释后出现的全部非 ASCII 字符（上屏文本的真实来源）；
2. `charset-handoff.txt`：设计交接包三语词条用到的全部字符；
3. GB 2312 一级汉字 3755 字，覆盖通用规范汉字一级 3500 字的绝大部分常用字；
4. ASCII 可打印字符、Latin-1 补充、拉丁扩展 A；
5. 兜底字符：弯引号、破折号、省略号、窄不换行空格、箭头、数学符号、中日韩标点、全角形式。

汉字只覆盖上面的集合：GB 2312 一级汉字是通用规范汉字一级 3500 字的近似（3755 字，覆盖绝大部分常用字），
不是它的精确超集。集合之外的字（例如用户的轨道名或预设名里的生僻字）不会出方块：三条字体栈在 Noto Sans SC 之后
依次回退到 `-apple-system`、`"PingFang SC"`、`system-ui`、`"Segoe UI"`、`"Microsoft YaHei"`，即宿主系统自带的中文字体
（Rinne Mono 一栈在 Noto 之后是 `ui-monospace`、`"Cascadia Code"`、`Consolas`、`monospace`，等宽字体里没有的汉字由系统再回退），
所以回退显示的是系统字体的字形，字重和字形风格与内嵌字体略有差异。

Noto Sans SC 自己没有的字符（例如拉丁扩展 A 里的一部分）由前面的拉丁字体提供，三条字体栈都是「拉丁族、Noto Sans SC、系统字体」。

法语排版用窄不换行空格 U+202F。Source Sans 3 自带这个字形（400 到 600 都是 0.12 em），原样保留；另外三款没有，
`fetch_fonts.py` 把它指向细空格（没有就指向不换行空格）的字形，这样宽度在整条字体栈里是确定的。
Space Grotesk 有细空格；DM Mono 没有，指向不换行空格，和普通空格一样宽。

## 字重

字重合同只有这几条：Space Grotesk 600；Rinne Sans 400 到 600（界面实际请求 400、500、600）；Rinne Mono 500；Noto Sans SC 300 到 700。
`tokens.css` 里 `@font-face` 声明的区间比实际内嵌的字重宽，是为了让区间内的字重请求落到内嵌字形而不是整族回退：
Rinne Sans 声明 300 到 700，请求的字重直接落到字重轴上，300 渲染成轴下端的 400，700 渲染成轴上端的 600；
Rinne Mono 的 400 到 500 落到 500。配合 `font-synthesis: none`，缺字重时宁可走字体栈，也不合成伪粗体。

## 行高

Rinne Sans 的升部、降部与行间距（`hhea` 与 `OS/2` 的 typo 值）由 `fetch_fonts.py` 改成 950、−250、0（单位 1000），
`USE_TYPO_METRICS` 置位。界面多数元素的行高是 `normal`，一行里拉丁字体与 Noto Sans SC 混排时行高取两者度量的较大值；
Source Sans 3 原本的度量（1024、−400）会让中文界面每一行高出约 0.11 em，这里改成与上一款拉丁字体相同的值，中文版式因此不动。
win 度量（裁切边界）不改，字形不会被截。

## 重新生成

只在字符覆盖检查（`scripts/check-font-coverage.py`）报红时，在能联网的开发机上运行；禁止手改 woff2：

```
python scripts/fetch_fonts.py
```

需要 `fontTools` 与 `brotli`。脚本从 google/fonts 的同一个钉死的提交下载上游字体并校验 sha256，同样的输入产出逐字节相同的文件。
已经下载好源文件时可以用 `--source-dir 目录` 离线重跑。网络不通又必须改词条时，先让词条用现有字符集里有的字，
网络恢复后再重跑本脚本。
