# Changelog

All notable user-facing changes to Rinne are recorded here. The format follows
[Keep a Changelog 1.1](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/). The version number comes from `project(Rinne VERSION …)` in
`CMakeLists.txt`.

## [Unreleased]

### Added

- The permanent placement reminder on Rinne Output can now be dismissed. A "Got it" button on the red reminder hides it;
  the choice is a machine-wide setting, so every Rinne Output window, now and in later sessions, follows it (an open
  window within about a second), and it is not part of the project: it does not mark the project as changed. When the
  reminder is hidden, the rows below it move up evenly inside the same window size, and notices such as "Plug-in order
  reversed" still appear. A new "Show placement hint" switch under ADVANCED in About (Rinne Output only) brings the
  reminder back. The French reminder text is shorter to make room for the button.
- Export mismatch counting. In an offline render, each block that can make the export differ from live playback counts
  one event: the host calls with a block longer than declared, the main read head has to be zero-filled, the peer
  reports an over-long block, or the loop resynchronises (play start, first alignment and binding changes do not count).
  The peer's flag is read once per peer block; the first read after the slot was lost, the group changed or the binding
  changed only records the block number. A clean export, with blocks no longer than the maximum, counts nothing. The
  audio thread only increments a counter and the acknowledged value lives on the message thread, so a hint can be
  acknowledged and comes back on the next new event. The count is in the status snapshot; the editor is not wired to it
  yet.

### Changed

- Plugins may sit before Rinne Input, and the guidance now says so. The usage rules, the tour, the hints on Rinne Output,
  the README and the user guide used to say "first insert slot", which read like a requirement. They now say that Rinne
  Input goes before the first plug-in you want in the loop, and that the first insert slot is simply the easiest place.
  Plug-ins before it process the dry signal once and are not in the loop. How the plug-ins work has not changed, and the
  usage rules do not come up again for anyone who has confirmed them.
- New Latin interface fonts in both plug-ins. Rinne Sans is now Source Sans 3 (one variable file, weights 400 to 600)
  and Rinne Mono is DM Mono at weight 500, replacing IBM Plex Sans and IBM Plex Mono at weight 400, which read too thin
  and stiff. Words and sentences, including headings, small labels, status pills, badges, buttons, dialog titles and the
  PANIC button, now use Rinne Sans; Rinne Mono is kept for numbers and the unit, tick mark or version number right next
  to them, so a line such as "Ceiling −6.0 dBFS" shows the word in Rinne Sans and the value in Rinne Mono. The product
  name and the large readouts (feedback, mix and loop delay) still use Space Grotesk, and Chinese text still uses Noto
  Sans SC. In English and French the small labels are written in sentence case ("Feedback", "Return tone",
  "Runaway protection") instead of capitals, at weight 600; abbreviations such as DC, NaN, GR, ST, MS and SYNC and the
  PANIC button keep their capitals. The Chinese interface keeps its layout and letter spacing; only Latin letters and
  digits change shape. The window layout does not move. The About panel and the third-party notices name the new
  sources; both fonts are under the SIL Open Font License 1.1, and "Source" is a Reserved Font Name of Source Sans 3,
  which is why the font is distributed as Rinne Sans.
- Rinne Output has a new "signal chain" layout. The pairing card now reads left to right as the Rinne Input track, a
  connecting line, and this track, and the whole window is symmetric about its centre axis. The line shows the pairing
  state at a glance: solid green when connected, solid amber when connected but worth a look (stale, crossed process or
  crossed track), dashed red when broken or unusable, dashed gray when still searching or bypassed. A track name wraps
  to two lines before it is shortened, with the full name kept in its tooltip. The group buttons no longer shift
  sideways when the "Auto" badge appears or disappears. The send line shows "Not in the loop" (and its Chinese and
  French equivalents) instead of a lone dash while this track is not connected to a loop. Labels use Rinne Sans, and
  Rinne Mono is kept for the sample rate on the send row, the version and the zoom level. The placement hint is Rinne
  Sans at weight 600 and its "Got it" button is shorter and sized to its label; the notice slot is 44 px high (42 px
  while the hint is shown) with its buttons side by side. Step 3 of the tour now highlights only the status row. The
  window size and every setting are unchanged.
