// SPDX-License-Identifier: GPL-3.0-or-later
//
// 「词语用 Rinne Sans、数值用 Rinne Mono」两件纯函数的单测（Node，不开浏览器）：
//   ① web/shared/value-text.js：valueSegments 把词条切成文字段与数值段（数值连同紧跟的单位一段）；
//      setValueText 写进节点时只用文字节点与 span、不写 HTML，句式不变时只改数值 span 的文字、不重建子节点；
//   ② 经 setValueText 上屏的每一条词条（三语、带样例值）：数值段在等宽量尺看来只有数值（见 ③），
//      文字段里不剩独立的数字（数字都进了等宽），各段拼起来与填值词条逐字相同；
//   ③ web-preview/tests/lib/mono-words.mjs 的 wordsLeft：两个适配冒烟用它判「等宽里不得有词」，这里逐条跑它的正例与坏样例；
//   ④ 坏样例：单位被拆出数值段、数字没包进数值段、词语包进了数值段、句式不变却重建子节点，都要被上面的断言抓出来。
//
// 用法：node web-preview/tests/smoke-value-text-unit.mjs [仓库根]

import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRun, repoRoot } from "./lib/harness.mjs";

const ROOT = repoRoot();
const run = createRun("句内数值的等宽包裹单测");
const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

const { UNITS, valueSegments, setValueText } = await load("web/shared/value-text.js");
const { MONO_KINDS, WORDS_LEFT_CASES, wordsLeft, collectMonoTexts, monoWordProblems, checkMono } = await load(
    "web-preview/tests/lib/mono-words.mjs",
);
const i18n = await load("web/shared/i18n.js");
const dicts = await Promise.all(
    ["common", "input", "output"].map(async (p) => (await load(`web/i18n/${p}.js`)).default),
);

/** 段落写成「文字[数值]」的样子，便于逐字比对。 */
const show = (segs) => segs.map((s) => (s.value ? `[${s.text}]` : s.text)).join("");

// ---- ① valueSegments
const SEG_CASES = [
    ["1/8 pointée", {}, null, "[1/8] pointée"],
    ["10ms ou 5 s", {}, null, "[10ms] ou [5 s]"],
    ["48 kHz et 48kHz", {}, null, "[48 kHz] et [48kHz]"],
    ["VST3 x64 10msg", {}, null, "VST3 x64 10msg"],
    ["Plafond {c} dBFS", { c: "−6.0" }, null, "Plafond [−6.0 dBFS]"],
    ["GR {v} dB", { v: "−2.1" }, null, "GR [−2.1 dB]"],
    ["= {n} échantillons · {sr}\u00a0kHz", { n: "4800", sr: "48" }, null, "= [4800] échantillons · [48\u00a0kHz]"],
    ["设定 {s}%，有效 100%", { s: "130" }, null, "设定 [130%]，有效 [100%]"],
    ["Réglage {s}\u00a0%, effectif 100\u00a0%", { s: "130" }, null, "Réglage [130\u00a0%], effectif [100\u00a0%]"],
    ["= {d} ms @ {bpm} BPM", { d: "375.0", bpm: "120" }, null, "= [375.0 ms] @ [120 BPM]"],
    // 只有 keys 里列的占位符算数值；词语类的值（角色名、格式、平台）留在文字段，里面的 VST3、x64 不拆
    [
        "{role} {v} · build {sha} · {fmt} · {arch}",
        { role: "Rinne Input", v: "0.10.12", sha: "a1b2c3d", fmt: "VST3", arch: "Windows x64" },
        ["v", "sha"],
        "Rinne Input [0.10.12] · build [a1b2c3d] · VST3 · Windows x64",
    ],
    ["Envoi · {ch} · {sr}\u00a0kHz", { ch: "ST", sr: "48" }, ["sr"], "Envoi · ST · [48\u00a0kHz]"],
    // 单位后面紧跟字母的不是单位（msg 不是 ms），没给值的占位符原样留在文字段
    ["{n} msg", { n: "3" }, null, "[3] msg"],
    ["Bloc max {n} @ {sr} kHz", { n: "512" }, null, "Bloc max [512] @ {sr} kHz"],
    ["Mis à 0 ×{n}", { n: "12" }, null, "Mis à [0] ×[12]"],
    ["Min : attente de l’hôte…", {}, null, "Min : attente de l’hôte…"],
];
for (const [tpl, vals, keys, want] of SEG_CASES)
    run.eq(show(valueSegments(tpl, vals, keys || undefined)), want, `valueSegments：${tpl}`);
