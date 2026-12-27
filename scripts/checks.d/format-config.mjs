// SPDX-License-Identifier: GPL-3.0-or-later
//
// 格式检查只读登记过的配置（docs-truth 的一部分）。clang-format 与 prettier 会沿目录往上找配置，离文件最近的那份生效，
// 所以在子目录里加一份配置，就能放松那里的格式检查，而它不在基础设施清单里、不用维护者批准。两条判据：
//   nested   入库的格式配置只许是仓根那三份（ALLOWED，都在基础设施清单里）。认得的名字：prettier 的 .prettierrc 一族、
//            prettier.config.*、package.json / package.yaml 的 prettier 字段，clang-format 的 .clang-format、_clang-format、
//            .clang-format-ignore，以及 prettier 也会读的 .editorconfig。仓根的其他名字同样不许：它们可能比登记的那份优先；
//   ignored  入库的文件不得命中仓根的 .gitignore：prettier 默认跳过它命中的文件，格式检查就看不到了。
// 名字不分大小写：Windows 与 mac 上检出后就是同一个文件。子目录里的 .gitignore 与 .prettierignore 不查：prettier 只读
// 运行目录（仓根）里的那两份。

import fs from "node:fs";
import path from "node:path";
import { caseResult, git, readText, tempRepo, trackedFiles } from "../lib/check-kit.mjs";
import { isInfraPath } from "../lib/infra-paths.mjs";

/** 格式检查用的配置，都在仓根。 */
export const ALLOWED = [".clang-format", ".prettierrc.json", ".editorconfig"];
const CONFIG =
    /^(?:\.prettierrc(?:\.\w+)?|prettier\.config\.\w+|\.editorconfig|[._]clang-format|\.clang-format-ignore)$/i;

/** package.json / package.yaml 里有没有 prettier 字段；JSON 读不懂时按有处理。 */
function hasPrettierField(name, text) {
    if (/\.yaml$/i.test(name)) return /^["']?prettier["']?\s*:/m.test(text);
    try {
        return Object.hasOwn(Object(JSON.parse(text)), "prettier");
    } catch {
        return true;
    }
}

/** paths：入库的仓内相对路径；read(p) 返回文本；ignored：入库却命中仓根 .gitignore 的路径。返回错误列表。 */
export function checkFormatConfig({ paths, read, ignored = [] }) {
    const errors = [];
    for (const p of paths) {
        if (ALLOWED.includes(p)) continue;
        const name = p.slice(p.lastIndexOf("/") + 1);
        if (CONFIG.test(name)) errors.push(`${p} 会改变格式检查，配置只许是仓根的 ${ALLOWED.join("、")}`);
        else if (/^package\.(?:json|yaml)$/i.test(name) && hasPrettierField(name, read(p) ?? "")) {
            errors.push(`${p} 里的 prettier 字段会改变格式检查（或文件读不懂），配置写在 .prettierrc.json 里`);
        }
    }
    errors.push(...ignored.map((p) => `${p} 已入库，却被仓根的 .gitignore 命中：prettier 会跳过它`));
    return errors;
}

/** 入库却命中仓根 .gitignore 的文件；没有 .gitignore 时为空。 */
export function ignoredTracked(root, opts = {}) {
    if (!fs.existsSync(path.join(root, ".gitignore"))) return [];
    // prettier 匹配忽略规则时不分大小写；git 默认跟着文件系统走，这里固定成一样
    const args = ["-c", "core.ignorecase=true", "ls-files", "-z", "--cached", "--ignored", "--exclude-from=.gitignore"];
    return git(args, { cwd: root, ...opts })
        .split("\0")
        .filter(Boolean);
}

export function selfTest() {
    const cases = [];
    const t = (label, bad, errors) => cases.push({ label, bad, passed: bad ? errors.length > 0 : !errors.length });
    const at = (p, text = "") => checkFormatConfig({ paths: [...ALLOWED, p], read: () => text });
    t("仓根登记的三份", false, checkFormatConfig({ paths: ALLOWED, read: () => "" }));
    t(
        "登记的三份都在基础设施清单里",
        false,
        ALLOWED.filter((p) => !isInfraPath(p)),
    );
    for (const p of [
        "web/.prettierrc",
        "web/.prettierrc.json",
        "web/.prettierrc.toml",
        "web/prettier.config.mjs",
        "src/core/.clang-format",
        "src/core/_clang-format",
        "src/.clang-format-ignore",
        "scripts/.editorconfig",
        "web/.PrettierRC",
        // 仓根的其他名字：优先级可能高过登记的那份
        ".prettierrc",
        "prettier.config.js",
        "_clang-format",
    ])
        t(`多出一份 ${p}`, true, at(p));
    t("package.json 带 prettier 字段", true, at("web/package.json", '{ "prettier": { "printWidth": 200 } }'));
    t("package.json 读不懂", true, at("web/package.json", "{"));
    t("package.yaml 带 prettier 字段", true, at("web/package.yaml", "name: x\nprettier:\n  semi: false\n"));
    t("package.json 不带 prettier 字段", false, at("web/package.json", '{ "name": "prettier" }'));
    t("package.yaml 不带 prettier 字段", false, at("web/package.yaml", "name: prettier\n"));
    t("名字相近的文件", false, at("docs/prettierrc.md"));
    // 仓根的钉版文件与忽略清单不是这里要拦的配置
    for (const p of [".clang-format-version", ".prettier-version", ".prettierignore"])
        t(`仓根的 ${p} 照旧允许`, false, at(p));
    // 真跑 git：入库之后才被 .gitignore 命中的文件
    const repo = tempRepo();
    try {
        const run = () =>
            checkFormatConfig({ paths: [], read: () => "", ignored: ignoredTracked(repo.dir, { env: repo.env }) });
        repo.write("web/app.js", "x\n");
        repo.git(["add", "-A"]);
        t("没有 .gitignore", false, run());
        repo.write(".gitignore", "build/\n");
        t(".gitignore 没有命中入库的文件", false, run());
        repo.write(".gitignore", "build/\nweb/\n");
        t(".gitignore 命中入库的文件", true, run());
        repo.git(["config", "core.ignorecase", "false"]);
        repo.write(".gitignore", "WEB/\n");
        t(".gitignore 只差大小写也算命中", true, run());
    } finally {
        repo.cleanup();
    }
    return caseResult(cases);
}

export default {
    name: "format-config",
    group: "docs",
    inputs: [],
    run(ctx) {
        const errors = checkFormatConfig({
            paths: trackedFiles(ctx.root),
            read: (p) => readText(path.join(ctx.root, p)),
            ignored: ignoredTracked(ctx.root),
        });
        return { ok: errors.length === 0, lines: errors };
    },
    selfTest,
};
