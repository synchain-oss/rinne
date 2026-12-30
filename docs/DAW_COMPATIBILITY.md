# Host compatibility

## Summary

Rinne builds for Windows (x64, VST3) and macOS (Apple Silicon, VST3 and Audio Unit). This page says what has been checked in which host, and how far. It is deliberately conservative: a host only moves up a tier when a written test record in [docs/validation/](validation/TEMPLATE.md) backs it, and a host nobody has opened is listed as waiting for its first test, not as working.

Three hosts have written real-host records so far, all on preview builds and all at Tier 2. Cubase Pro 15 on Windows passed all seven acceptance items; Tier 1 waits for the same matrix on a release build. LUNA 3 has records on macOS (audio measured with the Audio Unit builds only) and on Windows, and REAPER 7 has one on Windows and one on macOS; each covers part of the matrix. Every other host is still waiting for its first test. The macOS Audio Unit builds are beta.

## Tier definitions

| Tier | Meaning | What it needs |
|---|---|---|
| Tier 1 | Fully verified | The release build passed the whole acceptance matrix below on a real host, and the measured loop period equals D |
| Tier 2 | Partly verified | A written record on a real host, covering only the items it lists |
| Tier 3 | Not verified on a real host, or real-host verification still open | CI evidence only: build, tests, and the plugin validators (pluginval on both systems, auval for the Audio Units); a host whose real-host record still has an open finding also stays here |
| Out of scope | Not provided | The format or platform is not built, or the host is known to be unsuitable |
| Awaiting test | No tier yet | Nothing has been looked at in this host |

The acceptance matrix has seven items: realtime playback, offline export, Freeze, save and reopen, buffer sizes (64, 256, 1024 and 2048), ASIO-Guard on and off, and the loop period measured against D. Each record in `docs/validation/` states which items passed. A record that leaves a finding open on an item it covers does not lift the host: the row stays where it is until the finding is fixed and the item is checked again.

## Current matrix

<!-- BEGIN gen:daw-tiers:en -->
| Host | Version | Platform | Formats | Tier | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Cubase Pro | 15 | Windows | VST3 | Tier 2 | Partial | Real-host records on two preview builds. All seven acceptance items passed (2026-11-03), and a Cubase insert effect inside the loop adds its delay to the loop delay (2026-11-07). Tier 1 needs the same matrix on a release build. |
| LUNA | 3.x | macOS | AU | Tier 2 | Partial | Audio Unit builds only; the VST3 builds have no tier here yet. Real-host records on three preview builds. Loop period, first-echo level, buffer sizes 64, 512 and 2048, and real-time against offline export passed (2026-12-25, 2026-12-29); the first echo was too quiet on 2026-11-07 and has been fixed since. Save and reopen passed on 2026-11-07. Realtime playback is judged from the real-time export; live playback was not recorded and measured. Not run: Freeze, buffer sizes 256 and 1024. The Audio Unit build is beta. VST3 builds: they open once LUNA has been reopened after the scan (2026-12-29), but no audio has been measured with them. |
| LUNA | 3.x | Windows | VST3 | Tier 2 | Partial | Real-host record on a preview build, at buffer size 1024 only. Loop period and first-echo level passed, and the real-time and offline exports that were compared were sample-identical (2026-12-20). Not run: live playback recorded and measured, other buffer sizes, Freeze, save and reopen. Other real-time exports dropped short stretches, also with no plug-in inserted, for an unknown reason; use the offline export or Bounce. |
| REAPER | 7 | Windows | VST3 | Tier 2 | Partial | Real-host record on a preview build. Loop period, first-echo level, buffer sizes 64, 512 and 2048, full-speed against 1x offline render, save and reopen, and a compressor before Rinne Input passed (2026-12-25). Not run: live playback recorded and measured, the online render, Freeze, buffer sizes 256 and 1024. |
| Cubase Pro | 14 | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. |
| Cubase Artist | 15 | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. |
| Cubase Elements | 15 | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. |
| Nuendo | any | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. |
| Cubase Pro | 15 | macOS | VST3 / AU | — | Awaiting test | Not tested on a real host yet. |
| REAPER | 7 | macOS | VST3 / AU | Tier 2 | Partial | Real-host record on a preview build, both the VST3 and the Audio Unit builds. Loop period, first-echo level, buffer sizes 64, 512 and 2048, full-speed against 1x offline render, save and reopen, and a compressor before Rinne Input passed (2026-12-29). Not run: live playback recorded and measured, the online render, Freeze, buffer sizes 256 and 1024. The Audio Unit build is beta. |
| Ableton Live | 12 | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. |
| Ableton Live | 12 | macOS | VST3 / AU | — | Awaiting test | Not tested on a real host yet. |
| Studio One | any | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. |
| Studio One | any | macOS | VST3 / AU | — | Awaiting test | Not tested on a real host yet. |
| Bitwig | any | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. Its plug-in hosting mode may load the two plug-ins into different processes. |
| Bitwig | any | macOS | VST3 | — | Awaiting test | Not tested on a real host yet. Its plug-in hosting mode may load the two plug-ins into different processes. |
| FL Studio | any | Windows | VST3 | — | Awaiting test | Not tested on a real host yet. |
| FL Studio | any | macOS | VST3 / AU | — | Awaiting test | Not tested on a real host yet. |
| Logic Pro | any | macOS | AU | — | Awaiting test | Audio Units only. Not tested on a real host yet. |
| GarageBand | any | macOS | AU | Out of scope | Out of scope | Not supported: sandboxed and out-of-process Audio Unit hosting is not tested. |
| Pro Tools | any | Any | AAX | Out of scope | Out of scope | Not supported: this build ships VST3 and Audio Units only. |
| CLAP | any | Any | CLAP | Out of scope | Out of scope | Not supported: this build ships VST3 and Audio Units only. |
| VST2 hosts | any | Any | VST2 | Out of scope | Out of scope | Not supported: this build ships VST3 and Audio Units only. |
| Linux hosts | any | Linux | VST3 | Out of scope | Out of scope | Not supported: this build ships Windows and macOS plug-ins only. |
| Intel Macs | any | macOS | VST3 / AU | Out of scope | Out of scope | Not supported: the macOS build is Apple Silicon only. |
| Rosetta hosts | any | macOS | VST3 / AU | Out of scope | Out of scope | Not supported: the host has to run natively. |
<!-- END gen:daw-tiers:en -->

