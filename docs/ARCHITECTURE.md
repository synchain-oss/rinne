# Rinne 架构总览

## Summary (EN)

A one-page overview, how Rinne is layered, which thread does what, how the return path is protected, and the nine
safety invariants with the tests that hold each one. The safety chain and state machine live in `src/core/engine/SafetyMachine.h`;
the rationale is in [ADR-0003](adr/0003-safety-model.md). Weakening any invariant is a release blocker.

本文是分层、线程模型、回送安全与九条安全不变量的真源。每条不变量都对应测试，测试名写在第 6 节；
削弱其中任何一条都按红旗处理。设计取舍见 [ADR-0003](adr/0003-safety-model.md)。

## 0. 总览

```text
一条通道的插入链（宿主的音频线程逐块调用每个插件）

 干声 -> [Rinne Input] -> 环内插件 ... -> [Rinne Output] -> 其余插件 / 推子 / 发送
           ^   |                              |
           |   | 读回送                       | 写入环
           |   v                              v
           | 回送链 ①-⑨ + 安全状态机    +------------------------+
           +----------------------------| 命名共享内存           |
             读头落后写头 D 个样本      | 环（样本流）+ 标签     |
                                        | 组 A-H、心跳、状态     |
                                        +------------------------+

 分层  rinne_core（IPC、环路、DSP、安全状态机、state；不含 JUCE）
         <- rinne_plugin_common（WebView 宿主、桥、Fallback 面板）
         <- src/input、src/output（JUCE 外壳，只做映射）
 线程  音频线程读环、跑回送链、写环；消息线程管参数、state、配对心跳与界面桥
 配置  唯一真源是 Input 的 state；Output 只有组与配对
```

Rinne Input 在环路开头（通常是插入链第一格），混合干声与回送；Rinne Output 在环内最后一格，把走到这里的信号写进环。两者只通过共享内存交换
样本和少量状态，不经过宿主。后面几节按这张图从外到内展开。

## 1. 分层

| 层 | 内容 | 规则 |
| --- | --- | --- |
| `rinne_core`（STATIC，C++17） | IPC、环路、全部 DSP、安全状态机、state、诊断 | 不 include、不链接 JUCE；能脱离宿主做单测，sanitizer 也只跑这一层 |
| `rinne_plugin_common` | WebView 宿主、桥、Fallback 面板、JUCE 胶水 | 两个插件共用的 JUCE 代码只放这里 |
| `src/input`、`src/output` | 两个 JUCE 外壳 | 只做映射：参数 → `EngineParams`，playhead → `TransportInfo`，然后调用引擎；互不 include，不写 DSP 与安全逻辑 |

`rinne_core` 按子目录组织：`dsp/` 是无状态或单一职责的 DSP 原件（清洗、DC 阻断、限制器、软削波、平滑器、
10 ms 格上的滑动统计）；`engine/` 是把原件串起来、带状态的部分（安全状态机与安全链、测量量、安全事件）。
配置的唯一真源是 Input 的 state；Output 只有组与配对。

## 2. 线程模型

| 线程 | 做什么 | 与别的线程怎么交换 |
| --- | --- | --- |
| 音频线程（`processBlock`） | 读环、回送链、安全状态机、写环 | 每块开头读一次参数与命令序号；块末尾把测量量写进原子量、把本块的安全事件交给引擎 |
| 消息线程 | 参数、state、配对与心跳、界面桥 | 只写参数与命令序号，只读测量量（峰值字段读走即清零） |

- 音频线程不加锁、不分配、不做 I/O、不读墙钟、不抛异常。跨线程只用无锁原子量
  （`static_assert(is_always_lock_free)`）与单生产者单消费者队列。
- 一切计时按样本数：采样率在 prepare 时注入，平滑、淡变、限制器释放、判据窗口都换算成样本。宿主怎么切块不影响结论。
- Panic 与恢复不是参数：界面让命令序号加一，音频线程在下一块开头比对、执行一次。实例第一块只记下序号，不执行，
  所以重载工程不会重放旧命令。

## 3. 回送链

每个样本按固定顺序走。安全链分前后两段，音色级（低切、高切、极性）夹在中间：