run.check(UNITS.indexOf("dBFS") < UNITS.indexOf("dB"), "单位表里 dBFS 排在 dB 前面（长的先命中）");

// ---- ① setValueText：假 DOM 上看子节点怎么建、怎么更新
function fakeDoc() {
    const doc = {
        created: 0,
        createTextNode: (t) => (
            doc.created++,
            {
                nodeType: 3,
                data: t,
                get textContent() {
                    return this.data;
                },
            }
        ),
        createElement: (tag) => (
            doc.created++,
            {
                nodeType: 1,
                tagName: tag.toUpperCase(),
                className: "",
                childNodes: [],
                get firstChild() {
                    return this.childNodes[0] || null;
                },
                get textContent() {
                    return this.childNodes.map((c) => c.data).join("");
                },
                appendChild(n) {
                    this.childNodes.push(n);
                    return n;
                },
            }
        ),
    };
    return doc;
}
function fakeNode(doc) {
    return {
        ownerDocument: doc,
        childNodes: [],
        rebuilt: 0,
        replaceChildren(...nodes) {
            this.rebuilt++;
            this.childNodes = nodes;
        },
    };
}
{
    const doc = fakeDoc();
    const node = fakeNode(doc);
    const plain = setValueText(node, "Plafond {c} dBFS", { c: "−6.0" });
    run.eq(plain, "Plafond −6.0 dBFS", "setValueText 返回整句纯文本（写 aria-label、title 用）");
    run.eq(
        node.childNodes.map((n) =>
            n.nodeType === 3 ? `#${n.textContent}` : `${n.tagName}.${n.className}:${n.textContent}`,
        ),
        ["#Plafond ", "SPAN.sc-val:−6.0 dBFS"],
        "子节点是一个文字节点加一个 span.sc-val，没有 HTML",
    );
    const span = node.childNodes[1];
    const text = span.childNodes[0];
    run.eq(span.childNodes.length, 1, "数值 span 里只有一个文字节点");
    // 记 span 的 textContent 赋值与文字节点 data 的赋值：句式不变时只该改 data
    let spanWrites = 0;
    Object.defineProperty(span, "textContent", {
        get: () => text.data,
        set: () => {
            spanWrites++;
        },
    });
    let dataWrites = 0;
    let data = text.data;
    Object.defineProperty(text, "data", {
        get: () => data,
        set: (s) => {
            dataWrites++;
            data = s;
        },
    });
    setValueText(node, "Plafond {c} dBFS", { c: "−6.0" });
    run.eq([spanWrites, dataWrites], [0, 0], "读数没变时什么都不写");
    setValueText(node, "Plafond {c} dBFS", { c: "−12.5" });
    run.eq(node.rebuilt, 1, "句式不变只换数值：不重建子节点（高频读数不每帧建 DOM）");
    run.check(
        node.childNodes[1] === span && span.childNodes[0] === text && span.childNodes.length === 1,
        "句式不变只换数值：span 与里面的文字节点都还是原来那个对象",
    );
    run.eq(
        [spanWrites, dataWrites, text.data],
        [0, 1, "−12.5 dBFS"],
        "句式不变只换数值：只改文字节点的 data，不给 span 赋 textContent",
    );
    // 别处把 span 的子节点换掉了：认出文字节点不是自己建的，整句重建
    span.childNodes[0] = { nodeType: 3, data: "?", textContent: "?" };
    setValueText(node, "Plafond {c} dBFS", { c: "−13.0" });
    run.eq(node.rebuilt, 2, "span 里的文字节点被换过：整句重建");
    const rebuiltSpan = node.childNodes[1];
    run.check(rebuiltSpan !== span && rebuiltSpan.textContent === "−13.0 dBFS", "重建后数值在新的 span 里");
    setValueText(node, "Ceiling {c} dBFS", { c: "−12.5" });
    run.eq(node.rebuilt, 3, "句式变了（换语言）：整句重建");
    node.childNodes = [{ nodeType: 3, textContent: "—" }];
    setValueText(node, "Ceiling {c} dBFS", { c: "−12.5" });
    run.eq(node.rebuilt, 4, "别处用 textContent 改过节点：认出子节点不是自己建的，整句重建");
    const evil = fakeNode(doc);
    setValueText(evil, "{name}", { name: "<img src=x onerror=alert(1)>" }, []);
    run.eq(
        evil.childNodes.map((n) => [n.nodeType, n.textContent]),
        [[3, "<img src=x onerror=alert(1)>"]],
        "外部文本只进文字节点，不当标记解析",
    );
}

