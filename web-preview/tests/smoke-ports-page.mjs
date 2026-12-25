// SPDX-License-Identifier: GPL-3.0-or-later
//
// 页面冒烟的端口冒烟（无头浏览器）：临时端口落在 fetch 的禁用表里时（见 lib/ports.mjs），冒烟不该因此偶发红。
//   ① 禁用表里的每个端口，Node 的 fetch 确实当场拒绝（bad port）；
//   ② 静态服务器分到禁用端口会换一个，一直分到就抛错；
//   ③ 浏览器的调试端口落在禁用端口上会重起，重起后能正常开页。
// 浏览器缺失时整套跳过（退出码 2），不是通过。本机同时只能有一个浏览器冒烟。
//
// 用法：node web-preview/tests/smoke-ports-page.mjs [仓库根]

import http from "node:http";
import { createRun } from "./lib/harness.mjs";
import { findBrowser, launchBrowser } from "./lib/browser.mjs";
import { BLOCKED_PORTS, isBlockedPort } from "./lib/ports.mjs";
import { listenUsable } from "./lib/static-server.mjs";

const run = createRun("页面冒烟的端口");
if (!findBrowser()) run.skip("没有 Chromium 系浏览器");

/** 前 n 次说「不能用」，之后都能用；seen 记下问过的端口。 */
const blockFirst = (n) => {
    const seen = [];
    return { seen, blocked: (port) => (seen.push(port), seen.length <= n) };
};

// ---- ① 禁用表
for (const port of BLOCKED_PORTS) {
    const why = await fetch(`http://127.0.0.1:${port}/`).then(
        () => "连上了",
        (e) => e.cause?.message || e.message,
    );
    run.eq(why, "bad port", `禁用表里的 ${port}：Node 的 fetch 应当场拒绝`);
}
run.eq([isBlockedPort(6667), isBlockedPort(8833), isBlockedPort(49152)], [true, false, false], "认端口：表内与表外");

// ---- ② 静态服务器
{
    const server = http.createServer((req, res) => res.end("ok"));
    const { seen, blocked } = blockFirst(2);
    const port = await listenUsable(server, { blocked });
    run.eq([seen.length, seen[2] === port], [3, true], "静态服务器：前两个端口不能用，第三个才用");
    run.eq(await (await fetch(`http://127.0.0.1:${port}/`)).text(), "ok", "静态服务器：换过端口之后能访问");
    await new Promise((r) => server.close(r));
    const never = await listenUsable(server, { blocked: () => true, tries: 3 }).then(
        () => "没抛错",
        (e) => e.message,
    );
    run.check(/连着 3 次/.test(never), `静态服务器：一直分到禁用端口应抛错并写明次数，实得 ${never}`);
    run.eq(server.listening, false, "静态服务器：抛错之前已放掉端口");
    server.close(); // 判红时服务器可能还开着：不关，进程退不出去
}

// ---- ③ 浏览器
{
    const { seen, blocked } = blockFirst(1);
    const browser = await launchBrowser({ width: 200, height: 100, blocked });
    try {
        run.eq([browser.launch.retries, seen.length], [1, 2], "浏览器：第一次的调试端口不能用，重起一次");
        const page = await browser.newPage();
        run.eq(await page.eval("1 + 1"), 2, "浏览器：重起之后能正常开页");
    } finally {
        await browser.close();
    }
}
run.finish();