- The zoom menu in the footer of both plug-ins is now drawn by the plug-in instead of the system. Clicking the zoom level
  opens a light panel above it, in the same style as the preset panel, instead of the white native list; the current
  level carries a check mark, and levels that do not fit the current screen are greyed out, labelled "Exceeds current
  screen" (and its Chinese and French equivalents), and ignore clicks. The arrow keys on the zoom button only open the
  panel and never change the zoom; inside the panel Up, Down, Home, End, Enter and Esc work, Esc returns focus to the
  button, and clicking outside or tabbing away closes it. Choosing the current level only closes the panel. Picking a
  new level still applies it at once and shows the 10-second keep-or-revert prompt. The panel never leaves the window at
  any zoom level and scrolls inside itself when it cannot fit.

### Compatibility

- Changing the loop delay D now crossfades two read heads linearly over 40 ms, replacing the old head's 5 ms fade-out and
  the new head's 20 ms onset; further changes within 100 ms are merged. Beat-sync D is computed from the unrounded tempo
  and rounded to the nearest sample, and an invalid host tempo keeps the last valid value of the session (120 BPM only
  if none was ever seen).
- The out-of-order check (Output processed before Input) now judges once per block, and clearing it takes 3 consecutive
  Input-first blocks instead of the first correct one. A block that cannot be judged (no host timestamp, no new block
  from the peer, or a host timestamp that goes backwards, stands still or jumps ahead by more than 0.25 s) no longer
  drops the verdict to unknown at once: it resets the streak and keeps the verdict for at most 1 s, counted in samples.
  Host timestamps that run backwards, as seen around an ASIO-Guard switch in Cubase, never vote. The first read of the
  peer's slot, and the first after the peer reappears or the group changes, only records its block number, so the
  first vote comes one block later. A block longer than 32768 frames neither votes nor breaks the streak, but still
  advances the timestamp baseline and the 1 s expiry.
- Rinne Output now reaches its own out-of-order verdict from the same evidence, which agrees with the Input side;
  previously only Rinne Input judged.
- The return is now 0 while the two ends run at different sample rates. When the sample rate that the writer publishes
  in the ring header differs from Rinne Input's own, the loop layer treats the ring as having no writer: the read head
  fades out over 10 ms through the existing no-peer path (the ring is not pulled on that first block, because the
  writer is still writing at the new rate), the dry signal is unchanged, and no new safety transition is added. Both
  ends round the sample rate to the nearest integer with one shared function before it is published or compared, so
  44055.944 Hz and 44056 Hz count as the same rate. When the rates match again it counts as a new pairing: the read
  head starts from the current write head, the return stays 0 for one loop delay and then fades in over 500 ms; frames
  written while the rates differed are never read. Previously the ring was read as if the rates matched, so the
  return played back pitch-shifted. The status snapshot reports `rateMismatch` and the writer's rate; the editor is not
  wired to them yet.
- A brief host report of "not playing" no longer counts as a play start. The host has to report a stop for at least
  max(100 ms, 4 times the largest block), counted in samples, before the next playing block is a play start (5 ms
  fade-out of the return and a reset of the local delay line). Cubase 15 occasionally reports three stopped blocks
  (about 16 ms) in the middle of playback, which used to cut the echo tail. The first playing block after both ends
  were suspended for more than 250 ms, or after a re-prepare while a stop report is in progress, is still a play
  start, even if the host never reported a stop.
- The dry gain of Rinne Input now moves smoothly instead of in steps. When Mix changes, and when the host bypasses or
  un-bypasses Rinne Input, the dry gain ramps linearly over 30 ms to its new value and lands on it exactly; it used to
  jump at the next block boundary, which clicked, at a sample that depended on how the host split its blocks. When the
  host bypasses Rinne Input, the return fades out over 10 ms and the dry gain returns to 1 over 30 ms, after which the
  dry signal passes through bit for bit; previously, with Mix above 50 %, the dry signal stayed attenuated after the
  bypass (silent at 100 %). Un-bypassing ramps the dry gain back to the Mix value over 30 ms. A Mix value that is NaN is
  now treated as 0: the dry signal is unchanged and the return is 0 (it used to give the return its maximum gain).