// ---- ② 经 setValueText 上屏的词条：数值段只有数值，文字段不剩独立的数字
const SAMPLE = {
    c: "−6.0",
    v: "−2.1",
    s: "130",
    d: "100.0",
    m: "10.7",
    n: "4800",
    sr: "48",
    bpm: "120",
    x: "4.5",
    f: "20.0",
    min: "1",
    max: "4000",
    role: "Rinne Output",
    ver: "0.10.12",
    sha: "a1b2c3d",
    fmt: "VST3 | AU",
    arch: "macOS arm64",
};
const VALUE_KEYS = {
    "common.scale.confirmBody": null,
    "common.scale.lockedLegacy": null,
    "in.lim.ceiling": null,
    "in.gr.readout": null,
    "in.lamp.nan.zeroed": null,
    "in.lamp.run.reduced": null,
    "in.fb.capNote": null,
    "in.dly.actual": null,
    "in.dly.min": null,
    "in.dly.maxBlock": null,
    "in.dly.sub.ms": null,
    "in.dly.sub.samples": null,
    "in.dly.sub.sync": null,
    "in.dly.badge.clipped": null,
    "in.dly.badge.noTempo": null,
    "in.num.range": null,
    "band.in.highCutClamped": null,
    "band.in.limiterCap100": null,
    "band.in.summary": null,
    "about.build": ["v", "sha"],
    "out.send.ok": ["sr"],
    "out.send.bypassed": ["sr"],
    "out.send.idle": ["sr"],
    "out.send.none": ["sr"],
};
/** 词条落在哪种用途的节点里（见 mono-words.mjs 的 MONO_KINDS）：关于页的构建行里构建号是十六进制。 */
const KEY_KIND = { "about.build": "build" };
const LONE_DIGIT = /(^|[^\p{L}\p{N}])\d/u;
/** 一条词条（某语言、带样例值）的问题清单；mutate 用来造坏样例。 */
function keyProblems(template, keys, seg = valueSegments, kind = "") {
    const vals = { ...SAMPLE, v: keys && keys.includes("v") ? SAMPLE.ver : SAMPLE.v, ch: "Mono" };
    const out = [];
    const segments = seg(template, vals, keys || undefined);
    if (segments.map((s) => s.text).join("") !== i18n.format(template, vals)) {
        out.push("各段拼接后与填值词条不一致");
    }
    for (const s of segments) {
        if (s.value && wordsLeft(s.text, kind).length) out.push(`数值段里有词：${s.text}`);
        if (!s.value && LONE_DIGIT.test(s.text)) out.push(`文字段里有独立的数字：${s.text}`);
    }
    return out;
}
const merged = i18n.mergeDicts(...dicts);
let checked = 0;
for (const lang of i18n.LANGS) {
    for (const [key, keys] of Object.entries(VALUE_KEYS)) {
        const template = merged[lang][key];
        run.check(typeof template === "string", `${key}/${lang}：词条存在`);
        if (typeof template !== "string") continue;
        run.eq(
            keyProblems(template, keys, valueSegments, KEY_KIND[key] || ""),
            [],
            `${key}/${lang}：数值进等宽、等宽里没有词，且拼接后与词条逐字相同（${template}）`,
        );
        checked++;
    }
}
run.eq(checked, Object.keys(VALUE_KEYS).length * 3, "每条词条三语都核对到");

// ---- ③ 等宽量尺 wordsLeft
for (const c of WORDS_LEFT_CASES)
    run.eq(
        wordsLeft(c.text, c.kind),
        c.words,
        `wordsLeft：${JSON.stringify(c.text)}${c.kind ? `（${c.kind} 节点）` : ""}`,
    );
run.check(
    WORDS_LEFT_CASES.some((c) => c.words.length) && WORDS_LEFT_CASES.some((c) => !c.words.length),
    "wordsLeft 的用例同时有坏样例与正例",
);

