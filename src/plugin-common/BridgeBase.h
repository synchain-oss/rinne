// SPDX-License-Identifier: GPL-3.0-or-later
// Derived from synchain-oss/scvb; see upstream/plugin-common.json
//
// 两个插件共用的桥常量与助手：函数名、事件名、首帧预置键、缩放夹取与档位换算、回执构造，
// 以及两端都有的几个桥函数（openExternal、copyDiagnostics 等）的参数校验与回执。
// 只放两端共用的几个名字（首帧、语言、缩放）；各角色专属的函数、事件与参数 ID 在 src/{input,output}/*BridgeApi.h。
// 只依赖 juce_core、设计盒常量与 core 的诊断清洗，不碰任何组件，所以宿主测试可以直接编它。
// 线程：全部纯计算，任意线程可用；UiScaleModel 非线程安全，只在消息线程用。
#pragma once

#include <juce_core/juce_core.h>

#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <utility>
#include <vector>

#include "util/DesignBox.h"

namespace rinne::bridge
{
// 原生推给界面的事件名
namespace Event
{
inline constexpr const char* State = "rinne.state";
} // namespace Event

// 界面调原生的函数名（两个角色共用的几个；原生侧用 withNativeFunction 注册）
namespace Fn
{
inline constexpr const char* RequestInitialState = "requestInitialState";
inline constexpr const char* SetLang = "setLang";
inline constexpr const char* SetUiScale = "setUiScale";
inline constexpr const char* CommitUiScale = "commitUiScale";
} // namespace Fn

// withInitialisationData 的预置键：页面首帧同步可读，省一次异步往返
namespace Init
{
inline constexpr const char* Version = "version";
inline constexpr const char* Lang = "lang";
inline constexpr const char* UiScale = "uiScale";
inline constexpr const char* Role = "role"; // "input" 或 "output"
// Output 专属：常驻位置提示是否已被用户关掉（布尔）。同名字段也在状态快照里（UiFlags::placeHintHidden），
// 页面首帧按它决定提示显不显示，不等第一个快照，免得已关闭的用户每次开窗都先看到一帧提示
inline constexpr const char* PlaceHintHidden = "placeHintHidden";
} // namespace Init

// 失败回执里的 reason。名字与 docs/UI_BRIDGE.md 的函数表一致，预览里的 mock 回同样的原因：
//   setLang 回 bad-lang、not-ready；setUiScale 回 bad-scale、scale-locked、not-ready；
//   commitUiScale 回 no-pending、scale-locked、not-ready；
//   setRulesAck 回 bad-version；setGuideSeen、setDiagLog、setPlaceHintHidden 回 bad-value
//   （这四个写不进本机设置文件都另回 unavailable）；setGroup 回 bad-group；
//   resolveTakeover 回 bad-value、no-pending；openExternal 回 not-allowed；copyDiagnostics 回 not-ready、clipboard。
// 角色函数共用同一张表：会改状态的角色函数在兜底面板在场时同样回 not-ready
namespace Reason
{
inline constexpr const char* BadScale = "bad-scale";
inline constexpr const char* BadLang = "bad-lang";
inline constexpr const char* NoPending = "no-pending";
inline constexpr const char* ScaleLocked = "scale-locked";
// 宿主此刻在显示兜底面板，网页是隐藏的，页面的请求不当真：不改窗口、不写设置文件、不改内存状态。
// copyDiagnostics 也用它：诊断文本还拿不到（探针构建、处理器还没备好）
inline constexpr const char* NotReady = "not-ready";
inline constexpr const char* BadValue = "bad-value";
inline constexpr const char* BadVersion = "bad-version";
inline constexpr const char* BadGroup = "bad-group";
// openExternal：地址不在白名单
inline constexpr const char* NotAllowed = "not-allowed";
// copyDiagnostics：剪贴板没写进去（写完回读对不上）
inline constexpr const char* Clipboard = "clipboard";
// 地址或文件已通过校验，但系统没能打开（没有默认浏览器、临时文件写不进去）；
// setRulesAck、setGuideSeen、setDiagLog、setPlaceHintHidden 也用它：参数没问题，但本机设置文件写不进去。
// setLang 与 commitUiScale 不用它：选的语言与档位在本窗口已经生效，写不进去时仍回 ok，另以 saved 为假说明没存上
inline constexpr const char* Unavailable = "unavailable";
} // namespace Reason

// 缩放的硬边界；可选档位的真源是设计盒的档位表
namespace plugin
{
inline constexpr float DefaultUiScale = 1.0f;
inline constexpr float MinUiScale = 0.33f;
inline constexpr float MaxUiScale = 3.0f;
} // namespace plugin

float clampUiScale(float scale);

// 百分比档位的夹取，边界就是上面那对常量乘 100，不要再写第三份边界。
// 入参用 64 位：工程文件里的缩放是 u32，先转 int 再夹会把 4294967295 折成 -1，那样落在下界是溢出撞上的，不是范围校验。
// 放在头里：纯计算，UiDefaultsStore 和宿主测试都用它，不必为一条夹取给每个目标补链接依赖。
inline int clampUiScalePercent(std::int64_t percent)
{
    const auto lo = static_cast<std::int64_t>(juce::roundToInt(plugin::MinUiScale * 100.0f));
    const auto hi = static_cast<std::int64_t>(juce::roundToInt(plugin::MaxUiScale * 100.0f));
    return static_cast<int>(juce::jlimit(lo, hi, percent));
}

// 界面语言只认这三个，其余一律不接受。落盘侧、桥侧共用这一张表，加语言时只改这里
inline bool isSupportedLang(const juce::String& code)
{
    return code == "zh" || code == "en" || code == "fr";
}

// 不认识的语言码回落到中文（页面的语言表同口径）
inline juce::String normalizeLang(const juce::String& code)
{
    return isSupportedLang(code) ? code : juce::String("zh");
}

struct DesignBoxSize
{
    int width = 0;
    int height = 0;
};

// 设计盒按档位缩放后的窗口尺寸：固定设计盒加 CSS zoom，窗口大小跟着档位走。
// role 取 "input" 或 "output"，其余值回落 Output。
inline DesignBoxSize designBoxWindowSize(const juce::String& role, float scale)
{
    int w = design::kOutputDesignW;
    int h = design::kOutputDesignH;
    if (role == "input")
    {
        w = design::kInputDesignW;
        h = design::kInputDesignH;
    }
    return {juce::roundToInt(static_cast<float>(w) * scale), juce::roundToInt(static_cast<float>(h) * scale)};
}

namespace detail
{
// 档位表升序。显示器放得下 requested 就原样用它；放不下就取放得下的最大档，一档都放不下取最小档
template<std::size_t N>
float fitToPresets(const std::array<double, N>& presets, int boxW, int boxH, float requested, int availW, int availH)
{
    const auto fits = [&](double f) {
        return juce::roundToInt(boxW * f) + design::kHostFrameW <= availW &&
               juce::roundToInt(boxH * f) + design::kHostFrameH <= availH;
    };
    if (fits(static_cast<double>(requested)))
        return requested;
    for (auto it = presets.rbegin(); it != presets.rend(); ++it)
        if (fits(*it))
            return static_cast<float>(*it);
    return static_cast<float>(presets.front());
}

// percent 恰好是某一档的百分数就返回那一档，否则返回 0
template<std::size_t N>
float snapPercentToPreset(const std::array<double, N>& presets, int percent)
{
    for (const double f : presets)
        if (juce::roundToInt(f * 100.0) == percent)
            return static_cast<float>(f);
    return 0.0f;
}
} // namespace detail

// 开窗夹取：窗口尺寸（设计盒乘档位，再加宿主给插件窗加的框）要放进显示器的可用区。
// availW、availH 是可用区尺寸，不大于 0 表示不知道，原样返回。只算本次开窗用的档位，不写回任何已保存的值。
inline float fitScaleToDisplay(const juce::String& role, float requested, int availW, int availH)
{
    if (availW <= 0 || availH <= 0)
        return requested;
    if (role == "input")
        return detail::fitToPresets(design::kInputPresets, design::kInputDesignW, design::kInputDesignH, requested,
                                    availW, availH);
    return detail::fitToPresets(design::kOutputPresets, design::kOutputDesignW, design::kOutputDesignH, requested,
                                availW, availH);
}

// 全局默认里存的百分比换成档位。0、没存过、不是本角色某一档的百分数，都当没存过，取默认档位
inline float scaleFromStoredPercent(const juce::String& role, int percent)
{
    const float snapped = role == "input" ? detail::snapPercentToPreset(design::kInputPresets, percent)
                                          : detail::snapPercentToPreset(design::kOutputPresets, percent);
    return snapped > 0.0f ? snapped : plugin::DefaultUiScale;
}

// 一次缩放操作的结果。reason 为空表示成功
struct ScaleOutcome
{
    const char* reason = nullptr;
    float scale = plugin::DefaultUiScale;
    bool ok() const noexcept { return reason == nullptr; }
};

// 窗口缩放的状态：已生效的档位、待确认的预览、锁定。窗口尺寸、落盘与回执都由宿主按这里的结果去做。
//   - 页面选档（setUiScale）只是预览：档位马上生效，但要等确认（commitUiScale）才算数；
//   - 确认成功才返回要落盘的档位，开窗时按显示器夹取的档位不会被写回；
//   - 锁定时窗口钉在 100%，选档与确认都被拒，已保存的档位不动；
//   - 锁定时若有没确认的预览，预览随之作废：档位退回最近一次确认（或开窗）的那一档，
//     解锁后窗口回到那一档，不会停在一个既没确认、也不在待确认状态的档位上，那等于绕过了确认超时的回退。
class UiScaleModel
{
public:
    UiScaleModel(const juce::String& role, float saved) noexcept
        : role_(role), requested_(clampUiScale(saved)), applied_(requested_), settled_(requested_)
    {
    }

