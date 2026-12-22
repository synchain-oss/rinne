// SPDX-License-Identifier: GPL-3.0-or-later
//
// ProbeLog 的三个音频线程入口（onBlock / onAudioEvent / noteTrip）不分配也不释放：在窗口内、窗口外、环满、已关闭
// 四种状态下直接调用并计数，
// 窗口内另加写不出合格 B 行、块开始得比窗口早这两条提前返回的路径。
// 被测的是 rinne_core 里的类，用例放在免 DAW 宿主套件里是因为分配计数器在这里。
// 每种状态先用计数器的变化证明真的走到了那条路径，再断言分配与释放都是 0。

#include <catch2/catch_test_macros.hpp>

#include <cstddef>
#include <cstdint>

#include "../../core/probe/ProbeTestKit.h"
#include "../shell/AllocationCounter.h"
#include "diag/ProbeLog.h"

namespace
{

using namespace rinne::diag;
using namespace rinne::test::probe;

constexpr std::size_t kSlots = 16; // 块环与音频事件环都是 16 槽
constexpr std::uint64_t kCalls = 12; // 每轮每个入口的次数，少于槽数：一轮装得下，两轮装不下
constexpr std::uint64_t kInWindowNs = 2000000000u; // 晚于假时钟给出的 C 行时间：有窗口时算窗口内

ProbeLogOptions smallRings(const TempDir& dir, FakeClock& clock)
{
    ProbeLogOptions options = manualOptions(dir, ProbeRole::kInput, clock, "a1b2", kSlots);
    options.audioEventSlots = kSlots;
    return options;
}

ProbeCase steadyCase()
{
    ProbeCase c;
    c.caseId = "CB-01";
    c.variant = "steady";
    c.buf = 256;
    c.guard = ProbeGuard::kLow;
    c.sampleRate = 48000;
    return c;
}

// 三个入口各调 kCalls 次，断言不分配、不释放；返回这一轮前后计数器的变化。
// 计数在作用域里读、断言在作用域外：断言本身（报告器记结果）会分配
ProbeCounters expectNoHeapUse(ProbeLog& log, bool writable = true, std::uint64_t monoBaseNs = kInWindowNs)
{
    const ProbeCounters before = log.counters();
    long allocations = 0;
    long frees = 0;
    {
        const rinne::test::AllocationScope scope;
        for (std::uint64_t i = 0; i < kCalls; ++i)
        {
            BlockFields f;
            f.callSeq = i;
            f.monoNs = monoBaseNs + i;
            f.n = 256;
            f.nDecl = 256;
            f.rs = 1;
            log.onBlock(f, writable);
            log.onAudioEvent(ProbeEventCode::kFirstBlock, 256, 0, f.monoNs);
            log.noteTrip();
        }
        allocations = scope.allocations();
        frees = scope.frees();
    }
    CHECK(allocations == 0);
    CHECK(frees == 0);

    ProbeCounters delta = log.counters();
    delta.blocks -= before.blocks;
    delta.dropped -= before.dropped;
    delta.resync -= before.resync;
    delta.trips -= before.trips;
    return delta;
}

} // namespace

TEST_CASE("the probe log's audio thread entry points neither allocate nor free inside a window or with full rings",
          "[probe][log][alloc]")
{
    TempDir dir;
    FakeClock clock;
    ProbeLog log(smallRings(dir, clock));
    REQUIRE(log.isOpen());
    REQUIRE(log.beginCase(steadyCase()));

    // 窗口内：两条环都装得下，全部进环
    const ProbeCounters inside = expectNoHeapUse(log);
    CHECK(inside.blocks == kCalls);
    CHECK(inside.dropped == 0);
    CHECK(inside.resync == kCalls);
    CHECK(inside.trips == kCalls);

    // 不排空，再来一轮：两条环在中途装满
    const ProbeCounters filling = expectNoHeapUse(log);
    CHECK(filling.blocks == kSlots - kCalls);
    CHECK(filling.dropped == 2 * (2 * kCalls - kSlots));

    // 从头到尾都是满的：块与事件全部丢弃
    const ProbeCounters full = expectNoHeapUse(log);
    CHECK(full.blocks == 0);
    CHECK(full.dropped == 2 * kCalls);
    CHECK(full.resync == kCalls);
    CHECK(full.trips == kCalls);
}

TEST_CASE("the probe log's audio thread entry points neither allocate nor free outside a window or once closed",
          "[probe][log][alloc]")
{
    TempDir dir;
    FakeClock clock;
    ProbeLog log(smallRings(dir, clock));
    REQUIRE(log.isOpen());

    // 窗口外：块只更新 S 要用的计数，事件照样进环
    const ProbeCounters outside = expectNoHeapUse(log);
    CHECK(outside.blocks == 0);
    CHECK(outside.dropped == 0);
    CHECK(outside.resync == kCalls);
    CHECK(outside.trips == kCalls);

    // 已关闭：块与事件都立即返回，只有跳闸计数还在加
    log.close();
    const ProbeCounters closed = expectNoHeapUse(log);
    CHECK(closed.blocks == 0);
    CHECK(closed.dropped == 0);
    CHECK(closed.resync == 0);
    CHECK(closed.trips == kCalls);
}

TEST_CASE("the probe log's audio thread entry points neither allocate nor free for blocks a window turns away",
          "[probe][log][alloc]")
{
    // 每条路径各用一个实例：事件环只有一轮的余量，丢的事件不能混进 dropped
    {
        // 写不出合格 B 行的块：只计丢弃
        TempDir dir;
        FakeClock clock;
        ProbeLog log(smallRings(dir, clock));
        REQUIRE(log.isOpen());
        REQUIRE(log.beginCase(steadyCase()));
        const ProbeCounters unwritable = expectNoHeapUse(log, false);
        CHECK(unwritable.blocks == 0);
        CHECK(unwritable.dropped == kCalls);
        CHECK(unwritable.resync == kCalls);
    }
    {
        // 开始得比 C 行早的块：当窗口外处理，不计丢弃
        TempDir dir;
        FakeClock clock;
        ProbeLog log(smallRings(dir, clock));
        REQUIRE(log.isOpen());
        REQUIRE(log.beginCase(steadyCase()));
        const ProbeCounters early = expectNoHeapUse(log, true, 0);
        CHECK(early.blocks == 0);
        CHECK(early.dropped == 0);
        CHECK(early.resync == kCalls);
    }
}