// 用假页面走完整的收集与判定路径，覆盖混排、隐藏节点、SVG 类名、节点用途、收起的原生下拉和量尺没有读到字体的情形。
{
    const mono = '"Rinne Mono", monospace';
    const has = (sel, tag) => sel.split(",").some((x) => x.trim() === tag);
    /** 假元素的 closest：tags 是它自己或祖先里有的标签，sels 是它命中的完整选择器（节点用途表里的那几条）。 */
    const closestFor =
        (tags = [], sels = []) =>
        (sel) =>
            tags.some((t) => has(sel, t)) || sels.includes(sel) ? { matched: sel } : null;
    const base = (props = {}) => ({
        className: "label",
        fontFamily: mono,
        closest: closestFor(),
        getBoundingClientRect: () => ({ width: 40, height: 10 }),
        ...props,
    });
    const textNode = (text, props) => ({ nodeType: 3, nodeValue: text, parentElement: base(props) });
    const run1 = ({ texts, selects = [], elementNodes = [] }) => {
        const walks = [];
        const doc = {
            documentElement: { getPropertyValue: (key) => (key === "--ff-mono" ? mono : "") },
            body: { querySelectorAll: (sel) => (sel === "select" ? selects : []) },
            createTreeWalker: (root, what) => {
                walks.push({ root, what });
                // 掩码不是只取文字节点时，真 DOM 会把元素节点也交出来（nodeValue 为 null）
                const mask = what ?? 0xffffffff;
                const list = [...(mask & 1 ? elementNodes : []), ...(mask & 4 ? texts : [])];
                return { nextNode: () => list.shift() || null };
            },
        };
        const win = { getComputedStyle: (e) => e, NodeFilter: { SHOW_TEXT: 4 } };
        let probe = null;
        let error = "";
        try {
            probe = collectMonoTexts(doc, win, MONO_KINDS);
        } catch (e) {
            error = String(e.message || e);
        }
        return { probe: probe ?? { mono: "", items: [] }, walks, error, doc };
    };
    const unitSel = ".in-dly__unit";
    const buildSel = ".rn-about__build .sc-val";
    const selectWith = (label, props = {}) =>
        base({
            className: "in-dly__select",
            selectedOptions: label === null ? [] : [{ label, textContent: "other" }],
            ...props,
        });
    const { probe, walks, error, doc } = run1({
        texts: [
            textNode(" −6.0 dBFS ", { className: "sc-val" }),
            textNode("Plafond", { fontFamily: '"Rinne Sans", "Rinne Mono"' }),
            textNode("Réel", { fontFamily: "'Rinne Mono', serif" }),
            textNode("OK", { className: {}, getAttribute: () => "svg-label" }),
            textNode("hidden", { visibility: "hidden" }),
            textNode("none", { display: "none" }),
            textNode("script", { closest: closestFor(["script"]) }),
            textNode("style", { closest: closestFor(["style"]) }),
            textNode("option", { closest: closestFor(["option"]) }),
            textNode("optgroup", { closest: closestFor(["optgroup"]) }),
            textNode("empty", { getBoundingClientRect: () => ({ width: 0, height: 4 }) }),
            textNode("empty", { getBoundingClientRect: () => ({ width: 4, height: 0 }) }),
            textNode(" "),
            // 节点用途：延迟大读数旁的单位、关于页构建行里的构建号
            textNode("ms", { className: "in-dly__unit", closest: closestFor([], [unitSel]) }),
            textNode("ms", { className: "elsewhere" }),
            textNode("abcdefa", { className: "sc-val", closest: closestFor([], [buildSel]) }),
            textNode("abcdefa", { className: "sc-val" }),
            textNode("a".repeat(41), { className: "sc-val", closest: closestFor([], [buildSel]) }),
            textNode("A", { className: "rn-group__letter", closest: closestFor([], [".rn-group__letter"]) }),
            textNode("A"),
        ],
        // 原生下拉收起时画出来的是选中项
        selects: [
            selectWith(" 1/8 pointée "),
            selectWith("1/8 pointée", { fontFamily: '"Rinne Sans", sans-serif' }),
            selectWith("hidden", { display: "none" }),
            selectWith("hidden", { visibility: "hidden" }),
            selectWith("empty", { getBoundingClientRect: () => ({ width: 0, height: 20 }) }),
            selectWith(null),
            selectWith("  "),
        ],
        elementNodes: [{ nodeType: 1, nodeValue: null, parentElement: null }],
    });
    run.eq(error, "", "收集不抛错");
    run.eq(probe.mono, "Rinne Mono", "量尺读取首选族");
    run.eq(
        probe.items,
        [
            { where: "sc-val", text: "−6.0 dBFS", kind: "" },
            { where: "label", text: "Réel", kind: "" },
            { where: "svg-label", text: "OK", kind: "" },
            { where: "in-dly__unit", text: "ms", kind: "unit" },
            { where: "elsewhere", text: "ms", kind: "" },
            { where: "sc-val", text: "abcdefa", kind: "build" },
            { where: "sc-val", text: "abcdefa", kind: "" },
            { where: "sc-val", text: "a".repeat(41), kind: "build" },
            { where: "rn-group__letter", text: "A", kind: "group" },
            { where: "label", text: "A", kind: "" },
            { where: "in-dly__select", text: "1/8 pointée", kind: "" },
        ],
        "只采集可见的等宽节点（文字去掉两端空格，option 不收），带上节点用途；收起的原生下拉按选中项收",
    );
    run.eq(
        walks.map((w) => [w.root === doc.body, w.what]),
        [[true, 4]],
        "TreeWalker 从 body 起、只取文字节点（SHOW_TEXT）",
    );
    run.eq(
        monoWordProblems(probe.items),
        [
            { where: "label", text: "Réel", kind: "", words: ["Réel"] },
            { where: "svg-label", text: "OK", kind: "", words: ["OK"] },
            { where: "elsewhere", text: "ms", kind: "", words: ["ms"] },
            { where: "sc-val", text: "abcdefa", kind: "", words: ["abcdefa"] },
            { where: "sc-val", text: "a".repeat(41), kind: "build", words: ["a".repeat(41)] },
            { where: "label", text: "A", kind: "", words: ["A"] },
            { where: "in-dly__select", text: "1/8 pointée", kind: "", words: ["pointée"] },
        ],
        "只报含词语的节点，带上位置与原文：单位与构建号只在对应用途的节点里放行，超长构建号不放行，收起的下拉里的词要报",
    );
    const failures = (sample) => {
        const errors = [];
        checkMono(
            {
                eq: (a, b, msg) => {
                    if (JSON.stringify(a) !== JSON.stringify(b)) errors.push(msg);
                },
            },
            "fit",
            sample,
        );
        return errors.length;
    };
    run.eq(failures(probe), 1, "坏样例：页面上有词语落在等宽里");
    run.eq(failures({ mono: "", items: [] }), 1, "坏样例：没加载字体变量");
    run.eq(failures({ mono: probe.mono, items: probe.items.slice(0, 1) }), 0, "正例：只有数值和单位");
    run.eq(
        failures({ mono: probe.mono, items: probe.items.slice(3, 4).concat(probe.items.slice(5, 6)) }),
        0,
        "正例：用途节点里的单位与构建号",
    );
}