- Host compatibility now rests on written real-host records. Cubase Pro 15 on Windows has records from two preview
  builds (all seven acceptance items passed; a Cubase insert effect between the two ends is inside the loop and adds
  its delay to D). LUNA 3 has partial records on macOS (the Audio Unit builds) and on Windows, and REAPER 7 on Windows
  and on macOS (VST3 and Audio Unit). All five rows now stand at Tier 2. The quiet first echo that the first LUNA record
  found is fixed, and two later records confirm it. On Windows, LUNA's real-time export sometimes dropped short
  stretches of audio, also with no plug-in inserted; the user guide recommends its offline export or Bounce. The
  statements that the loop delay does not change with buffer size or export mode, and that an export matches playback,
  now point to the Cubase record of 2026-11-03 and the LUNA records on macOS; the REAPER records back the buffer-size
  part only. LUNA on macOS lists VST3 plug-ins only from the system folder, not from the user Library where the
  installer puts them by default: to use the VST3 builds there, run `uninstall-macos.sh` and then
  `install-macos.sh --system`, reopen LUNA, scan the plug-ins, then quit and reopen LUNA once more. LUNA finds the
  Audio Unit builds in either folder (KNOWN_ISSUES KI-14, INSTALL).
- A play start with nothing to fade no longer holds back the first echo. When nothing of the old return is left at the
  play edge (no last-value hold, no read head fading out or crossfading, and every frame a read head would still read,
  as well as the 20 ms before the write head, is digital silence; -0.0 counts as silence, NaN does not), and the block
  is not the first one after pairing, a writer change or a segment change, the 5 ms fade-out, the 5 ms the new read
  head used to skip after the edge and its 20 ms onset are all dropped: the return chain resets at the edge itself and
  the new read head starts at the write head. Every other play start behaves exactly as before. An export and live
  playback now match bit for bit from the play edge when both edges are quiet, and from the edge plus 5 ms when neither
  is; when only one of them is quiet, the first echo of a sound that starts within 25 ms of the edge differs.

### Fixed

- A new pair now connects even if the host has not sent any realtime audio. Before, the group was picked only after
  eight realtime blocks, so inserting both plug-ins and exporting straight away, without playing first, gave the dry
  signal only when the host was not running the plug-ins (seen in REAPER while its audio device was closed). Now each
  plug-in also picks its group once the host has kept it prepared for one second. The lamp still reads "Waiting for
  audio" until audio arrives, and the message below it now says that playing or exporting starts the loop. An end whose
  partner is not there yet says so, with the next step, instead of "Waiting for audio".
- Rinne Output no longer says that Rinne Input has muted the return when the host has simply stopped. When the return
  really is muted, the line now names the causes Rinne Output can see: Panic, a safety cut, or Rinne Input bypassed by
  the host.
- While both ends are in place and only waiting for audio, the footer no longer asks you to insert the other end.
- In the small insert-chain picture, the fader line no longer runs into the label below it. In the Chinese interface
  the label is now in Chinese instead of "FADER", and in the French interface the two return filters read "Désactivé"
  instead of "Off" when they are off.
- Clearer French wording in the interface: abbreviations such as "Emball." and "Fondu entr." are written out, "Limitation"
  and "Réduit de" now say that the limiting is sustained and the reduction automatic, Rinne Output no longer describes a
  muted return with "coupé" (the word used for Panic), and the placement texts say more plainly which plug-ins go in the
  loop.
- The return no longer drops out and fades back in when nothing about the loop's segment changed: when a smart default
  claim is confirmed (for example by the first project save), when one end is re-prepared at the same sample rate, or
  when both ends resume after being stopped. The stream carries on sample for sample; after a long stop only the
  existing suspend flush applies. A real change of segment (another group, or claiming again after losing the slot)
  still rebuilds the read heads and fades in. The Output's writer no longer restarts its stall count on these events.
- The first echo after playback starts is no longer 13 to 21 dB too quiet, or missing, in hosts that skip the plug-ins
  during a silent lead-in or report it as not playing (seen in LUNA 3.1 with the Audio Unit builds). There the first
  playing block is the one that holds the sound, so the play start fell just before it, and the new read head's 5 ms
  skip and 20 ms onset cut into the first echo of anything in the following 25 ms. Such a quiet play start now keeps
  the first echo at full level (see Compatibility).
- When the settings file on this computer cannot be written, the plug-ins no longer report the setting as saved. The
  diagnostics log switch in About stays where it was and no log is started, and confirming the usage rules or finishing
  the guide closes them as before but they come back the next time. A language or zoom level you pick still applies to
  the open window, but is not kept after it is reopened.