    // 窗口当前该用的档位
    float scale() const noexcept { return locked_ ? plugin::DefaultUiScale : applied_; }
    // 构造时要求的档位（已保存的那一份），夹取不改它
    float requested() const noexcept { return requested_; }
    bool pending() const noexcept { return pending_; }
    bool locked() const noexcept { return locked_; }

    // 开窗：按显示器可用区夹取。不产生待确认的预览。返回夹取后的档位
    float fitToDisplay(int availW, int availH)
    {
        applied_ = clampUiScale(fitScaleToDisplay(role_, requested_, availW, availH));
        settled_ = applied_;
        pending_ = false;
        return scale();
    }

    // 锁定或解锁。锁定会丢掉待确认的预览，并把档位退回最近一次确认（或开窗）的那一档；解锁后回到那一档。
    // 没有待确认的预览时 applied_ 本来就等于 settled_，退回是空操作
    void setLocked(bool shouldLock) noexcept
    {
        locked_ = shouldLock;
        if (locked_)
        {
            pending_ = false;
            applied_ = settled_;
        }
    }

    // 页面选档（档位已经过档位表校验）。锁定时拒绝，其余成功并进入待确认
    ScaleOutcome apply(float next) noexcept
    {
        if (locked_)
            return {Reason::ScaleLocked, scale()};
        applied_ = clampUiScale(next);
        pending_ = true;
        return {nullptr, applied_};
    }