// ---- ④ 坏样例：量尺本身可信
{
    // 单位没归进数值段（数值后面的单位留在文字段）：等宽量尺看不出，但 ① 的逐字比对要变
    const unitOut = valueSegments("Plafond {c} dBFS", { c: "−6.0" }).flatMap((x) =>
        x.value && / dBFS$/.test(x.text)
            ? [
                  { value: true, text: x.text.slice(0, -5) },
                  { value: false, text: x.text.slice(-5) },
              ]
            : [x],
    );
    run.check(show(unitOut) !== "Plafond [−6.0 dBFS]", "坏样例：单位被拆出数值段时，① 的逐字比对抓得出");
    const dropUnitSpace = (tpl, vals, keys) =>
        valueSegments(tpl, vals, keys).map((s) => ({ ...s, text: s.text.replace(" dBFS", "dBFS") }));
    run.eq(
        keyProblems("Plafond {c} dBFS", null, dropUnitSpace),
        ["各段拼接后与填值词条不一致"],
        "坏样例：数值与单位之间少一个空格，拼接断言要报",
    );
    // 数字没包进数值段（把所有段都当文字）：② 的断言要报
    const allText = (tpl, vals, keys) => valueSegments(tpl, vals, keys).map((s) => ({ value: false, text: s.text }));
    run.check(
        keyProblems("Plafond {c} dBFS", null, allText).length > 0,
        "坏样例：数值没进等宽时「文字段里有独立的数字」要报",
    );
    // 把词语包进数值段（所有段都当数值）：② 的断言要报
    const allValue = (tpl, vals, keys) => valueSegments(tpl, vals, keys).map((s) => ({ value: true, text: s.text }));
    run.check(keyProblems("Plafond {c} dBFS", null, allValue).length > 0, "坏样例：词语进了等宽时「数值段里有词」要报");
    // 句式不变却每次都重建：用一个不缓存的替身对照，rebuilt 计数要看得出差别
    const doc = fakeDoc();
    const node = fakeNode(doc);
    const naive = (n, tpl, vals) => {
        n.replaceChildren(...valueSegments(tpl, vals).map((s) => doc.createTextNode(s.text)));
    };
    naive(node, "GR {v} dB", { v: "−1.0" });
    naive(node, "GR {v} dB", { v: "−2.0" });
    run.check(node.rebuilt === 2, "坏样例：不缓存的写法每次都重建，上面的重建计数断言抓得出");
}

run.finish();