```text
读头 → ① 清洗 → ② DC 阻断 5 Hz → ③ 低切 → ④ 高切 → ⑤ 极性 → ⑥ ×g → [超大值检测]
     → ⑦ 峰值限制器 → ⑧ 软削波 → ⑨ 有限性检查 → + g_dry·干声 → 输出（也就是送进环路的信号）
```

| 级 | 规格 |
| --- | --- |
| ① 清洗 | 非有限值 → 0（计数，不跳闸）；钳 ±16；绝对值小于 1e-30 的冲成 0 |
| ② DC 阻断 | 一阶高通 `y = x − x₁ + R·y₁`，`R = exp(−2π·5/sr)`，恒开 |
| ⑥ 增益 | `g = 平滑30ms(min(feedback, 上限)·g_ret) × 平滑10ms(loop_on·未旁路) × g_safety × g_guard`；反馈上限：限制器开 1.5，关 1.0；平滑终点精确 |
| 超大值 | 电平 ≥ +12 dBFS 持续 100 ms（相邻两个超限样本相隔不超过 50 ms 算连续，50 ms 是 10 Hz 的半周期，低频热信号也能计满）→ 跳闸。电平取 `max(\|tap\|, \|x\|)`，逐样本判定：\|tap\| 只在本样本的 \|tap\| 高于送出峰值（送出窗口与正在累计的这一格）乘 0.5 dB 余量（`kHugeSentMargin`）时计入，\|x\|（×g 之后）只在这一条成立或 g > 1 时计入；g = 0（反馈为 0、环路关、旁路）时都不计。50 ms 间隔的后果：g > 1 时每 ≤ 50 ms 一个 \|x\| 超过 +12 dBFS 的孤立尖峰（偏保守），或每 ≤ 50 ms 一个高于送出峰值（乘余量之后）、超过 +12 dBFS 的回读尖峰（坏插件在静音环里吐的咔嗒串），凑满 100 ms 都会跳。理由见第 4 节 |
| ⑦ 限制器 | 峰值、左右联动、无前视；起音瞬时，释放一阶 80 ms；上限 c 为 −24…0 dBFS，默认 −6，30 ms 平滑；末级钳 ±c；开关时 10 ms 线性交叉 |
| ⑧ 软削波 | `\|x\| ≤ 0.7` 逐位直通；之上 `0.7 + 0.3·tanh((\|x\| − 0.7)/0.3)`；末级钳到小于 1.0 的最大 float；逐位不放大 |
| ⑨ 有限性检查 | 前后两段之间（音色级）或之后出现非有限值：本样本输出 0，立即跳闸（NaN） |

「限制器开时 ≤ c」的精确含义：限制器刚打开的 10 ms 交叉里，输出介于限制前后之间，仍受软削波 < 1.0 约束；
交叉完成后逐样本 ≤ c。上限改动时 c 按 30 ms 线性平滑，期间以当前的 c 为界。

接线约定（引擎负责）：前后两段每个样本都要调用，快速路径也不能跳过，恢复冷却与「等首个有效读样本」靠它计时；
每块把当前环路延迟 D 交给安全链（链增益估计的窗口要盖住它；改 D 的交叉淡化期间给两个读头中较大的 D），并把
已乘 g_dry 的干声交给后段（本样本送进环路的信号 = 干声 + 回送，只用来估计链增益）；读到跳闸淡出完成的清空请求后清空本地延迟线；
起播沿复位时调用 `playEdgeReset`。

干声增益 g_dry 由引擎逐样本平滑：mix 改变时按 30 ms 线性滑到新目标、终点精确，进度按样本计、与宿主切块无关；mix 为 NaN 按 0
（干声照常、回送为 0）。宿主旁路 Input 时目标是 1（不论 mix），同样 30 ms 滑回去，到 1 之后干声逐位直通；取消旁路后
30 ms 滑回按 mix 算的值。g_dry 恰为 1 的样本宿主缓冲一位不碰。

## 4. 安全状态机

对外的状态同时满足几种时按 TRIPPED > UNPAIRED > STALLED > FADE_IN > GUARD > RUN 报告。