    // 页面确认保留。成功时 scale 是该落盘的档位；锁定或没有待确认的预览时拒绝，调用方不得落盘
    ScaleOutcome commit() noexcept
    {
        if (locked_)
            return {Reason::ScaleLocked, scale()};
        if (!pending_)
            return {Reason::NoPending, scale()};
        pending_ = false;
        settled_ = applied_;
        return {nullptr, applied_};
    }

private:
    juce::String role_;
    float requested_;
    float applied_; // 窗口在没锁定时用的档位；有待确认的预览时是预览档位
    float settled_; // 最近一次确认（或开窗夹取、构造）的档位：没有待确认预览时恒等于 applied_
    bool pending_ = false;
    bool locked_ = false;
};

// 缩放档位换成要落盘的百分比（0.65 变 65）。与 scaleFromStoredPercent 的换算互为逆运算
inline int scaleToPercent(float scale)
{
    return juce::roundToInt(scale * 100.0f);
}

// 档位发给页面时的取值：单精度的 0.65 直接转双精度会变成 0.6499999761...，页面按档位表做相等比较会认不出来。
// 四位小数足够区分所有档位
inline double scaleForJson(float scale)
{
    return std::round(static_cast<double>(scale) * 10000.0) / 10000.0;
}

// 首帧预置与状态快照共用的基础信息
struct UiSeed
{
    juce::String role; // "input" 或 "output"
    juce::String version;
    juce::String lang; // zh、en、fr
    float uiScale = plugin::DefaultUiScale;
};

// 状态快照里来自全局默认存储的几项（本机设置，跨工程）
struct UiFlags
{
    bool langChosen = false; // 用户是否显式选过语言；为假时页面显示语言选择卡
    int rulesAck = 0; // 已确认的规则页版本，0 表示没确认过
    bool guideSeen = false; // 本角色的引导是否已看
    bool diagLog = false; // 诊断日志开关
    bool placeHintHidden = false; // Output 的常驻位置提示是否已被用户关掉（本机全局，缺省显示）
};

// 返回 (键, 值) 列表，键取 Init::*，顺序与宿主装配首帧预置的顺序一致。
// 快照由同一份列表构造，首帧预置与快照的键值不会各写各的
std::vector<std::pair<juce::String, juce::var>> buildUiSeedPairs(const UiSeed& seed);

// 状态快照的共用部分（rinne.state 的共用字段）；各角色在此之上补自己的字段，帧序号由发送方加
juce::var buildUiSnapshot(const UiSeed& seed, const UiFlags& flags);

// setUiScale 的参数校验：至少一个参数、是数值、且是该角色档位表里的一档。
// 档位表里是 double，用 double 比较，免得 0.33 这类值被精度误判。命中返回 true 并写出档位，否则返回 false
bool parseUiScaleArg(const juce::Array<juce::var>& args, const juce::String& role, float& outScale);

// 严格的布尔取值：只接受 bool 和整数（非零为真）。字符串一律不接受：
// juce::var 的布尔转换对非空字符串给真，"false" 会被当成 true
inline bool strictBool(const juce::var& v, bool& out)
{
    if (v.isBool())
    {
        out = static_cast<bool>(v);
        return true;
    }
    if (v.isInt() || v.isInt64())
    {
        out = static_cast<juce::int64>(v) != 0;
        return true;
    }
    return false;
}

// 回执：{ ok: true }
juce::var okResponse();
// {ok: true, key: value}
juce::var okResponseWith(const juce::String& key, const juce::var& value);
// {ok: false, reason}
juce::var failResponse(const char* reason);

// 兜底面板在场时，会改窗口、改设置文件或改宿主状态的桥函数（setLang、setUiScale、commitUiScale）的回执：
// {ok: false, reason: "not-ready"}。宿主在函数开头先判面板在不在，在场就只写一行日志、回这个就返回，
// 先于参数校验，所以回执与参数无关
juce::var respondNotReady();

// 桥函数的回执逻辑（纯逻辑）：宿主只负责在成功后把动作落到窗口与存储上。

// setUiScale：参数不在档位表回 bad-scale；锁定时回 scale-locked；成功回 {ok, scale} 并让 windowChanged 为真
juce::var respondSetUiScale(UiScaleModel& model, const juce::String& role, const juce::Array<juce::var>& args,
                            bool& windowChanged);

// commitUiScale：成功时先调用 persist 落盘再回 {ok, scale, saved}；没有待确认的预览回 no-pending，锁定回 scale-locked，
// 这两种情况都不调用 persist。saved 是 persist 的返回值（有没有真的落盘）；为假时确认照样成立，本窗口留在这一档
juce::var respondCommitUiScale(UiScaleModel& model, const std::function<bool(float)>& persist);

// setLang：参数必须是字符串且在白名单内（zh、en、fr），否则回 bad-lang 且不调用 accepted；成功回 {ok, lang, saved}，
// saved 是 accepted 的返回值（有没有真的落盘）；为假时语言在本窗口照样生效
juce::var respondSetLang(const juce::Array<juce::var>& args, const std::function<bool(const juce::String&)>& accepted);

// ---- 两个角色共用的几个桥函数（纯逻辑；落到系统上的动作由调用方注入） ----

// 严格的 JS 布尔：只认 true / false。缺参、数字、字符串一律不算（与 mock 的 typeof === "boolean" 同口径）
bool jsBoolArg(const juce::Array<juce::var>& args, bool& out);

// setRulesAck 的版本：非负整数（整数值的双精度也算，页面里的 Number.isInteger 同口径），不超过 int 上限
bool parseRulesAckArg(const juce::Array<juce::var>& args, int& outVersion);

// 组的字母与组号互换：A 到 H 对应 1 到 8。parseGroupArg 只认恰好一个大写字母；groupLetter 给 0 或越界时返回空串
bool parseGroupArg(const juce::Array<juce::var>& args, int& outGroup);
juce::String groupLetter(std::uint32_t group);

// openExternal 的白名单：原生侧的最后一道，页面里的 links.js 与离线扫描是同一口径的镜像。逐字节看原串，不做任何解码：
//   - 以 https:// 开头（scheme 不分大小写），authority 是 // 之后到下一个 / 之前的全部，必须整段等于 synchain.ca 或
//     github.com（不分大小写）：用户信息、端口、IPv6 字面量、末尾的点都因此不放行；
//   - 路径（第一个 / 起到串尾）只收字母、数字与 - . _ ~ /，不得有 . 或 .. 段
//     （浏览器会先折叠它们再请求，前缀就被绕过了）；
//   - github.com 的路径必须等于 /synchain-oss/rinne 或以 /synchain-oss/rinne/ 开头（区分大小写），
//     synchain.ca 的路径不限；
//   - 不超过 2048 字节。
// 原串的每个字节都落在 scheme、authority、路径三段之一，三段又都是逐字节的白名单，所以 ? 与 #（含空的查询串与片段）、
// %（百分号编码可以把 / 与 .. 藏进路径）、空白、控制字符、反斜杠与非 ASCII 无论出现在哪里都不放行，不另设一道黑名单
bool isAllowedExternalUrl(const juce::String& url);

// openExternal：参数不是字符串或不在白名单回 not-allowed，不调用 launch；launch 返回假回 unavailable；成功回 {ok}
juce::var respondOpenExternal(const juce::Array<juce::var>& args,
                              const std::function<bool(const juce::String&)>& launch);

// copyDiagnostics：commit 恰好是 true 才写剪贴板，其余（含缺参与非布尔）只预览。
// 文本为空回 {ok: false, copied: false, reason: "not-ready"}，不调用 write；write 返回假回同形的 "clipboard"；
// 成功回 {ok: true, copied, text}
juce::var respondCopyDiagnostics(const juce::Array<juce::var>& args, const juce::String& text,
                                 const std::function<bool(const juce::String&)>& write);

// 诊断文本末行的 ui 段：ui: webview=<运行时> scale=<档位，两位小数> lang=<语言>。
// webview 是界面层交来的运行时描述（例如 "WebView2 131.0.2903.70"），过 core 的 sanitizeText，空格换成 -，
// 清洗后为空写 unknown；scale 用整数运算格式化，与区域设置无关；lang 只出 zh、en、fr（不认识的按中文）
juce::String uiDiagLine(const juce::String& webview, float scale, const juce::String& lang);

// core 生成的诊断文本接上 ui 段：core 文本不以换行结尾时先补一个；ui 段是最后一行，后面没有换行。
// core 文本为空时返回空串（交给 copyDiagnostics 回 not-ready）
juce::String withUiDiagLine(const std::string& coreText, const juce::String& uiLine);

// 首帧信号载荷里的诊断字段，整理成日志后缀。字段缺失、不是数、或是无穷与非数时给 " (no paint record)"；
// 否则给 " (signal-firstPaint +N ms)"，N 夹在正负 60 秒内。
// 载荷跨了页面到原生的边界，所以先校验再用：非有限的双精度直接转整数是未定义行为
juce::String paintDeltaNote(const juce::var& payload, const char* fieldName);

} // namespace rinne::bridge
