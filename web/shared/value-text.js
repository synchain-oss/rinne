// SPDX-License-Identifier: GPL-3.0-or-later
//
// 单行状态文字与读数里的数值连同紧跟的单位包进 <span class="sc-val">（Rinne Mono，样式在 base.css）。
// 成段说明与 toast（规则页、导览、确认说明这类会折行的整句）里的数字跟正文，完整的单位词（samples、échantillons）留在 Rinne Sans。
// 词条保持整句，不为了换字体拆成几条；拼装只用文字节点与 span，不写 HTML，所以外部文本进来也不会被当成标记。
//
// 哪些算数值：
//   - 占位符的值（缺省全部占位符；值里有词语的，例如角色名、插件格式，用 keys 只列数值那几个）；
//   - 词条里写死的数字（「有效 100 %」里的 100），前后不能紧挨字母或数字（VST3、x64 里的数字不算）；
//   - 数值后面隔零个或一个空格（含不换行空格 U+00A0、U+202F）紧跟的单位，见 UNITS，单位后面不能紧挨字母。
// 同一句式只换数值时（电平、增益缩减这类每帧都可能变的读数），只改 span 里的文字，不重建子节点。
//
// 模块顶层没有副作用，不触碰 window 或 document；纯函数 valueSegments 可以在 Node 里直接测。

import { format } from "./i18n.js";

/** 紧跟数值时归进数值的单位。长的写在前面：dBFS 要先于 dB 命中。 */
export const UNITS = Object.freeze(["dBFS", "dBTP", "dB", "kHz", "Hz", "ms", "smp", "éch.", "BPM", "%", "s"]);

const PLACEHOLDER = /\{(\w+)\}/g;
const NUMBER = /[−+-]?\d+(?:[.,/]\d+)*/gu;
const WORDISH = /[\p{L}\p{N}_]/u;
const SPACES = [" ", "\u00a0", "\u202f"];

/** 文本开头若是「可选的一个空格 + 单位」，返回这段的长度，否则 0。 */
function unitPrefix(text) {
    let i = 0;
    if (SPACES.includes(text[0])) i = 1;
    for (const u of UNITS) {
        if (!text.startsWith(u, i)) continue;
        const next = text[i + u.length];
        if (next === undefined || !WORDISH.test(next)) return i + u.length;
    }
    return 0;
}

/** 把一段固定文字里的数字切出来：[{ value: bool, text }]。 */
function splitLiteral(text) {
    const out = [];
    let last = 0;
    for (const m of text.matchAll(NUMBER)) {
        const start = m.index;
        const end = start + m[0].length;
        const before = start > 0 ? text[start - 1] : "";
        const after = text[end] || "";
        // 前后紧挨字母或数字的不是独立的数（VST3、x64）；前面是小数点的是上一段数的尾巴
        if (
            (before && (WORDISH.test(before) || before === ".")) ||
            (after && WORDISH.test(after) && !unitPrefix(text.slice(end)))
        )
            continue;
        if (start > last) out.push({ value: false, text: text.slice(last, start) });
        out.push({ value: true, text: m[0] });
        last = end;
    }
    if (last < text.length) out.push({ value: false, text: text.slice(last) });
    return out;
}

/**
 * 把词条切成文字段与数值段，返回 [{ value: bool, text }]，相邻的同类段已合并。
 * @param {string} template 没有填占位符的词条
 * @param {object} [vals] 占位符的值
 * @param {string[]} [keys] 哪些占位符是数值；缺省全部
 */
export function valueSegments(template, vals, keys) {
    const v = vals || {};
    const raw = [];
    let last = 0;
    for (const m of String(template).matchAll(PLACEHOLDER)) {
        if (m.index > last) raw.push(...splitLiteral(template.slice(last, m.index)));
        const k = m[1];
        const has = Object.prototype.hasOwnProperty.call(v, k);
        const text = has ? String(v[k]) : m[0];
        raw.push({ value: has && (!keys || keys.includes(k)), text });
        last = m.index + m[0].length;
    }
    if (last < template.length) raw.push(...splitLiteral(template.slice(last)));
    // 数值后面紧跟的单位归进数值段
    for (let i = 0; i + 1 < raw.length; i += 1) {
        if (!raw[i].value || raw[i + 1].value) continue;
        const n = unitPrefix(raw[i + 1].text);
        if (!n) continue;
        raw[i] = { value: true, text: raw[i].text + raw[i + 1].text.slice(0, n) };
        raw[i + 1] = { value: false, text: raw[i + 1].text.slice(n) };
    }
    const out = [];
    for (const s of raw) {
        if (!s.text) continue;
        const prev = out[out.length - 1];
        if (prev && prev.value === s.value) prev.text += s.text;
        else out.push({ ...s });
    }
    return out;
}

// 节点 -> 上次写进去的句式、子节点，以及数值 span 里那个文字节点。只认这里写的子节点：别处用 textContent 改过它，下次就整句重建
const built = new WeakMap();

/**
 * 把词条写进 node：文字段是文字节点，数值段是 <span class="sc-val">。返回整句的纯文本（写 aria-label、title 用）。
 * @param {Element} node
 * @param {string} template 没有填占位符的词条，即 t(key)
 * @param {object} [vals]
 * @param {string[]} [keys] 见 valueSegments
 */
export function setValueText(node, template, vals, keys) {
    const segs = valueSegments(template, vals, keys);
    const shape = segs.map((s) => (s.value ? "\u0000" : s.text)).join("");
    const prev = built.get(node);
    const intact =
        prev &&
        prev.shape === shape &&
        prev.nodes.length === node.childNodes.length &&
        prev.nodes.every((n, i) => node.childNodes[i] === n) &&
        prev.texts.every((tn, i) => !tn || (prev.nodes[i].childNodes.length === 1 && prev.nodes[i].firstChild === tn));
    if (intact) {
        // 只改文字节点的 data：不给 span 赋 textContent，span 里的文字节点保持同一个对象（高频读数不换节点）
        segs.forEach((s, i) => {
            const tn = prev.texts[i];
            if (s.value && tn.data !== s.text) tn.data = s.text;
        });
    } else {
        const doc = node.ownerDocument;
        const texts = [];
        const nodes = segs.map((s) => {
            if (!s.value) {
                texts.push(null);
                return doc.createTextNode(s.text);
            }
            const span = doc.createElement("span");
            span.className = "sc-val";
            const tn = doc.createTextNode(s.text);
            span.appendChild(tn);
            texts.push(tn);
            return span;
        });
        node.replaceChildren(...nodes);
        built.set(node, { shape, nodes, texts });
    }
    return format(template, vals);
}
