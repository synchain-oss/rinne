# REAPER 7（macOS）实测记录：2026-12-29

## Summary (EN)

- **Host / OS**: REAPER 7.86, macOS 15.6.1, Apple M1 (arm64); VST3 and Audio Unit builds.
- **Build**: 0.9.0-preview.5, commit `7b0cacc9` (a preview build, not a release build).
- **Verdict**: partial; every item that was run passed, one of them only on the repeat (see below), with the same loop period and first-echo level in both formats. Every echo interval equals D (deviation 0 samples) at buffer sizes 64, 512 and 2048 at 48 kHz, and at 44.1 and 96 kHz; the first echo is at the expected level (−6.02 dB relative to the impulse). A full-speed offline render and a 1x offline render are sample-identical, and so are renders before and after save and reopen. With feedback at 0 the pair passes stereo and mono audio through unchanged. Neither plug-in reports latency. A compressor placed **before** Rinne Input (ReaComp, with and without about 10 ms of look-ahead) does not change the loop time. A pair inserted while the audio device is closed connects, and an export right after that contains the echoes. An Audio Unit Input paired with a VST3 Output works too. One passthrough export (44.1 kHz stereo) came out completely silent, dry signal included, and stayed silent with every plug-in disabled; the repeat passed, and a project without Rinne hit the same thing in this run, so it is not counted against Rinne; the cause is not known. Scripts drove the host; nobody listened. **Not tested**: live playback was not recorded and measured, the online render (the one that runs the plug-ins in real-time mode), Freeze, buffer sizes 256 and 1024.

## 环境

| 项 | 记录 |
|---|---|
| 宿主与版本 | REAPER 7.86，用独立的配置目录 |
| 系统与架构 | macOS 15.6.1（24G90），Apple M1（arm64） |
| 格式 | VST3 与 Audio Unit，各做一遍 |
| 采样率 | 48 kHz；另测 44.1 kHz 与 96 kHz |
| 构建 | 0.9.0-preview.5，提交前 8 位：`7b0cacc9`（预览构建） |
| 安装方式 | 系统级安装（`install-macos.sh --system`） |
| 系统 WebKit | 20621（低于 26.4，缩放固定为 100 %，见 KNOWN_ISSUES） |
| 上机日期 | 2026-12-29 |
| 操作方式 | 脚本操作宿主。每次加载都核对插件来自被测的那一份。没有人听 |
| 分析工具 | 随包的 `rinne_nulltest`，另有一套独立的量法互相核对。判据先用故意改坏的音频核对过，都判为不通过 |

这一趟由测试脚本驱动真实的 REAPER，被测的是发出的预览包，与仓内的[本机烟测工具](../testing/REAPER.md)不是一回事。

## 验收矩阵（七项，两种格式结论相同）

| 项 | 结论 | 依据与说明 |
|---|---|---|
| 实时播放 | 部分 | 只测了「回声还在响时停下再播」：两种格式各 5 次，开头都没有旧回声（最高 −108 dBFS）。没有把实时播放录下来量间隔 |
| 离线导出 | 通过 | 有一次直通导出整段没有声音，重做后通过，见下面的「其他」。全速离线渲染与 1x 离线渲染（REAPER 的 1x Offline）逐样本相同。两种都对插件报离线模式；报实时模式的在线渲染（Online Render）没有测 |
| Freeze | 未测 | |
| 保存重开 | 通过 | 参数与状态不变，重开前后的渲染逐样本相同 |
| 缓冲 | 部分通过 | 64 / 512 / 2048 三档都通过；256 与 1024 没有测 |
| ASIO-Guard | 不适用 | ASIO-Guard 是 Cubase 的功能 |
| 环路周期对 D | 通过 | 下表各项的间隔都等于 D，偏差 0 |

## 实测数据

Rinne Input：反馈量 50 %、混合 50 %、D 为 100 ms，其余默认。测试信号一个单冲激（0.9，48 kHz 时在 1.5 秒处）。首回声的应有值是冲激的一半（−6.021 dB）。

### 回声间隔与首回声

VST3 与 Audio Unit 的数字相同。

| 采样率 | 设备缓冲 | 间隔（样本） | 偏差 | 首回声对冲激 |
|---|---|---|---|---|
| 48 kHz | 64 | 4800 | 0 | −6.021 dB |
| 48 kHz | 512 | 4800 | 0 | −6.021 dB |
| 48 kHz | 2048 | 4800 | 0 | −6.021 dB |
| 44.1 kHz | 512 | 4410 | 0 | −6.021 dB |
| 96 kHz | 512 | 9600 | 0 | −6.021 dB |

Audio Unit 的 Rinne Input 配 VST3 的 Rinne Output（48 kHz，缓冲 512）：间隔 4800，偏差 0，首回声 −6.021 dB。

### Rinne Input 之前放压缩器

链：ReaComp → Rinne Input → Rinne Output，48 kHz，缓冲 512，两种格式结果相同。

| ReaComp | 它上报的延迟（样本） | 间隔（样本） | 偏差 | 首回声对冲激 | 冲激的位置与电平 |
|---|---|---|---|---|---|
| 默认 | 0 | 4800 | 0 | −6.021 dB | 不变 |
| Pre-comp 9.8 ms | 468 | 4800 | 0 | −6.021 dB | 不变（宿主补偿了延迟） |

### 声卡没有打开时插入一对

先关掉声卡，再插入一对，不播放，直接导出；再导一次、保存重开后、打开声卡后各导一次。两种格式的四次导出都是间隔 4800、偏差 0、首回声 −6.021 dB。

### 其他

- 直通：反馈量 0 时，44.1 / 48 / 96 kHz、立体声与单声道，加不加这一对都逐样本相同。
- 上报延迟：两个插件都是 0。
- 稳定性：两个插件的窗口各开关 20 次，没有越来越慢；各连加连删 25 次，没有崩溃。
- 同一趟里，两个 Audio Unit 都通过了系统的 `auval`，两种格式都通过了 pluginval 强度 5。
- 有一次导出整段没有声音，连原声都没有（44.1 kHz 立体声直通，VST3）。把工程里的插件全部停用再导，仍然没有声音；重做一次就正常，上面写的是重做的结果。同一趟里，工程中没有 Rinne 的一项测试也遇到过一次，所以不算在 Rinne 头上。原因没有查明。测试程序对每份导出都查了是不是整段没有声音，这一趟只遇到这两次，其他各项的导出不受影响。

## 不涵盖

- 实时播放的录音与测量；在线渲染（Online Render）；Freeze；缓冲 256 与 1024；同时打开多个工程。
- 环内放其他插件（见 [Cubase 的记录](2026-11-07-cubase-pro-15-win.md)）。
- 听感没有人听。
- REAPER 的其他版本。
