// SPDX-License-Identifier: GPL-3.0-or-later
//
// 标签检查（docs-truth 的一部分）。.github/labels.json 是标签的唯一真源，scripts/sync-labels.mjs 拿它与 GitHub 只读比对：
//   - labels.json 本身：名字不重复（GitHub 按大小写不敏感比较）、≤ 50 字符，颜色是 6 位十六进制，说明 ≤ 100 字符；
//   - 引用到的标签都已登记。查的地方：workflow 与本地 action、dependabot.yml、issue 模板，以及 scripts/ 下的脚本
//     （维护者脚本会给 PR 与 issue 打标签）。认的写法：表达式里按 labels 的 name 比较、gh 的 label 类参数
//     （空格、等号或参数数组的写法），YAML 文件另认 labels: 键（行内列表或块式列表）。
//     没登记的标签在 GitHub 上不存在时，dependabot 会忽略它，gh 会报错，标签就漏打了。
//     含 $ 的引用是运行时才定的值，不查；注释不查：以 # 或 // 开头的行，JS 里从行首开始的 /* … */ 块与 JSDoc 的
//     ` * ` 续行，PowerShell 里从行首开始的 <# … #> 块。别的脚本没有块注释（shell 的 case 分支会写成 /*)）。
//     块注释只跳到结束符为止，同一行后面的代码照查。

import fs from "node:fs";
import path from "node:path";
import { caseResult, j } from "../lib/check-kit.mjs";
import { workflowFiles } from "./workflows.mjs";

/** labels.json 的格式问题。 */
export function validateLabels(json) {
    const errors = [];
    const list = json?.labels;
    if (!Array.isArray(list) || !list.length) return ["labels.json 要有非空的 labels 数组"];
    const seen = new Set();
    for (const [i, l] of list.entries()) {
        const at = `labels[${i}]`;
        if (typeof l?.name !== "string" || !l.name.trim()) {
            errors.push(`${at} 缺 name`);
            continue;
        }
        const key = l.name.toLowerCase();
        if (seen.has(key)) errors.push(`${at} 名字重复（不分大小写）：${l.name}`);
        seen.add(key);
        if (l.name.length > 50 || l.name !== l.name.trim())
            errors.push(`${at} 名字超过 50 字符或首尾有空白：${l.name}`);
        if (!/^[0-9a-f]{6}$/.test(l.color || "")) errors.push(`${at} 颜色要写成 6 位小写十六进制：${l.name}`);
        if (typeof l.description !== "string" || l.description.length > 100) {
            errors.push(`${at} 说明要有，且不超过 100 字符：${l.name}`);
        }
    }
    return errors;
}

