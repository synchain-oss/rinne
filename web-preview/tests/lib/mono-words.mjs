// SPDX-License-Identifier: GPL-3.0-or-later
//
// 「等宽只给数值」的量尺（适配冒烟与缩放菜单冒烟共用）：界面上凡落在等宽字体（--ff-mono 的第一个族）里的可见文字，
// 去掉数值、带数的单位、版本号与符号之后，不得再剩下词语。词语一律 Rinne Sans；句子里的数值由
// web/shared/value-text.js 包成 <span class="sc-val">，这里只看等宽的那些文字节点，以及收起的原生下拉里画出来的选中项。
//
// 按形状放行（形状本身没有歧义：都带数字或不含字母）：
//   数值      带正负号、小数点或千分位的数，分数（1/8），乘号与加减号前缀（×12、+1），∞；
//   带数的单位  数值后面隔零个或一个空格紧跟的单位（value-text.js 的 UNITS，与包 span 的那份同源）；单独出现的单位不算；
//   版本号    v0.10.12、0.0.0-preview 这类语义版本（预发布后缀算版本号的一部分）；
//   符号      破折号、间隔点、斜线、括号、冒号、星号等不含字母的字符。
// 按节点用途放行（只认所在元素的位置，不认文字长得像什么；见 MONO_KINDS）：
//   group     组选择胶囊里的单个组字母 A 到 H；
//   unit      本来就只写一个单位的节点（延迟大读数旁的「ms」）：整段必须恰好是一个单位；
//   build     关于页「构建号」那个数值 span：7 到 40 位小写十六进制，可以全是字母（abcdefa）；别处出现的十六进制串就是词。
// 去完之后还有任何字母（单个字母也算：à、L、A），就算词语。
//
// 本模块在 Node 里 import；collectMonoTexts 的源码会原样送进页面求值，所以它不能引用函数外的任何变量，
// 节点用途表 MONO_KINDS 由调用方作为第三个参数带进去。

import { UNITS } from "../../../web/shared/value-text.js";
import { GROUP_LETTERS } from "../../../web/shared/group-pills.js";

/** 节点用途表：sel 是所在元素（或祖先）的选择器，kind 见文件头。新增一类用途要同时补 wordsLeft 的判据与用例。 */
export const MONO_KINDS = Object.freeze([
    Object.freeze({ kind: "group", sel: ".rn-group__letter" }),
    Object.freeze({ kind: "unit", sel: ".in-dly__unit" }),
    Object.freeze({ kind: "build", sel: ".rn-about__build .sc-val" }),
]);

/**
 * 页内求值：收集落在等宽字体里的可见文字。返回 { mono, items }：mono 是等宽族名，
 * items 是 [{ where, text, kind }]（where 是所在元素的类名，便于定位；kind 是节点用途，没有就是空串）。
 * 文字节点只取 SHOW_TEXT；<option> 里的文字不上屏（弹层由浏览器画），收起的 <select> 画出来的是选中项，单独按 select 收。
 */
