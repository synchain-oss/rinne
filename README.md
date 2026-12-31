**English** | [简体中文](README.zh-CN.md)

# Synchain Rinne

> Feed a mixer channel back into itself through your own plugins, with a loop delay you set.

<p align="center"><img src="docs/images/readme/rinne-input-en.webp" alt="The Rinne Input window: a large Feedback dial at 72%, a loop delay of 100 ms, return tone, limiter, Panic button and level meters" width="760"></p>
<p align="center"><sub>Rinne Input: feedback, loop delay, return tone and safety in one window. Real interface with demo data.</sub></p>

An insert chain runs one way: every plugin hears the sound once. Rinne is a pair of plugins, **Rinne Input** and **Rinne Output**, that turns the stretch of the chain between them into a feedback loop. What leaves the end of that stretch goes back to its start, on the same channel, after a delay you set. It is for people who mix or design sound in a DAW and want feedback that runs through their own plugins.

*Rinne* is pronounced *RIN-neh*. The name comes from the Japanese 輪廻, "cycle"; the Chinese name is 回环.

[Website](https://www.synchain.ca/) · [Where the plugins go](#where-the-plugins-go) · [User guide](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/USER_GUIDE.md) · [Build from source](#build-from-source)

> **Status: in development, not released.** There is nothing to download yet. Version 0.9.0 is being built and tested on the [`feature/v1` branch](https://github.com/synchain-oss/rinne/tree/feature/v1). Until the first release, the only way to try it is to [build it from source](#build-from-source).

> **Warning:** feedback can get loud, fast. Rinne starts with Feedback at 0 and has a limiter and a Panic button, but plugins you place inside the loop can still raise the level, and no software can guarantee that a loop will not howl. Keep your monitors and headphones low while you experiment.

## Why Rinne

- **Feedback through your own plugins.** A delay, a distortion, an EQ or a reverb inside the loop is heard again on every trip.
- **A loop delay that stays put.** The delay is a fixed number of samples. It does not change with buffer size or export mode; this was measured in Cubase Pro 15 on Windows and, for the Audio Unit build, in LUNA on macOS. For buffer sizes it was also measured in REAPER 7 on Windows and macOS.
- **Set it in the unit you think in.** Milliseconds, samples, or a note value at the host tempo, up to 4000 ms. The shortest delay you can get depends on your buffer size; the window shows it as Min.
- **Feedback starts at zero.** The limiter and the runaway protection are on by default, and the return fades in over half a second.
- **Panic cuts only the return.** One button stops the feedback while the dry signal keeps playing.
- **Free, open source and offline.** The licence is GPL-3.0-or-later, and you can use Rinne in commercial work. It makes no network connections, needs no account and collects no data.

## Where the plugins go

<p align="center"><img src="docs/images/readme/rinne-insert-chain-en.webp" alt="The insert chain of one mixer channel: Rinne Input, then a distortion and an EQ, then Rinne Output, with an arrow from Rinne Output back to Rinne Input. Fader, pan and sends sit outside the loop" width="100%"></p>
<p align="center"><sub>Where the two plugins go on one channel. Illustration. Plugins placed before Rinne Input stay outside the loop.</sub></p>

1. Put **Rinne Input** before the first plugin you want in the loop (the first insert slot is the simplest choice). Put **Rinne Output** after the last one. If your host has a pre-fader section in the insert chain, as Cubase does, keep it in that section; in other hosts the last insert slot is fine.
2. Check that the lamp says Connected on both. They pair when their groups (A to H) match, and a new plugin picks a group for itself.
3. Turn your monitors down. Then raise Feedback slowly from 0, and set the loop delay and the Mix. If anything goes wrong, press Panic.

<p align="center"><img src="docs/images/readme/rinne-input-feedback-en.gif" alt="The Feedback dial in Rinne Input goes from 0% up to about 90% and back, and the Return meter rises and falls with it" width="640"></p>
<p align="center"><sub>Raising Feedback in Rinne Input: the return meter follows. Real interface with demo data, no sound.</sub></p>

<p align="center"><img src="docs/images/readme/rinne-output-en.webp" alt="The Rinne Output window: group A, a Connected lamp, and the track names of both plugins, which match" width="420"></p>
<p align="center"><sub>Rinne Output sends the end of the loop back and only handles pairing. Real interface with demo data.</sub></p>

Plugins may also sit before Rinne Input. They process the dry signal once and stay outside the loop, for example a compressor on a vocal. The fader, pan and sends are outside the loop too. One trip round the loop takes the loop delay plus the latency of the plugins inside it. If you know Synchain's SCVB, note that its Input and Output point the other way round.

## Platforms and hosts

- **Windows 10 or 11 (x64):** VST3. It needs the Microsoft Edge WebView2 Runtime.
- **macOS 11 or later on Apple Silicon:** VST3 and Audio Unit; the Audio Unit build is beta. The host has to run natively, and the interface uses the system WebKit (15.4 or later). The macOS builds are not signed with an Apple Developer ID and not notarized.
- **Not supported:** GarageBand, Pro Tools (AAX), CLAP, VST2, Linux, Intel Macs, and hosts running under Rosetta.

All tests so far were done on preview builds, and most of them cover only part of the acceptance items:

| Host | System | Format | Tested so far |
| --- | --- | --- | --- |
| Cubase Pro 15 | Windows | VST3 | All seven acceptance items passed (2026-11-03) |
| REAPER 7 | Windows | VST3 | Some of the acceptance items (2026-12-25) |
| REAPER 7 | macOS | VST3 and Audio Unit | Some of the acceptance items (2026-12-29) |
| LUNA 3 | macOS | Audio Unit (VST3 not measured) | Some of the acceptance items (2026-12-25, 2026-12-29) |
| LUNA 3 | Windows | VST3 | Some of the acceptance items, at one buffer size (2026-12-20) |

Still waiting for a first test: Cubase 14, Cubase Artist and Elements, Cubase on macOS, Nuendo, Ableton Live, Studio One, Bitwig, FL Studio and Logic Pro. What was tested in each host is written down in [DAW_COMPATIBILITY](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/DAW_COMPATIBILITY.md).

## Build from source

There is no download yet, so building is the only way to try Rinne today. A plain `git clone` gives you the `dev` branch, which holds no source code, so ask for `feature/v1`:

```powershell
git clone --branch feature/v1 https://github.com/synchain-oss/rinne.git
cd rinne
pwsh scripts/build.ps1 -JucePath <JUCE checkout>
```

These are the Windows steps. The build does not download JUCE, so you need your own JUCE checkout at the commit named in `.juce-commit`. The steps for macOS and the full list of tools are in [BUILDING](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/BUILDING.md).

After the first release, the plugins will come as a zip on this repository's Releases page; install both plugins at the same version.

## Documents

These documents live on the `feature/v1` branch:

- [User guide](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/USER_GUIDE.md): placement, controls, safety, export, troubleshooting
- [Install](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/INSTALL.md) and [Building](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/BUILDING.md)
- [Host compatibility](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/DAW_COMPATIBILITY.md) and [known issues](https://github.com/synchain-oss/rinne/blob/feature/v1/docs/KNOWN_ISSUES.md)
- [Changelog](https://github.com/synchain-oss/rinne/blob/feature/v1/CHANGELOG.md)

## License

Rinne is free and open source under the [GPL-3.0-or-later](LICENSE), and you can use it in commercial work. It comes with no warranty.

## More from Synchain

Rinne is made by [Synchain](https://www.synchain.ca/).

- [SCVB](https://github.com/synchain-oss/scvb): automatic pan and level balancing for many vocal tracks
- [Miciri](https://github.com/synchain-oss/miciri): a plugin that checks your vocal recording setup (in development)