| 状态 | 回送 | 进入 | 离开 |
| --- | --- | --- | --- |
| UNPAIRED | 10 ms 淡到 0 | 没有对端或读不了环 | 配上 → FADE_IN(first_pair) |
| FADE_IN | 从运行中进入时先 10 ms 降到 0；再从首个有效读样本起 500 ms 线性升到 1 | 实例准备好、重新配对、换写方、载入预设、setState、恢复 | 走完 → RUN |
| RUN | 1 | — | 由事件驱动 |
| STALLED | 不动（断档的 5 ms 淡出由环路层做） | 写头不动 | 写头恢复 |
| GUARD | g_guard 按下面的规则变化 | 失控判据成立 | g_guard 回到 0 dB |
| TRIPPED(panic、nan、huge、runaway) | 10 ms 淡到 0，然后请求清空延迟线，锁存 | Panic、Input 内部非有限值、超大值、失控 | 只有冷却 1.5 s 之后的恢复，或重载工程 |

- **锁存**优先于配对：失去又恢复配对、载入预设、setState、换写方、重 prepare 都不清锁存。
- **恢复**只有一个入口，切断后 1.5 s 冷却；冷却里的恢复直接丢掉、不排队，不存在「N 秒后自动恢复」。
  已切断时再按 Panic 不会恢复，只重新计冷却。冷却按样本计：宿主不调用音频回调时冷却不走，界面按状态字里的冷却位显示。
- **失控保护（GUARD，`guard_on` 默认开）**：3 s 窗（10 ms 格上的 300 个整格加正在累计的一格，实际 3.00–3.01 s）内
  限制器增益缩减 ≥ 6 dB 的累计时长 ≥ 2 s 进入；
  限制器关时改为软削波样本占比 ≥ 50 %。判据成立期间 g_guard 以 −6 dB/s 下降，最低 −24 dB；连续平静 3 s 后以
  +3 dB/s 回升，回到 0 dB 退出。压到 −24 dB 后又命中满 1 s → TRIPPED(runaway)。`guard_on` 关时不计数，
  已压低的部分按 +3 dB/s 放回。
  - 按规格只有 GR ≥ 6 dB 才算命中，所以环路增益低于约 +6 dB（约 ×2）的稳态自激会被限制器一直钉在上限 c，
    失控保护不介入。例如恒等链、反馈 150 % 时 GR 只有约 3.5 dB。这是设计取舍：回送仍受硬上界约束，
    要停下它需要用户按 Panic 或调低反馈。