const clean = (v) =>
    v
        .trim()
        .replace(/^(["'])(.*)\1$/, "$2")
        .trim();
const dynamic = (v) => v.includes("$");

/** 按扩展名决定认哪种块注释：[开头, 结束符]；没有的返回 null。 */
function blockComment(rel) {
    if (/\.[cm]?js$/.test(rel)) return ["/*", "*/"];
    if (/\.psm?1$/.test(rel)) return ["<#", "#>"];
    return null;
}

/**
 * 一个文件里引用的标签：[{ label, line }]。yaml：是否另认 labels: 键（脚本里同名的对象属性不是标签）；
 * rel：文件名，脚本按它的扩展名认块注释。
 */
export function labelRefs(text, { yaml = true, rel = "" } = {}) {
    const out = [];
    const add = (raw, line) => {
        for (const part of raw.split(",")) {
            const v = clean(part);
            if (v && !dynamic(v)) out.push({ label: v, line });
        }
    };
    const lines = text.split(/\r?\n/);
    const [opener, closer] = (!yaml && blockComment(rel)) || [];
    let inBlock = false;
    lines.forEach((line, i) => {
        const no = i + 1;
        let l = line;
        if (opener) {
            // JSDoc 的续行 ` * …` 与结尾 ` */`：开头不在行首、没被认成块注释的。只管这一行，不改 inBlock
            if (opener === "/*" && !inBlock && /^\s*\*(?:\s|\/|$)/.test(l)) {
                const end = l.indexOf("*/");
                if (end < 0) return;
                l = l.slice(end + 2);
            }
            for (let from = 0; ;) {
                if (inBlock) {
                    const end = l.indexOf(closer, from);
                    if (end < 0) return;
                    l = l.slice(end + closer.length);
                    inBlock = false;
                }
                if (!l.trimStart().startsWith(opener)) break;
                inBlock = true;
                from = l.indexOf(opener) + opener.length;
            }
        }
        if (/^\s*(?:#|\/\/)/.test(l)) return;
        for (const m of l.matchAll(/labels\.\*\.name\s*,\s*'([^']+)'/g)) add(m[1], no);
        for (const m of l.matchAll(/label\.name\s*[!=]=\s*'([^']+)'/g)) add(m[1], no);
        // gh pr edit --add-label x、--label=x、--label a,b
        for (const m of l.matchAll(/--(?:add-|remove-)?label(?:=|\s+)("[^"]*"|'[^']*'|[^\s"'\\]+)/g)) add(m[1], no);
        // 参数数组：["--add-label", "x"]、@('--label', 'x')；值不带引号的是变量，不查
        for (const m of l.matchAll(/--(?:add-|remove-)?label["']\s*,\s*("[^"]*"|'[^']*')/g)) add(m[1], no);
        if (!yaml) return;
        const key = /^(\s*)(?:-\s+)?labels:\s*(.*)$/.exec(l);
        if (!key) return;
        const value = key[2].replace(/\s+#.*$/, "").trim();
        if (value.startsWith("[")) add(value.replace(/^\[|\]$/g, ""), no);
        else if (value && !/^[|>]/.test(value)) add(value, no);
        else {
            // 块式列表：缩进更深的 `- 名字` 行
            for (let k = i + 1; k < lines.length; k++) {
                const next = lines[k];
                if (!next.trim() || next.trim().startsWith("#")) continue;
                if (next.match(/^ */)[0].length <= key[1].length && !/^\s*-\s/.test(next)) break;
                const item = /^(\s*)-\s+(.+?)(?:\s+#.*)?$/.exec(next);
                if (!item || item[1].length < key[1].length) break;
                add(item[2], k + 1);
            }
        }
    });
    return out;
}

/** scripts/ 下的全部文件（仓内相对路径）。 */
function scriptFiles(root) {
    const out = [];
    const walk = (rel) => {
        const abs = path.join(root, rel);
        if (!fs.existsSync(abs)) return;
        for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
            if (e.isDirectory()) walk(`${rel}/${e.name}`);
            else if (e.isFile()) out.push(`${rel}/${e.name}`);
        }
    };
    walk("scripts");
    return out.sort();
}

/** 要核对的文件：[{ rel, yaml }]。workflow 与本地 action、dependabot、issue 模板按 YAML 读，scripts/ 下的按脚本读。 */
export function referencingFiles(root) {
    const out = [...workflowFiles(root)];
    if (fs.existsSync(path.join(root, ".github", "dependabot.yml"))) out.push(".github/dependabot.yml");
    const tpl = path.join(root, ".github", "ISSUE_TEMPLATE");
    if (fs.existsSync(tpl)) {
        for (const f of fs.readdirSync(tpl).sort()) if (/\.ya?ml$/.test(f)) out.push(`.github/ISSUE_TEMPLATE/${f}`);
    }
    return [...out.map((rel) => ({ rel, yaml: true })), ...scriptFiles(root).map((rel) => ({ rel, yaml: false }))];
}

/** 引用了却没登记的标签。files：[{ rel, text, yaml }]。 */
export function unknownRefs(files, labels) {
    const known = new Set(labels.map((l) => l.name));
    return files.flatMap(({ rel, text, yaml = true }) =>
        labelRefs(text, { yaml, rel })
            .filter((r) => !known.has(r.label))
            .map((r) => `${rel}:${r.line} 引用的标签「${r.label}」不在 .github/labels.json 里`),
    );
}

/**
 * 与 GitHub 现状的差异（纯函数，sync-labels.mjs 用）。名字按大小写不敏感匹配：只差大小写算同一个标签、名字要改。
 * 返回 { create: [label], update: [{ from, to }], extra: [label] }。
 */
export function planLabels(desired, current) {
    const byKey = new Map(current.map((l) => [l.name.toLowerCase(), l]));
    const create = [];
    const update = [];
    for (const d of desired) {
        const c = byKey.get(d.name.toLowerCase());
        if (!c) create.push(d);
        else if (c.name !== d.name || c.color.toLowerCase() !== d.color || (c.description || "") !== d.description) {
            update.push({ from: c, to: d });
        }
    }
    const wanted = new Set(desired.map((d) => d.name.toLowerCase()));
    const extra = current.filter((c) => !wanted.has(c.name.toLowerCase()));
    return { create, update, extra };
}

const LABELS = [
    { name: "type/bug", color: "d73a4a", description: "缺陷" },
    { name: "type/deps", color: "0366d6", description: "依赖更新" },
];
// 夹具里的引用写法分开拼：本文件也在 scripts/ 下，整段写出来会被自己扫到
const BY_NAME = j("labels.*", ".name");
const ADD = j("--add-", "label");
const FLAG = j("--", "label");
const ONE = j("label", ".name");

export default {
    name: "labels",
    group: "docs",
    inputs: [],
    run(ctx) {
        const file = path.join(ctx.root, ".github", "labels.json");
        if (!fs.existsSync(file)) return { ok: false, lines: ["缺 .github/labels.json"] };
        let json;
        try {
            json = JSON.parse(fs.readFileSync(file, "utf8"));
        } catch (e) {
            return { ok: false, lines: [`.github/labels.json 不是合法 JSON：${e.message}`] };
        }
        const errors = validateLabels(json);
        if (errors.length) return { ok: false, lines: errors };
        const files = referencingFiles(ctx.root).map(({ rel, yaml }) => ({
            rel,
            yaml,
            text: fs.readFileSync(path.join(ctx.root, rel), "utf8"),
        }));
        const unknown = unknownRefs(files, json.labels);
        if (unknown.length) return { ok: false, lines: unknown };
        const refs = files.reduce((n, f) => n + labelRefs(f.text, f).length, 0);
        return { ok: true, lines: [`${json.labels.length} 个标签；${files.length} 个文件里 ${refs} 处引用都已登记`] };
    },
    selfTest() {
        const cases = [];
        const t = (label, bad, errors) => cases.push({ label, bad, passed: bad ? errors.length > 0 : !errors.length });
        const v = (labels) => validateLabels({ labels });
        t("合格的 labels.json", false, v(LABELS));
        t("名字只差大小写也算重复", true, v([...LABELS, { name: "Type/Bug", color: "000000", description: "" }]));
        t("颜色带 #", true, v([{ name: "x", color: "#d73a4a", description: "" }]));
        t("说明超过 100 字符", true, v([{ name: "x", color: "d73a4a", description: "长".repeat(101) }]));
        t("缺 labels 数组", true, validateLabels({}));
        const refs = (text, yaml = true, rel = "f.mjs") => unknownRefs([{ rel, text, yaml }], LABELS);
        const wf = (line) => `jobs:\n  a:\n    steps:\n      - run: ${line}\n`;
        t(
            "workflow 按已登记的标签判断",
            false,
            refs(`    if: contains(github.event.pull_request.${BY_NAME}, 'type/bug')`),
        );
        t(
            "workflow 按没登记的标签判断",
            true,
            refs(`    if: contains(github.event.pull_request.${BY_NAME}, 'ci-skip')`),
        );
        t("label.name 比较没登记的标签", true, refs(`    if: github.event.${ONE} == 'release'`));
        t("gh 加没登记的标签", true, refs(wf(`gh pr edit "$PR" ${ADD} "needs-review"`)));
        t("gh 标签逗号列表里有一个没登记", true, refs(wf(`gh issue create ${FLAG} type/bug,triage`)));
        t("gh 标签已登记", false, refs(wf(`gh issue create ${FLAG}=type/bug`)));
        t("运行时才定的标签不查", false, refs(wf(`gh pr edit "$PR" ${ADD} "$LABEL"`)));
        t("注释行不查", false, refs(`# gh pr edit ${ADD} triage`, false));
        const jsdoc = `/**\n * 例：gh pr edit "$PR" ${ADD} triage\n */\nconst x = 1;`;
        t("JSDoc 块里的 * 续行不查", false, refs(jsdoc, false));
        t("单行 /* */ 注释不查", false, refs(`/* ${FLAG} triage */`, false));
        const block = `/*\ngh issue create ${FLAG} triage\n*/\ngh issue create ${FLAG} later`;
        t("块注释结束后照常查", true, refs(block, false));
        // 块注释结束之后、同一行里的代码
        const at = (text, line, rel = "f.mjs") =>
            refs(text, false, rel).join().startsWith(`${rel}:${line} `) ? ["x"] : [];
        t("JS 单行块注释后面的代码照查", true, at(`x();\n/* 说明 */ gh pr edit ${ADD} later`, 2));
        t("JS 块注释结束符后面的代码照查", true, at(`/*\n说明\n*/ gh issue create ${FLAG} later`, 3));
        t("JSDoc 结束符后面的代码照查", true, at(`/**\n * 说明\n */ gh issue create ${FLAG} later`, 3));
        t("PowerShell 单行块注释后面的代码照查", true, at(`<# 说明 #> gh pr edit $Pr ${ADD} later`, 1, "f.ps1"));
        t("PowerShell 块注释结束符后面的代码照查", true, at(`<#\n说明\n#> gh pr edit $Pr ${ADD} later`, 3, "f.ps1"));
        t("连着两段块注释后面的代码照查", true, at(`/* a */ /* b */ gh issue create ${FLAG} later`, 1));
        t("块注释后面又开一段跨行的块注释，不查", false, refs(`/* a */ /* b\n${FLAG} later\n*/`, false));
        t("块注释后面是行注释，不查", false, refs(`/* a */ // ${FLAG} later`, false));
        t("结束符前面的注释正文不查", false, refs(`/*\n${FLAG} later */ x();`, false));
        t("开头不在行首的块注释：续行不查", false, refs(`x(); /* 说明\n * ${FLAG} later\n * 完`, false));
        t("以 * 开头的行只跳过自己，后面的行照查", true, at(`* 说明\ngh issue create ${FLAG} later`, 2));
        t("PowerShell 的 <# #> 块不查", false, refs(`<#\n  gh pr edit $Pr ${ADD} triage\n#>`, false, "f.psm1"));
        // 块注释按扩展名认：别的语言里长得像的写法不能把后面整段跳过
        const sh = `case "$1" in\n    /*) echo ;;\nesac\ngh issue create ${FLAG} later`;
        t("shell 的 case 分支 /*) 不是块注释，后面照查", true, at(sh, 4, "f.sh"));
        t("shell 里以 * 开头的行照查", true, at(`  * ) gh issue create ${FLAG} later ;;`, 1, "f.sh"));
        t("PowerShell 里 /* 不是块注释，后面照查", true, at(`/*\ngh issue create ${FLAG} later`, 2, "f.ps1"));
        t("JS 里 <# 不是块注释，后面照查", true, at(`<#\ngh issue create ${FLAG} later`, 2));
        const dependabot = (items) => `updates:\n  - package-ecosystem: github-actions\n    labels:\n${items}`;
        t("dependabot 块式列表已登记", false, refs(dependabot("      - type/deps\n    schedule:\n")));
        t("dependabot 块式列表有没登记的", true, refs(dependabot("      - type/deps\n      - ci # 注释\n")));
        t("issue 模板行内列表有没登记的", true, refs('name: x\nlabels: ["type/bug", "triage"]\nbody: []\n'));
        t("issue 模板行内列表已登记", false, refs("name: x\nlabels: [type/bug]\n"));
        // 脚本：参数数组的写法要认，对象属性 labels: 不是标签，不带引号的值是变量
        t("脚本参数数组里没登记的标签", true, refs(`gh(["pr", "edit", pr, "${ADD}", "review-later"]);`, false));
        t("PowerShell 参数数组里没登记的标签", true, refs(`gh pr edit $Pr @('${FLAG}', 'later')`, false));
        t("脚本参数数组里的变量不查", false, refs(`gh(["pr", "edit", pr, "${ADD}", name]);`, false));
        t("脚本里的 labels: 属性不当 YAML 读", false, refs("    labels: json.labels,", false));
        const p = planLabels(
            [
                { name: "bug", color: "d73a4a", description: "缺陷" },
                { name: "external", color: "c5def5", description: "外部贡献" },
                { name: "Backlog", color: "ededed", description: "" },
            ],
            [
                { name: "bug", color: "D73A4A", description: "缺陷" },
                { name: "backlog", color: "ededed", description: "" },
                { name: "wontfix", color: "ffffff", description: "x" },
            ],
        );
        const plan = [
            p.create.length === 1 && p.create[0].name === "external",
            p.update.length === 1 && p.update[0].from.name === "backlog" && p.update[0].to.name === "Backlog",
            p.extra.length === 1 && p.extra[0].name === "wontfix",
        ];
        t("差异比对：新建、改名、多余各一项，颜色大小写不算差异", false, plan.every(Boolean) ? [] : ["计划不对"]);
        const same = planLabels(LABELS, LABELS);
        t("差异比对：一致时无事可做", false, same.create.length + same.update.length + same.extra.length ? ["x"] : []);
        const changed = planLabels(LABELS, [{ ...LABELS[0], description: "旧说明" }, LABELS[1]]);
        t("差异比对：说明不同要改", true, changed.update.length ? ["要改"] : []);
        return caseResult(cases);
    },
};