export function collectMonoTexts(doc, win, kinds = []) {
    const first = (v) => String(v).split(",")[0].replace(/["']/g, "").trim();
    const mono = first(win.getComputedStyle(doc.documentElement).getPropertyValue("--ff-mono"));
    const items = [];
    if (!mono) return { mono, items };
    const kindOf = (e) => {
        for (const k of kinds) if (e.closest(k.sel)) return k.kind;
        return "";
    };
    const classOf = (e) => (typeof e.className === "string" ? e.className : e.getAttribute("class") || "");
    const shown = (e) => {
        const cs = win.getComputedStyle(e);
        if (first(cs.fontFamily) !== mono) return false;
        if (cs.visibility === "hidden" || cs.display === "none") return false;
        const r = e.getBoundingClientRect();
        return r.width !== 0 && r.height !== 0;
    };
    const walker = doc.createTreeWalker(doc.body, win.NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.nodeValue.trim();
        if (!text) continue;
        const e = n.parentElement;
        if (!e || e.closest("script, style, option, optgroup")) continue;
        if (!shown(e)) continue;
        items.push({ where: classOf(e) || e.tagName.toLowerCase(), text, kind: kindOf(e) });
    }
    for (const s of doc.body.querySelectorAll("select")) {
        if (!shown(s)) continue;
        const o = s.selectedOptions && s.selectedOptions[0];
        const text = o ? o.label.trim() : "";
        if (text) items.push({ where: classOf(s) || "select", text, kind: kindOf(s) });
    }
    return { mono, items };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const UNIT_ALT = [...UNITS]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join("|");
const NUM = "[−+-]?(?:\\d+(?:[.,/]\\d+)*|∞)";
/** 数值与紧跟的单位：单位前隔零个或一个空格，单位后面不能紧挨字母。 */
const VALUE_UNIT_RE = new RegExp(`${NUM}[ \\u00a0\\u202f]?(?:${UNIT_ALT})(?![\\p{L}])`, "gu");
const VERSION_RE = /(^|[^\p{L}\p{N}])v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?(?=$|[^\p{L}\p{N}])/gu;
/** 构建号：7 到 40 位小写十六进制（与桥的收法一致：src/output/OutputBridge.cpp 的 sha）。 */
const BUILD_RE = /(^|[^\p{L}\p{N}])[0-9a-f]{7,40}(?=$|[^\p{L}\p{N}])/gu;
const UNIT_SET = new Set(UNITS);

/**
 * 去掉放行的部分之后剩下的词（任何连在一起的字母，单个字母也算）；空数组表示这段文字只有数值、带数的单位、版本号与符号。
 * kind 是节点用途（MONO_KINDS 里的 kind），只有对应用途的节点才按用途多放行一类形状。
 */
export function wordsLeft(text, kind = "") {
    const t = String(text).trim();
    if (kind === "group" && GROUP_LETTERS.includes(t)) return [];
    if (kind === "unit" && UNIT_SET.has(t)) return [];
    let s = ` ${t} `;
    s = s.replace(VERSION_RE, "$1 ");
    if (kind === "build") s = s.replace(BUILD_RE, "$1 ");
    s = s.replace(VALUE_UNIT_RE, " ");
    return s.match(/\p{L}+/gu) || [];
}

/**
 * 页内求值：sel 所指元素下的全部数值 span（.sc-val）的文字与计算字体（首选族）；找不到 sel 返回 null。
 * 句子里的数值包进等宽 span 之后，用它断言「数值与单位在 span 里、字体是 Rinne Mono」。
 */
export function valueSpans(doc, win, sel) {
    const root = doc.querySelector(sel);
    if (!root) return null;
    return [...root.querySelectorAll(".sc-val")].map((e) => ({
        text: e.textContent,
        font: win.getComputedStyle(e).fontFamily.split(",")[0].replace(/["']/g, "").trim(),
    }));
}

/** 缩放确认框里倒数的那一个数值 span 应是这样：秒数连同单位（中文词条的「秒」是词，留在外面）一个 span，字体 Rinne Mono。 */
export function countdownSpan(lang, s) {
    const text = lang === "zh" ? `${s}` : lang === "en" ? `${s} s` : `${s}\u00a0s`;
    return [{ text, font: "Rinne Mono" }];
}

/** 一页的判据：等宽文字里还剩词语的，返回 [{ where, text, kind, words }]。 */
export function monoWordProblems(items) {
    const out = [];
    for (const it of items) {
        const words = wordsLeft(it.text, it.kind);
        if (words.length) out.push({ where: it.where, text: it.text, kind: it.kind || "", words });
    }
    return out;
}

/** 页面必须能读到字体变量，漏接样式表时不能悄悄通过。 */
export function checkMono(run, tag, { mono, items }) {
    run.eq(mono, "Rinne Mono", `${tag}：--ff-mono 的首选字体`);
    run.eq(monoWordProblems(items), [], `${tag}：等宽文字里不应有词语`);
}

/** 量尺自己的坏样例与正例：[{ text, kind?, words }]，words 是期望剩下的词。 */
export const WORDS_LEFT_CASES = Object.freeze([
    // 正例：只有数值、带数的单位、版本号与符号
    { text: "−6.0 dBFS", words: [] },
    { text: "48\u00a0kHz", words: [] },
    { text: "48\u202fkHz", words: [] },
    { text: "−∞ dB", words: [] },
    { text: "100%", words: [] },
    { text: "100 %", words: [] },
    { text: "375.0 ms", words: [] },
    { text: "120 BPM", words: [] },
    { text: "4800 éch.", words: [] },
    { text: "5 s", words: [] },
    { text: "12.5dBTP", words: [] },
    { text: "×12", words: [] },
    { text: "+1", words: [] },
    { text: "1/6", words: [] },
    { text: "v0.10.12", words: [] },
    { text: "v0.0.0-preview", words: [] },
    { text: "0.10.12-rc.12", words: [] },
    { text: "av1.2.3", words: ["av"] },
    { text: "v1.2.3x", words: ["v", "x"] },
    { text: "v1.2", words: ["v"] },
    { text: "48  kHz", words: ["kHz"] },
    { text: "—", words: [] },
    { text: "*", words: [] },
    // 坏样例：词语留在等宽里
    { text: "Plafond −6.0 dBFS", words: ["Plafond"] },
    { text: "GR −2.1 dB", words: ["GR"] },
    { text: "Bloc max 512 @ 48 kHz", words: ["Bloc", "max"] },
    { text: "Réduit de 4.5 dB", words: ["Réduit", "de"] },
    { text: "MIN", words: ["MIN"] },
    { text: "Output :", words: ["Output"] },
    { text: "1/8 pointée", words: ["pointée"] },
    { text: "Envoi · ST · 48 kHz", words: ["Envoi", "ST"] },
    { text: "Auto-osc.", words: ["Auto", "osc"] },
    { text: "Synchain · Rinne · Début chaîne", words: ["Synchain", "Rinne", "Début", "chaîne"] },
    { text: "1.0.0 test", words: ["test"] },
    { text: "0.10.12 build", words: ["build"] },
    { text: "OFF", words: ["OFF"] },
    { text: "Bloqué", words: ["Bloqué"] },
    { text: "échantillons", words: ["échantillons"] },
    // 单个字母也是词；单独的单位也是词；单位后面紧挨字母的不是单位
    { text: "à", words: ["à"] },
    { text: "A", words: ["A"] },
    { text: "D", words: ["D"] },
    { text: "L/R", words: ["L", "R"] },
    { text: "ms", words: ["ms"] },
    { text: "kHz", words: ["kHz"] },
    { text: "dB", words: ["dB"] },
    { text: "Hz", words: ["Hz"] },
    { text: "kHz 48", words: ["kHz"] },
    { text: "ems", words: ["ems"] },
    { text: "msg", words: ["msg"] },
    { text: "10msg", words: ["msg"] },
    { text: "dbfs", words: ["dbfs"] },
    { text: "abc123", words: ["abc"] },
    // 十六进制串按形状不放行：不在构建号节点里，它就是词
    { text: "a1b2c3d", words: ["a", "b", "c", "d"] },
    { text: "abcdefa", words: ["abcdefa"] },
    { text: "deadbeef", words: ["deadbeef"] },
    { text: "A", kind: "group", words: [] },
    { text: "H", kind: "group", words: [] },
    { text: "I", kind: "group", words: ["I"] },
    { text: "AB", kind: "group", words: ["AB"] },
    { text: "L/R", kind: "group", words: ["L", "R"] },
    { text: "kHz", kind: "group", words: ["kHz"] },
    // 节点用途：unit 节点整段恰好是一个单位才放行
    { text: "ms", kind: "unit", words: [] },
    { text: "éch.", kind: "unit", words: [] },
    { text: "ms test", kind: "unit", words: ["ms", "test"] },
    { text: "msg", kind: "unit", words: ["msg"] },
    { text: "Plafond", kind: "unit", words: ["Plafond"] },
    // 节点用途：build 节点放行 7 到 40 位小写十六进制（可以全是字母），其余照旧
    { text: "a1b2c3d", kind: "build", words: [] },
    { text: "abcdefa", kind: "build", words: [] },
    { text: "0123456789abcdef0123456789abcdef01234567", kind: "build", words: [] },
    { text: "0123456789abcdef0123456789abcdef012345678", kind: "build", words: ["abcdef", "abcdef"] },
    { text: "abcdef", kind: "build", words: ["abcdef"] },
    { text: "ABCDEFA", kind: "build", words: ["ABCDEFA"] },
    { text: "abcdefg", kind: "build", words: ["abcdefg"] },
    { text: "abcdefa extra", kind: "build", words: ["extra"] },
    { text: "v0.10.12", kind: "build", words: [] },
    { text: "a1b2c3d", kind: "unit", words: ["a", "b", "c", "d"] },
]);