- **防误报门**：反馈 ≤ 90 % 且链增益 ≤ 0 dB 时，失控保护一个命中都不计，零介入。
- **链增益估计**：每 10 ms 格记一次回读与送出信号的峰值，估计 = 最近 100 ms 回读的峰值 ÷ 覆盖 [0, D + 1 s]
  时延的送出峰值。同一个送出窗口给出两个判定，用途不同：
  - 防误报门读「门的判定」：估计 > 1 判为放大，之后保持 3 s（失控保护的窗长）才允许回落；
  - 超大值读「逐样本判定」：本样本的 \|tap\| 是否高于送出窗口与正在累计的这一格里的全部送出乘上 0.5 dB 余量，
    不保持。
  只依赖样本计数；峰值历史是对象里的定长环（1024 格 = 10.24 s，盖住 D 最大 4000 ms + 1 s + 100 ms），
  音频线程上不分配。
  - 回读样本都来自窗口覆盖的那段送出信号，所以恒等链与衰减链下估计必然 ≤ 1（D 取 1 ms 与 4000 ms 两端、
    块长随机切分都有测试）。
  - 估计两个方向都会偏。偏大：环内插件延迟超过 1 s（多出的 1 s 就是给它们的余量）或链有相位变化时，不放大的链
    可能被判成放大。这一侧只有防误报门在读，门偏大只会多介入；超大值一侧不读门的判定，逐样本比较上的 0.5 dB
    余量只吸收接近纯正弦的信号经相位变化后的零点几 dB 回读差（见下）。偏小：送出窗口比回读窗口长，里面更响的干声瞬态会盖住
    真放大的链——例如链 +8 dB、反馈 90 %、干声是间隔 0.2–0.8 s 的鼓点时，逐格估计只有约一半时间 > 1，没有保持时
    失控保护一次也进不去。3 s 的保持让间歇的瞬态盖不住整段失控；这组情形写成了用例。
  - 超大值不用门的判定：超大值一跳就锁存，估计偏大一格（插件的一次短突发、链有相位变化）不该让之后 3 s 的热干声
    都有误跳的风险；接近纯正弦的热干声经相位变化后，回读比送出高零点几 dB，由逐样本比较上的 0.5 dB 余量吸收。
    已知限制：谐波丰富的热干声（削波正弦、锯齿、方波）经全通后采样峰可高出 1–8 dB，高频纯正弦（8 kHz 过 1 kHz
    全通约 1 dB）也超出余量，仍可能误跳；加大峰值余量解决不了这一类，余量取值另行裁定。
    也不用 100 ms 的回读窗口，否则一次 10 ms 的突发会被拉长成 110 ms 的「放大」，热干声正好凑满
    超大值的 100 ms。也不按 10 ms 格判：格收尾时才算出的判定只能管下一格，从不连续占两格的放大永远计不进去，
    静音环里插件每 20 ms 以上吐一下的咔嗒串就会一直不跳闸。逐样本判定要被送出盖住，送出得不低于回读 − 0.5 dB，而回读要
    ≥ +12 dBFS 才计数，所以只有窗口内送出峰值 ≥ +11.5 dBFS 的热干声（设计要求不误报的情形）会被盖住，余量只在这时改变判定。比较时必须算上正在累计的这一格：D 短于
    一格时回读来自当前格，不算它，恒等链上渐强的热干声就会被误计。头文件里 `chainGainEstimate()`、
    `chainAmplifies()`（门）与 `chainAmplifiesNow()`（逐样本）三者的关系写明了，诊断与界面要显示时一起带上。
  - D 变大立即用；D 变小时旧的较大 D 继续用，直到旧内容移出回读窗（旧 D + 1 s + 100 ms）且 D 不再变化，
    所以交叉淡化期间按两个读头中较大的 D 计。
  - 送出为 0 而回读不为 0 时估计为 +∞、判为放大：坏插件在静音时自己吐出大信号也要能跳闸。
- **超大值只计回送路径自己放大出来的电平**：干声随整条通道进环，恒等链下热干声绕一圈回来就是 \|tap\|，绝对阈值
  单看 tap 会对热轨道误跳；链不放大且 g ≤ 1 时环路增益 ≤ 1、\|x\| ≤ \|tap\|，同理。实测：若无条件计入
  max(\|tap\|, \|x\|)，+12 dBFS 正弦干声、反馈 90 %、恒等链的 9 格（110 / 1000 / 3150 Hz × D 为 480 / 4800 /
  7777 样本）里有 8 格误跳。设计同时要求「带干声 +12 dBFS、反馈 90 % 不误报」，加上这两个条件后两者都满足：
  上面 9 格、+18 dBFS 干声、反馈 0 / 90 % 在两种混合下、反馈 150 % 加混合 25 %（g = 0.75）都不跳；
  链内 +24 dB 加反馈 20 %、静音时环内插件吐 +40 dBFS、混合 50 % 下反馈 101 % 与 110 % 的热信号都在 100 ms 级跳闸；
  反馈为 0 时链内 +24 dB 不跳，调到反馈 > 0 后 100 ms 跳；静音环里插件每 20 / 30 / 45 ms 吐一下 1 ms 或 5 ms 宽的
  +24 dBFS 咔嗒，100–135 ms 内跳闸；恒等链上从 +12 渐强到 +15 dBFS 的热干声在 D 为 1 ms 到 100 ms 时都不跳；一阶全通（200 / 1000 Hz）加 +12.5 dBFS 正弦（7 种频率 × D 48 / 480 / 4800 共 42 格）不跳，没有余量时其中 11 格误跳；链增益 +0.7 dB 照样跳、+0.3 dB 不跳。
- **NaN**：环内插件产生的 NaN 由 Output 写环前清洗，Input 的第 ① 级再清一次，只计数、点琥珀灯，不跳闸；
  Input 内部产生的非有限值立即 TRIPPED(nan)。