The table is generated from `docs/daw-tiers.json`; do not edit it by hand.

## What the evidence is

- **CI evidence** means the continuous-integration jobs passed on the build: the Windows job builds, runs the tests and pluginval at strictness 5 without a GUI; the macOS job also runs auval on both Audio Units, checks the bundle identity and instantiates the Audio Units in an out-of-process host. None of this loads Rinne into a DAW, so none of it says anything about how a DAW treats the pair.
- **A validation record** is a dated file in `docs/validation/` made from the template, with the host, system, build commit and the result of each acceptance item. Only these records can lift a host to Tier 1 or Tier 2.
- **A record can come from a scripted run**: a script operates the real host, with the packaged build, and the files it exports are measured. The record then says so. The measured items in such a run are not judged by ear or by eye; where a person also listened or looked, the record marks it.
- **Development testing** in a host (probe runs, runs of the smoke tool in this repository) informs the design but is not an acceptance record and does not move a tier.

## Per-host notes

### Cubase Pro 15 (Windows, VST3)

Target: Tier 1. Current: Tier 2.

- Put Rinne Input in the first insert slot (or right before the first plug-in you want in the loop) and Rinne Output above the fader divider of the same channel (the last pre-fader slot is simplest).
- ASIO-Guard can raise the minimum loop delay D; the Min mark in Rinne Input shows the value in force.
- [Record of 2026-11-03](validation/2026-11-03-cubase-pro-15-win.md), preview build 0.9.0-preview.1 (commit 968685ef): all seven acceptance items passed. Every echo interval equalled D at buffer sizes 64 to 2048 and with ASIO-Guard Off, Normal and High, and the realtime and the offline export agreed (residual peak −162.56 dBFS).
- [Record of 2026-11-07](validation/2026-11-07-cubase-pro-15-win.md), preview build 0.9.0-preview.2 (commit 51bec023): a Cubase insert effect between the two ends (MonoDelay, 10 ms) is inside the loop, and its delay adds to D.
- Not covered: 44.1 and 96 kHz, mono tracks, several projects open at once, and in-loop plug-ins other than that one effect. Tier 1 needs the matrix repeated on a release build.

### LUNA 3.x (macOS, VST3 and Audio Unit)

Target: Tier 1. Current: Tier 2 for the Audio Unit builds; the VST3 builds have no tier yet.

- On macOS, LUNA lists VST3 plug-ins only from the system folder `/Library/Audio/Plug-Ins/VST3`, not from the one in your user Library, and VST3 scanning is off by default (switch it on). The installer's default puts the plug-ins in your user Library, so for the VST3 build run `uninstall-macos.sh` first (so the same plug-in is not registered in two places), then `bash install-macos.sh --system`, which asks for an administrator password. A newly installed VST3 plug-in appears only after you quit and reopen LUNA and scan in its plug-in settings; then quit and reopen LUNA once more, because until then the VST3 builds did not load. The Audio Unit build is found in either place and does not need `--system`. Steps: [INSTALL](INSTALL.md#macos).
- The Audio Unit build is beta. [First record](validation/2026-11-07-luna-3-macos.md), 2026-11-07, preview build 0.9.0-preview.2 (commit 51bec023), LUNA 3.1.0.4581 on macOS 15.6.1: loop period, buffer sizes 64, 512 and 2048, realtime against offline export, and save and reopen passed.
- [Second record](validation/2026-12-25-luna-3-macos.md), 2026-12-25, preview build 0.9.0-preview.4 (commit 09edda3a), LUNA 3.1.4.4731, scripted: the finding of the first record (the first echo after playback starts was 13 to 21 dB too quiet) is fixed; the first echo is now at the expected level at buffer sizes 64, 512 and 2048. The offline export, the real-time export and a track Bounce are sample-identical.
- The real-time export dropouts seen in LUNA on Windows (next section) did not show up in this run.
- [Third record](validation/2026-12-29-luna-3-macos.md), 2026-12-29, preview build 0.9.0-preview.5 (commit 7b0cacc9), LUNA 3.1.4.4731, scripted with a person present: the Audio Unit results are the same as in the second record. The VST3 builds did not load in the LUNA session in which they were scanned; after LUNA was reopened the plug-in window opened. No audio has been measured with them yet.
- After an uninstall and a reinstall, LUNA marks the plug-ins, the Audio Units too, as new. Scan the new plug-ins in its plug-in settings to get them back.
- Realtime playback is judged from the real-time export. Not run: live playback recorded and measured, pairing and echoes with the VST3 builds, Freeze, and buffer sizes 256 and 1024.

