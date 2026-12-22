// SPDX-License-Identifier: GPL-3.0-or-later
//
// 跟踪路径的大小写（docs-truth 的一部分），两条判据。
// 一、不得只差大小写。Windows 与 mac 的文件系统不区分大小写：Src/ 与 src/、
// Scripts/hooks/x 与 scripts/hooks/x 在那里是同一个目录或文件，检出时一份会悄悄盖掉另一份，按路径定档与认定基础设施
// 的规则也会被绕开。逐个比较全部跟踪路径与它们的每一级目录前缀，统一成 NFC 再小写后相同、写法却不同即判红；
// 上一级目录已经冲突时只报上一级。
// 二、源码与脚本的扩展名一律小写，CMakeLists.txt 等构建文件名照 CMake 的写法。x.CPP 或 CMAKELISTS.TXT 在 Windows 上
// 照样参与构建，按扩展名或文件名挑文件的检查（clang-format、离线、模块闭包、冻结契约）却看不到它。

import { caseResult, trackedFiles } from "../lib/check-kit.mjs";

/** paths：仓内相对路径（正斜杠）。返回冲突说明，例如 "Src 与 src"。 */
export function caseCollisions(paths) {
    const spellings = new Map();
    for (const p of paths) {
        const parts = p.split("/");
        for (let i = 1; i <= parts.length; i++) {
            const prefix = parts.slice(0, i).join("/");
            const key = prefix.normalize("NFC").toLowerCase();
            if (!spellings.has(key)) spellings.set(key, new Set());
            spellings.get(key).add(prefix);
        }
    }
    const clash = new Set([...spellings].filter(([, s]) => s.size > 1).map(([k]) => k));
    const parent = (k) => k.slice(0, Math.max(0, k.lastIndexOf("/")));
    return [...clash].filter((k) => !clash.has(parent(k))).map((k) => [...spellings.get(k)].sort().join(" 与 "));
}

/** 扩展名必须小写的文件类型：C/C++/Objective-C++、CMake、脚本、页面与配置。 */
const LOWER_EXT = new Set(
    (
        "c cc cpp cxx h hh hpp hxx inl ipp m mm rc def asm s cmake " +
        "js mjs cjs css html ps1 psm1 psd1 sh bat cmd py lua json yml yaml toml"
    ).split(" "),
);
/** 写法固定的构建文件名，按小写查。 */
const BUILD_FILES = new Map(
    ["CMakeLists.txt", "CMakePresets.json", "CMakeUserPresets.json"].map((n) => [n.toLowerCase(), n]),
);

/** 扩展名或构建文件名的大小写不规范的路径：[{ path, want }]，want 是应有的文件名。 */
export function oddCase(paths) {
    return paths.flatMap((p) => {
        const name = p.slice(p.lastIndexOf("/") + 1);
        const ext = name.slice(name.lastIndexOf(".") + 1);
        let want = BUILD_FILES.get(name.toLowerCase());
        if (!want && name.includes(".") && LOWER_EXT.has(ext.toLowerCase())) {
            want = name.slice(0, name.length - ext.length) + ext.toLowerCase();
        }
        return want && want !== name ? [{ path: p, want }] : [];
    });
}

export function selfTest() {
    const cases = [
        [
            "互不冲突的路径",
            false,
            ["src/core/a.cpp", "tests/core/a.cpp", "README.md", "docs/README.md", "docs/adr/a.md"],
        ],
        ["TESTS/ 与 tests/", true, ["tests/core/a.cpp", "TESTS/core/b.cpp"]],
        ["Src/ 与 src/ 下的不同文件", true, ["src/core/a.cpp", "Src/core/evil.cpp"]],
        [
            "Scripts/hooks/ 与 scripts/hooks/ 下同名的文件",
            true,
            ["scripts/hooks/pre-push.mjs", "Scripts/hooks/pre-push.mjs"],
        ],
        ["只差大小写的两个文件", true, ["README.md", "readme.md"]],
        ["深层目录只差大小写", true, ["docs/adr/a.md", "docs/ADR/b.md"]],
    ].map(([label, bad, paths]) => {
        const hits = caseCollisions(paths);
        return { label, bad, passed: bad ? hits.length > 0 : hits.length === 0 };
    });
    // 上一级冲突时只报上一级，不把下面每一层都列一遍
    const one = caseCollisions(["src/core/a.cpp", "Src/core/b.cpp"]);
    cases.push({ label: "只报最上面冲突的那一级", bad: false, passed: one.length === 1 && one[0] === "Src 与 src" });
    for (const [label, bad, p] of [
        ["规范的源码与构建文件名", false, "tools/new/CMakeLists.txt"],
        ["小写扩展名、主名带大写", false, "src/input/InputProcessor.cpp"],
        ["许可文本的 .LICENSE 不是源码扩展名", false, "third_party/notices/zlib.LICENSE"],
        ["没有扩展名的文件", false, "scripts/hooks/C"],
        ["大写的源码扩展名", true, "newdir/x.CPP"],
        ["大小写混写的头文件扩展名", true, "newdir/x.Hpp"],
        ["大写的 .cmake", true, "newdir/Rinne.CMAKE"],
        ["大写的脚本扩展名", true, "scripts/x.PS1"],
        ["全大写的 CMAKELISTS.TXT", true, "newdir/CMAKELISTS.TXT"],
        ["全小写的 cmakelists.txt", true, "newdir/cmakelists.txt"],
        ["小写的 cmakepresets.json", true, "cmakepresets.json"],
    ]) {
        const hits = oddCase([p]);
        cases.push({ label, bad, passed: bad ? hits.length === 1 : hits.length === 0 });
    }
    const [fix] = oddCase(["a/CMAKELISTS.TXT"]);
    cases.push({ label: "报出应有的写法", bad: false, passed: fix?.want === "CMakeLists.txt" });
    return caseResult(cases);
}

export default {
    name: "path-case",
    group: "docs",
    inputs: [],
    run(ctx) {
        const files = trackedFiles(ctx.root);
        const lines = [
            ...caseCollisions(files).map((h) => `跟踪路径只差大小写：${h}`),
            ...oddCase(files).map((o) => `文件名的大小写不规范：${o.path}，应为 ${o.want}`),
        ];
        return { ok: lines.length === 0, lines };
    },
    selfTest,
};