- **起播沿**：环路层在起点淡出旧回送、清空延迟线之后复位安全链：DSP 状态清零、平滑器落到目标、判据与失控保护
  清零。进行中的淡入不提前置满，照常从首个有效读样本起走完 500 ms；所以淡入还没走完就开始的导出，开头会与
  之后的实时播放不同（导出与实时逐位一致以淡入已走完为前提）。
  - 旧回送的 5 ms 淡出会随 Input 的输出进环，落在沿后新流的头 5 ms 里，所以新读头从写头 W + 5 ms 起读、再走
    20 ms onset，复位点是 s0 + 5 ms。
  - **安静的起播沿**：沿上没有旧回送要淡出（没有末值保持、没有读头在淡出或交叉淡化、每个读头从沿上要读的帧都是 0），
    而且写头之前 20 ms 是数字静音（读不到的帧按 0 计，-0.0 算 0，NaN 不算 0）时，这 5 ms 里只有新的干声：
    不淡出，复位点就是 s0，新读头从 W 起读、不带 onset，沿后头几毫秒的声音照常满幅回来。第一次配上、换写方、
    换段的那一块不判（它们都从首个有效读样本起 500 ms 淡入，起点不动）。判据只看样本位置与帧内容，与切块无关；
    本块还没拉进来的帧只读地看环，最多一个最大支持块长（32768 帧），超过就判不安静。
  - 为什么要分：有的宿主在静音的开头不调插件，或调了但报不在走带（LUNA 3.1 的 AU 上观察到），第一个在走的块就是
    声音所在的那一块，起播沿正好落在声音前面；一律排除 5 ms 再走 onset，第一个回声会被压低 13–21 dB，离块首
    不到 5 ms 的整个没了。沿前有回声在响时淡出不能省（回送不能阶跃），淡出尾巴与新干声混在一起，减不掉，只能不读。
  - 导出与实时：两次起播同为安静时从 s0 起逐位一致，同为不安静时从 s0 + 5 ms 起逐位一致；一次安静一次不安静时，
    沿后 25 ms 内开始的声音的第一个回声不同（不安静那次照旧被压低）。

### 止啸路径

| 用户动作 | 回送归零 | 是否清空延迟线 |
| --- | --- | --- |
| Panic | ≤ 1 块 + 10 ms | 是 |
| `loop_on` 关、Input 旁路 | ≤ 1 块 + 10 ms | 否 |
| Output 旁路 | 读头 ≤ D + 10 ms 逐位为 0；回送只剩 DC 阻断的衰减尾巴（每 100 ms 的峰值只降不升，读头归零 1 s 之后 < 10⁻⁶），安全链照常运行、不跳闸 | 否 |

窗口关着时最快的办法是旁路 Rinne Input。

## 5. 测量量

`engine/Meters.h`，音频线程每块写一次：回送直流均值（清洗后、DC 阻断前，时间常数 300 ms）、回送贴近满幅
（×g 之后 |x| ≥ 0.7）的连续时长、限制器增益缩减（峰值字段，界面读走即清零）、失控保护当前的压低量、
打包的安全状态（状态、跳闸原因、淡入原因、冷却位）、环里读到的非有限样本累计数。
它们只供安全灯与失控保护判据使用，不参与任何别的音频决策。

## 6. 九条安全不变量