### LUNA 3.x (Windows, VST3)

Target: Tier 1. Current: Tier 2.

- [Record of 2026-12-20](validation/2026-12-20-luna-3-win.md), preview build 0.9.0-preview.4 (commit 09edda3a), LUNA 3.1.3.4723, scripted: every echo interval equalled D, the first echo was at the expected level, and the offline export, the real-time export and a track Bounce were sample-identical, all at buffer size 1024.
- The real-time export sometimes dropped short stretches of audio: in 2 of 15 exports with no plug-in inserted and in 4 of 16 with a Rinne pair. The cause is not known, and the counts are too small to say whether the pair makes a difference. The offline export and Bounce never showed it; use one of them. Because it also happens without Rinne, it is not counted as an open finding on Rinne, but the realtime playback item is not counted as passed either.
- Not run: live playback recorded and measured, other buffer sizes, Freeze, save and reopen.

### REAPER 7 (Windows, VST3)

Target: Tier 1. Current: Tier 2.

- [Record of 2026-12-25](validation/2026-12-25-reaper-7-win.md), preview build 0.9.0-preview.5 (commit 7b0cacc9), REAPER 7.82, scripted: every echo interval equalled D at buffer sizes 64, 512 and 2048 and in exports at 44.1, 48 and 96 kHz, the first echo was at the expected level, a full-speed and a 1x offline render were sample-identical, and so were renders before and after save and reopen.
- A compressor before Rinne Input, with and without look-ahead, did not change the loop time.
- A pair inserted while the audio device is closed connects, and an export right after that contains the echoes.
- Not run: live playback recorded and measured, the online render (the one that runs the plug-ins in real-time mode), Freeze, and buffer sizes 256 and 1024.
- The smoke tool in this repository (see [the REAPER notes](testing/REAPER.md)) is separate; it counts as development testing only and does not feed conclusions about any host.

### REAPER 7 (macOS, VST3 and Audio Unit)

Target: Tier 1. Current: Tier 2.

- [Record of 2026-12-29](validation/2026-12-29-reaper-7-macos.md), preview build 0.9.0-preview.5 (commit 7b0cacc9), REAPER 7.86 on macOS 15.6.1, scripted: both formats passed the same checks as on Windows, with the same loop period and first-echo level. An Audio Unit Rinne Input also works with a VST3 Rinne Output.
- One passthrough export came out completely silent, dry signal included, and stayed silent with every plug-in disabled; the repeat passed. A project without Rinne hit the same thing once in this run, so it is not counted as a finding on Rinne. The cause is not known.
- Not run: the same items as on Windows. The Audio Unit build is beta.

### Bitwig

Waiting for its first test. Bitwig’s plugin hosting mode may load the two plugins into different processes. Rinne then shows "Other process" and warns that the delay may vary.

### Other hosts

Every other host in the table above is waiting for its first test. The placement rules and the notices in the interface apply everywhere; see the [user guide](USER_GUIDE.md#placement-and-the-edge-of-the-loop).

## Not supported

- **GarageBand**: sandboxed and out-of-process Audio Unit hosting is not tested.
- **Pro Tools (AAX), CLAP, VST2 hosts**: these formats are not built.
- **Linux hosts**: the build ships Windows and macOS plugins only.
- **Intel Macs and hosts running under Rosetta**: the macOS build is Apple Silicon only, and the host has to run natively.

## Report your host

If you tried Rinne in a host, tell us, whether it worked or not: open a Host report issue (it is in the issue chooser). A written test record helps most: copy [the template](validation/TEMPLATE.md), fill in the acceptance items you ran, and open a pull request that adds the record and updates `docs/daw-tiers.json`. If you would rather not use GitHub, mail the diagnostics from About (Copy diagnostics) and a few lines on what you did to contact@synchain.ca. For problems, see the known issues first: [KNOWN_ISSUES](KNOWN_ISSUES.md).
