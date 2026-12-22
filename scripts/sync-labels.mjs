// SPDX-License-Identifier: GPL-3.0-or-later
//
// 比对 GitHub 上的标签与 .github/labels.json（唯一真源，格式与引用由 scripts/checks.d/labels.mjs 核对）。只读，不写 GitHub。
//   node scripts/sync-labels.mjs --dry-run [--repo synchain-oss/rinne]
//        列出缺少的、不一致的（颜色、说明，或只差大小写的名字）和真源里没有的标签
// 真正的同步用组织标准（synchain-oss/ci-workflows 的 labels/）里的脚本，按维护者批准过的计划执行。那边有旧名到新名的
// 改名规则，这里没有：同步之前，旧名在这里显示为「多余」、新名显示为「缺少」，不代表要删掉旧标签再新建。
// 以维护者身份调 gh：token 取自 `gh auth token --user DLsnows`，先核对它确实解析为 DLsnows。
// 名字按大小写不敏感匹配，与 GitHub 的口径一致。

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, assertNodeVersion, isMain } from "./lib/check-kit.mjs";
import { planLabels, validateLabels } from "./checks.d/labels.mjs";

const LOGIN = "DLsnows";
const REPO = "synchain-oss/rinne";

function maintainerToken() {
    const r = spawnSync("gh", ["auth", "token", "--user", LOGIN], { encoding: "utf8" });
    const token = (r.stdout || "").trim();
    if (r.status !== 0 || !token) throw new Error(`取不到 ${LOGIN} 的 gh 凭据（先 gh auth login）`);
    return token;
}

function gh(args, token) {
    const r = spawnSync("gh", args, {
        encoding: "utf8",
        env: { ...process.env, GH_TOKEN: token },
        maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0)
        throw new Error(`gh ${args.slice(0, 3).join(" ")} 失败：${(r.stderr || "").trim().split("\n")[0]}`);
    return r.stdout;
}

const current = (repo, token) =>
    gh(["api", "--paginate", `repos/${repo}/labels?per_page=100`, "--jq", ".[] | @json"], token)
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l))
        .map(({ name, color, description }) => ({ name, color, description: description || "" }));

const show = (l) => `${l.name}（#${l.color}）${l.description ? ` ${l.description}` : ""}`;

function printPlan(plan) {
    for (const l of plan.create) console.log(`缺少  ${show(l)}`);
    for (const { from, to } of plan.update) {
        const what = [
            from.name !== to.name && `名字 ${from.name} → ${to.name}`,
            from.color.toLowerCase() !== to.color && `颜色 #${from.color} → #${to.color}`,
            (from.description || "") !== to.description && `说明「${from.description}」→「${to.description}」`,
        ].filter(Boolean);
        console.log(`不同  ${from.name}：${what.join("；")}`);
    }
    for (const l of plan.extra) console.log(`多余  ${show(l)}`);
    if (!plan.create.length && !plan.update.length && !plan.extra.length) console.log("已与 .github/labels.json 一致");
}

const USAGE = "用法：--dry-run [--repo owner/name]（只读；同步用组织标准里的脚本）";

/** 只认 --dry-run 与 --repo；别的参数（含以前的 --apply、--prune）一律拒绝，不默默忽略。 */
function parseArgs(argv) {
    let repo = REPO;
    let dryRun = false;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === "--dry-run") dryRun = true;
        else if (argv[i] === "--repo") repo = argv[++i];
        else throw new Error(`不认识的参数 ${argv[i]}。${USAGE}`);
    }
    if (!dryRun) throw new Error(USAGE);
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "")) throw new Error("--repo 要写成 owner/name");
    return repo;
}

function main(argv) {
    assertNodeVersion();
    const repo = parseArgs(argv);
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, ".github", "labels.json"), "utf8"));
    const errors = validateLabels(json);
    if (errors.length) throw new Error(`.github/labels.json 有问题：\n${errors.join("\n")}`);
    const token = maintainerToken();
    const login = gh(["api", "user", "--jq", ".login"], token).trim();
    if (login !== LOGIN) throw new Error(`gh 凭据解析为 ${login}，不是 ${LOGIN}`);
    console.log(`${repo}：真源 ${json.labels.length} 个标签（只读比对，不改任何东西）`);
    printPlan(planLabels(json.labels, current(repo, token)));
    return 0;
}

if (isMain(import.meta.url)) {
    try {
        process.exitCode = main(process.argv.slice(2));
    } catch (e) {
        console.error(`sync-labels：${e.message}`);
        process.exitCode = 1;
    }
}