| # | 不变量 | 守住它的测试（Catch2 用例名） |
| --- | --- | --- |
| 1 | 任何失败只会让回送变成 0，干声照常 | `every failure leaves the return at exactly zero`；`a non-finite value produced inside the Input trips immediately`；`panic fades out in 10 ms, asks for one flush, and stays latched`；`losing the pairing fades out in 10 ms; re-pairing fades in as first_pair`；`an unprepared machine gives zero gain`。安全链不碰干声（由引擎相加）；干声逐位不变在引擎这一层由 `tests/core/engine/test_input_wiring.cpp` 的逐位直通用例覆盖（含 −0.0 与 NaN 载荷）；壳调用引擎之后的整条处理由 `invariant 7: with feedback at 0 a paired Input passes its input through bit for bit`（`tests/host/wiring/test_wiring_audio.cpp`）覆盖 |
| 2 | 永不读旧数据或别名数据 | `panic fades out in 10 ms, asks for one flush, and stays latched`（跳闸后清空延迟线）；`a copy raced by an overwriting write reports the overwritten frames through validFrom`（被新一圈覆盖的帧不算有效）；`读头的有效区间：交叉淡化里新读头的 validFrom 之前读成 0，且切块不改变结果`（读头只读自己的有效区间）；`a writer that wakes after its chunk was reclaimed loses the head`（醒来的旧写方丢掉写头）；`a torn label read is always rejected or self-consistent` 与 `snapshot: a label counts only when two reads agree, and a torn read keeps the last one until the slot changes hands`（撕裂的标签不算数）；`plugin_host s24: after a project reload the new Input restores its state and never reads the old ring content`（重载工程后不读旧环内容） |
| 3 | 回送有硬上界：\|ret\| < 1.0；限制器开时 ≤ 上限 | `return stays below 1.0 and within the ceiling for random and extreme input`；`a million parameter jumps never make the chain diverge`；`soft clip stays finite and strictly below 1.0f at the extremes`；`soft clip never expands, is odd and monotonic over a dense sweep`；`limiter output never exceeds the ceiling, bit for bit` |
| 4 | 默认安全：反馈默认 0；新配对、换写方、载入预设、恢复之后，都从首个有效读样本起 500 ms 淡入 | `safety controls default to the safe settings`；`a new instance stays silent until paired, then fades in over 500 ms from the first valid sample`；`entering a fade-in from RUN ramps down over 10 ms before the 500 ms ramp, without a step`；`a fade-in after the ramp-down still waits for the first valid read sample`；`recover is refused during the 1.5 s cooldown and never queued` |
| 5 | 音频线程不加锁、不分配、不做 I/O、不读墙钟 | `test_safety_chain.cpp` 开头的静态断言（安全链可平凡析构、不持有堆内存，处理函数 noexcept）与 `Meters.h` 的无锁断言；回调内零分配由运行时检查守住：`the wired audio callbacks neither allocate nor free while paired, bypassed or past the declared length`（接好线的两个回调，用 `tests/host/shell/` 的分配计数器）与 `rig L3-03 音频线程不分配：一个周期的两端 process 与中间链在各种块上都不碰堆`；计数器本身有自检用例 `allocation counter sees operator new in all its forms` 与 `rig 分配计数器自检：计数开着时 new 一次就数得到`。I/O 与读墙钟没有逐条运行时用例，靠第 2 节的规则与评审 |
| 6 | 两端向宿主上报的延迟恒为 0 | `latency is always zero` |
| 7 | 参数恒定时，输出与宿主怎么切块逐位无关 | `output and state transitions do not depend on how the host splits blocks`（安全链这一层）；引擎这一层由 `tests/core/engine/test_input_wiring.cpp` 的不变量 7 用例覆盖（含跨 8192 与 32768 的块）；壳调用引擎之后由 `invariant 7: with constant parameters the Input output does not depend on how the host splits blocks`（`tests/host/wiring/test_wiring_audio.cpp`）覆盖整条处理 |
| 8 | Output 永不改动宿主 buffer（逐位直通） | `stereo audio passes through bit for bit at every block size`；`mono audio passes through bit for bit at every block size`（外壳）；`invariant 8: the Output never changes the host buffer, negative zero and NaN payloads included`（接好线的 Output） |
| 9 | 环头与标签头只由该槽的属主写 | `two output peers elect exactly one owner`；`two input peers elect exactly one owner`（同一槽只选出一个属主）；`a takeover is noticed by the per-tick self-check and the old owner stops writing`；`a takeover starts the new owner's bit at one and the old owner never writes it again`（接管后旧属主不再写）；`a preempted output's late writer publish is repaired on the new owner's next heartbeat`（被抢占的旧属主迟到的发布由新属主修复）；`the owner writes its label, repairs a dead writer's odd sequence, and restores a foreign payload`（标签由属主写）；`BoundBlock leases both segments and checks the owner word` 与 `a block whose slot owner word was changed by someone else hands the engine no segment`（属主字被改，音频线程拿不到段） |
