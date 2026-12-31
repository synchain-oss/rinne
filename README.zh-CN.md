[English](README.md) | **简体中文**

# Synchain Rinne（回环）

> 让一条通道的信号经过你自己的插件，再接回这条通道，形成反馈；环路延迟由你设定。

<p align="center"><img src="docs/images/readme/rinne-input-zh.webp" alt="Rinne Input 窗口：反馈量大旋钮在 72%，环路延迟 100 毫秒，还有回送音色、限制器、紧急切断按钮和电平表" width="760"></p>
<p align="center"><sub>Rinne Input：反馈量、环路延迟、回送音色和安全设置都在一个窗口。真实界面，演示数据。</sub></p>

插入链是单向的：每个插件只处理一遍声音。Rinne 是一对插件，**Rinne Input** 和 **Rinne Output**，把插入链上两者之间的那一段变成反馈环路。这一段末尾的信号，经过你设定的延迟，送回同一条通道上这一段的开头。它适合在 DAW 里做混音或声音设计、想让反馈经过自己的插件的人。

Rinne 读作 *RIN-neh*，取自日文「輪廻」，与中文「轮回」同字；中文名「回环」。

[官网](https://www.synchain.cn/zh) · [插件放哪里](#插件放哪里) · [用户指南](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/USER_GUIDE.zh-CN.md) · [从源码构建](#从源码构建)

> **状态：开发中，尚未发布。** 现在还没有可以下载的版本。0.9.0 版正在 [`feature/v1` 分支](https://github.com/synchain-oss/rinne/tree/feature/v1)上开发和测试。第一个版本发布之前，想试用只能[从源码构建](#从源码构建)。

> **警告：** 反馈可能在一瞬间变得很响。Rinne 的反馈量从 0 开始，带有限制器和紧急切断（Panic），但放进环路的插件仍可能把电平抬高，任何软件都无法保证环路不会啸叫。试用时请把监听音箱和耳机调小。

## 为什么用 Rinne

- **反馈经过你自己的插件。** 环路里的延迟、失真、均衡或混响，声音每绕一圈就再经过一遍。
- **环路延迟固定不变。** 延迟是固定的采样数，不随缓冲大小和导出方式变化。这一点已在 Windows 的 Cubase Pro 15 里实测，Audio Unit 版本也在 macOS 的 LUNA 里实测；缓冲大小这一项，在 Windows 和 macOS 的 REAPER 7 里也测过。
- **用你习惯的单位来设。** 毫秒、采样数，或者跟随宿主速度的音符时值，最长 4000 毫秒。最短能设到多少取决于缓冲大小，窗口里的「最小」会标出来。
- **反馈量从 0 开始。** 限制器和失控保护默认开启，回送在半秒内淡入。
- **紧急切断只切回送。** 按一下就停掉反馈，干声照常播放。
- **免费、开源、不联网。** 以 GPL-3.0-or-later 授权，可以用在商业作品里。Rinne 不发起任何网络连接，不需要账号，也不收集数据。

## 插件放哪里

<p align="center"><img src="docs/images/readme/rinne-insert-chain-zh.webp" alt="一条混音通道的插入链：先是 Rinne Input，中间是失真和均衡，最后是 Rinne Output，一条箭头从 Rinne Output 回到 Rinne Input。推子、声像和发送在环路外" width="100%"></p>
<p align="center"><sub>两个插件在一条通道里的位置。示意图。放在 Rinne Input 之前的插件不进环路。</sub></p>

1. 把 **Rinne Input** 插在你想纳入环路的第一个插件之前（最简单是插入链第一格），把 **Rinne Output** 插在最后一个之后。像 Cubase 这样插入链里分出推子前区的宿主，要把它留在推子前区；其他宿主放在插入链最后一格就可以。
2. 确认两个插件的指示灯都显示「已连接」。两边的组（A 到 H）一致才会连接，新插入的插件会自己挑一个组。
3. 先把监听音量调低，再把反馈量从 0 慢慢加大，然后设定环路延迟和混合。出了问题就按「紧急切断」。

<p align="center"><img src="docs/images/readme/rinne-input-feedback-zh.gif" alt="Rinne Input 里的反馈量旋钮从 0% 升到约 90% 再回落，回送电平表跟着升降" width="640"></p>
<p align="center"><sub>在 Rinne Input 里推高反馈量，回送电平跟着上来。真实界面，演示数据，无声。</sub></p>

<p align="center"><img src="docs/images/readme/rinne-output-zh.webp" alt="Rinne Output 窗口：A 组，「已连接」指示灯，两个插件所在的轨道名一致" width="420"></p>
<p align="center"><sub>Rinne Output 把环路尾端送回去，只负责配对。真实界面，演示数据。</sub></p>

Rinne Input 之前也可以放插件：它们只处理一次原声，不在环路里，比如先给人声加压缩。推子、声像和发送也不在环路里。绕一圈的时间是环路延迟加上环路里各个插件自身的延迟。如果你用过 Synchain 的 SCVB，请注意它的 Input 和 Output 方向正好相反。

## 平台与宿主

- **Windows 10 或 11（x64）：** VST3，需要 Microsoft Edge WebView2 运行时。
- **macOS 11 或更高、Apple Silicon：** VST3 与 Audio Unit，其中 Audio Unit 版本是 beta。宿主必须原生运行，界面使用系统 WebKit（15.4 或更高）。macOS 版没有 Apple Developer ID 签名，也未经公证。
- **不支持：** GarageBand、Pro Tools（AAX）、CLAP、VST2、Linux、Intel Mac，以及在 Rosetta 下运行的宿主。

目前的测试都是在预览构建上做的，多数只覆盖了验收项目的一部分：

| 宿主 | 系统 | 格式 | 目前测了什么 |
| --- | --- | --- | --- |
| Cubase Pro 15 | Windows | VST3 | 七项验收项目全部通过（2026-11-03） |
| REAPER 7 | Windows | VST3 | 部分验收项目（2026-12-25） |
| REAPER 7 | macOS | VST3 与 Audio Unit | 部分验收项目（2026-12-29） |
| LUNA 3 | macOS | 只测了 Audio Unit | 部分验收项目（2026-12-25、2026-12-29） |
| LUNA 3 | Windows | VST3 | 部分验收项目，只测了一档缓冲（2026-12-20） |

还在等第一次测试的有：Cubase 14、Cubase Artist 与 Elements、macOS 上的 Cubase、Nuendo、Ableton Live、Studio One、Bitwig、FL Studio 和 Logic Pro。每个宿主测了哪些项目，见 [DAW_COMPATIBILITY](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/DAW_COMPATIBILITY.md)（英文）。

## 从源码构建

现在还没有可以下载的版本，想试用只能自己构建。直接 `git clone` 得到的是 `dev` 分支，里面没有源码，所以要指定 `feature/v1`：

```powershell
git clone --branch feature/v1 https://github.com/synchain-oss/rinne.git
cd rinne
pwsh scripts/build.ps1 -JucePath <JUCE checkout>
```

上面是 Windows 的步骤。构建时不会下载 JUCE，需要你自己准备一份 JUCE，并切到 `.juce-commit` 里写的那个提交。macOS 的步骤和完整的工具清单见 [BUILDING](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/BUILDING.md)（英文）。

第一个版本发布后，插件会以 zip 的形式放在本仓库的 Releases 页；两个插件要装同一个版本。

## 文档

下面这些文档都在 `feature/v1` 分支上：

- [用户指南](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/USER_GUIDE.zh-CN.md)：放置、控件、安全、导出、故障排查
- [安装](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/INSTALL.md)与[构建](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/BUILDING.md)
- [宿主兼容性](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/DAW_COMPATIBILITY.md)与[已知问题](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/KNOWN_ISSUES.md)
- [更新日志](https://github.com/synchain-oss/rinne/blob/feature/v1/CHANGELOG.md)

## 许可

Rinne 免费开源，以 [GPL-3.0-or-later](LICENSE) 授权，可以用在商业作品里。本软件不提供任何担保。

## Synchain 的其他项目

Rinne 由 [Synchain](https://www.synchain.cn/zh) 制作。

- [SCVB](https://github.com/synchain-oss/scvb)：多轨人声的自动声像与音量平衡
- [Miciri](https://github.com/synchain-oss/miciri)：检查人声录音设置的插件（开发中）
