// SPDX-License-Identifier: GPL-3.0-or-later
//
// 临时端口里不能用的那几个。fetch 标准（https://fetch.spec.whatwg.org/#port-blocking）列了一批端口，Node 的 fetch、WebSocket 与浏览器
// 都拒绝访问（Node 报 bad port，Chromium 报 ERR_UNSAFE_PORT）。多数系统的临时端口从 32768 或 49152 起，碰不到；有的机器从 1024 起、
// 按顺序往上发，浏览器的调试端口或静态服务器就会落在上面，冒烟还没开始就断。这里只列 1024 以上的：再小的系统不会当临时端口发。

export const BLOCKED_PORTS = Object.freeze([
    1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

export const isBlockedPort = (port) => BLOCKED_PORTS.includes(port);
