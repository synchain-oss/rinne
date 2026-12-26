// SPDX-License-Identifier: GPL-3.0-or-later
//
// 页面冒烟的端口冒烟（无头浏览器）：临时端口落在 fetch 的禁用表里时（见 lib/ports.mjs），冒烟不该因此偶发红。
//   ① 禁用表里的每个端口，Node 的 fetch 确实当场拒绝（bad port）；
//   ② 静态服务器分到禁用端口会换一个，一直分到就抛错；
//   ③ 浏览器的调试端口落在禁用端口上会重起，单独计数、不占「没开出端口」的重试次数，重起后能正常开页；一直落在上面就抛错写明端口。
// 只有 ③ 的最后一段要真浏览器：没有浏览器时那一段记成跳过项，其余照跑、照样判红。本机同时只能有一个浏览器冒烟。
//
// 用法：node web-preview/tests/smoke-ports-page.mjs [仓库根]

import http from "node:http";
import { createRun } from "./lib/harness.mjs";
import { BlockedPort, findBrowser, launchBrowser, LAUNCH_POLICY, withLaunchRetry } from "./lib/browser.mjs";
import { BLOCKED_PORTS, isBlockedPort } from "./lib/ports.mjs";
import { listenUsable } from "./lib/static-server.mjs";

const run = createRun("页面冒烟的端口");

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

// ---- ③ 浏览器：先用假的启动与假时钟核对计数（S = 没在时限内开出端口，B = 端口不能用，其他 = 起来了）
const retryCase = async (script) => {
    let t = 0;
    const pauses = [];
    const attempt = async (k) => {
        const what = script[Math.min(k, script.length) - 1];
        if (what === "B") return new BlockedPort(6664 + k);
        if (what === "S") {
            t += LAUNCH_POLICY.waitMs;
            return null;
        }
        return 9222;
    };
    const clock = { now: () => t, wait: async (ms) => void (pauses.push(ms), (t += ms)) };
    return withLaunchRetry(attempt, LAUNCH_POLICY, clock).then(
        (ok) => ({ ok, pauses, why: "没抛错" }),
        (e) => ({ pauses, why: e.message, launches: e.launchAttempts }),
    );
};
{
    const five = await retryCase("BBBBB+");
    run.eq(
        [five.ok?.attempts, five.pauses],
        [6, [0, 0, 0, 0, 0]],
        "重试计数：连着 5 次端口不能用，第 6 次起来，不退避",
    );
    const mixed = await retryCase("BSBSB+");
    run.eq(
        [mixed.ok?.attempts, mixed.pauses],
        [6, [0, 1000, 0, 2000, 0]],
        "重试计数：两种交替出现，各算各的，退避只跟着「没开出端口」走",
    );
    const slow = await retryCase("BSSS+");
    run.check(
        slow.launches === 4 && /3 次没在 10 秒内/.test(slow.why) && /1 次的调试端口在/.test(slow.why),
        `重试计数：没开出端口满 3 次就抛错，写明两种各几次，实得 ${slow.why}`,
    );
    const never = await retryCase("B");
    run.check(
        never.launches === LAUNCH_POLICY.blockedAttempts && /6665、6666/.test(never.why) && !/没在/.test(never.why),
        `重试计数：端口一直不能用，起满 ${LAUNCH_POLICY.blockedAttempts} 次后抛错，只写真实原因与端口，实得 ${never.why}`,
    );
}
if (!findBrowser()) {
    run.skipItem("真浏览器换端口", "没有 Chromium 系浏览器");
} else {
    // 「没开出端口」只许 2 次，端口不能用也给 2 次：混在一起算的话这里就已经抛错了。总时长放宽：满载的机器上收掉一次要十几秒
    const n = 2;
    const { seen, blocked } = blockFirst(n);
    const policy = { ...LAUNCH_POLICY, attempts: n, totalMs: 150000 };
    const browser = await launchBrowser({ width: 200, height: 100, blocked, policy });
    try {
        run.eq(seen.length, n + 1, "浏览器：前两次的调试端口不能用，换到第三个端口");
        run.check(browser.launch.retries >= n, `浏览器：重起次数记进 launch，实得 ${browser.launch.retries}`);
        const page = await browser.newPage();
        run.eq(await page.eval("1 + 1"), 2, "浏览器：重起之后能正常开页");
    } finally {
        await browser.close();
    }
}
run.finish();
