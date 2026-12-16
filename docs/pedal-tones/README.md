# Pedal tones (fork plan)

Fork-only feature of [onnihanski/fretline](https://github.com/onnihanski/fretline): every song gets
tones for a Zoom **B2 FOUR** (bass) or **G2 FOUR / G2X FOUR** (guitar), made by
[BassFXGen](https://github.com/onnihanski/BassFXGen)'s generator, and the pedal can follow the song
while it plays.

Approved by Onni on 2026-12-12 with all recommended answers below. Visual plan with mock screens:
https://claude.ai/artifact/FF83E4zsfiE3nKmtqbwvJp (private to the owner). Design decision record:
[ADR fork-0001](../adr/fork-0001-bassfxgen-integration.md).

## Decisions (2026-12-12)

| Question | Decision |
|---|---|
| Keep a fork or contribute upstream? | Keep the fork. Offer the feature to Ville later, once phase 1 works (he plays a G2X FOUR). |
| Name | Keep "Fretline" with a fork note, own app id `io.github.onnihanski.fretline`. |
| Where tones live | A sidecar `library/<id>/tones.json`, not `song.json` (upstream's strict schema rejects unknown fields, and imports have no song.json). |
| BassFXGen code | Copied unchanged into `vendor/bassfxgen/` with a SHA-256 check, like BassPractice. Move it into a shared package only if copies drift. |
| USB MIDI in the desktop app | Add the `midir` crate in phase 3 (WebKit webviews have no Web MIDI). |
| First pedal for hardware work | B2 FOUR (read and send already checked on Onni's pedal). G2 after a G2 MIDI log. |

## Phases and PRs

Status: `[x]` merged, `[~]` open PR, `[ ]` not started.

**Phase 0: fork setup**
- [x] 0.1 Fork identity: app id, updater and MCP download feed, release scripts, README note, NOTICE.md.
- [x] 0.2 CLAUDE.md, this plan, ADR fork-0001.

**Phase 1: tones without a pedal**
- [x] 1.1 Vendor BassFXGen's modules unchanged (with its own msplus-kit copy) + SHA test + copy script; `packages/tone-core` typed wrapper; same seed gives the same recipe as BassFXGen's golden fixture.
- [x] 1.2 `tones.json` sidecar: format and edits in tone-core, read/write (Rust shell and browser storage), in `.fretline` share bundles, history. ADR fork-0002.
- [x] 1.3 Tone panel: Generate, Vary, Describe, slot locks, knob editing on real steps, Why it works, Learn, Copy as text, Open in BassFXGen.
- [x] 1.4 Section bar tone chips, per-section tones, stage view tone card, Ctrl+K commands, shortcut.
- [~] 1.5 MCP: `get_tone_spec`, `suggest_tone`, `set_tones`; prompts gain a tone step; fork's first release (server download comes from the fork).

**Phase 2: hear it**
- [ ] 2.1 Recipe sketch on synth tracks: BassFXGen's preview plan on SpessaSynth's per-track outputs (only with that engine on), labelled a sketch.
- [ ] 2.2 BassFXGen favourites in the tone picker (browser build, same origin, read only); BassFXGen backup import (desktop).

**Phase 3: the pedal** (needs Onni's pedal logs)
- [ ] 3.1 `midir` bridge in Rust as an msplus-kit transport; Web MIDI in the browser build; Settings → Pedal: connect, identify, back up all, MIDI log.
- [ ] 3.2 Audition on a user-chosen scratch patch; live edits send only what changed.
- [ ] 3.3 Tone follows the song (section follower with lead time, loop and trainer aware); `send_tone` MCP tool with an in-app confirm.
- [ ] 3.4 Save to empty slots, link a song to a slot, load a song list into consecutive empty slots.
- [ ] 3.5 G2 FOUR MIDI map, added to msplus-kit first, then copied in.

**Phase 4: takes and practice**
- [ ] 4.1 Takes store their tone; tone chip in the Record panel; A/B at matched loudness with blind mode.
- [ ] 4.2 Clean patch for transcription; Match tone from a take or file.
- [ ] 4.3 Practice stats per tone; `tone_lesson` prompt.
- [ ] 4.4 Optional: import BassPractice exercises as songs with their tones.

## Code: vendor/bassfxgen and tone-core

- `vendor/bassfxgen/` keeps BassFXGen's own paths (`js/`, `data/`, `vendor/msplus-kit/`, and its
  golden fixture under `tests/`), because its `js/` files import its copy of msplus-kit by
  relative path. The list is `packages/tone-core/scripts/vendor-files.json`; copy again with
  `bun packages/tone-core/scripts/vendor-bassfxgen.ts <BassFXGen checkout>`.
  `packages/tone-core/test/vendor.test.ts` checks every file's SHA-256 against
  `vendor/bassfxgen/SOURCE.json`.
- The msplus-kit copy is the one BassFXGen ships (v0.2.0 at BassFXGen 28ba39f: data, rules, links).
  The MIDI half of msplus-kit (v0.4.0: SysEx, safe connection, transports) arrives in phase 3,
  ideally through BassFXGen once its PR 165 merges, so both apps keep one copy of the kit.
- `packages/tone-core` (`@fretline/tone-core`) is the only thing the app and the MCP server
  import: `pedalData`, `styleOptions`, `pedalForTrackKind`, `generateTone` (style), `randomTone`
  (with locked slots), `describeTone`, `checkTone`, `toneToLink` / `toneFromLink`,
  `bassFxGenUrl`, `toneToText`, `explainTone`, `learnEffect` / `learnKnob` / `knobValueLine`,
  and for editing `varyTone` (BassFXGen's "More like this"), `knobValues` (a knob's real steps),
  `setKnob` (snaps to them, keeps delay TIME and MODE in step) and `lockSlot`. Pure, like
  `song-core`. `test/golden.test.ts` proves the same seed gives the same recipe as BassFXGen.

## tones.json

Format, keys and limits: [ADR fork-0002](../adr/fork-0002-tones-file.md) and the header of
`packages/tone-core/src/tones-file.ts`. In the app, `apps/desktop/src/tone/songTones.ts` reads and
writes it through the key/value store as `tones.<songId>`:

- Desktop: the Rust store routes that key to `library/<id>/tones.json` (`src-tauri/src/tones.rs`)
  and copies the file it replaces to `library/<id>/tones-history/<revision>.json`, keeping 20.
  The song's own `history/` is not touched. Deleting a song moves its folder to the trash, tones
  included.
- Browser build: localStorage key `fretline.tones.<songId>`.
- Share bundles carry it as `tones.json` (the desktop shell adds the file itself; the browser build
  passes the stored text). Import keeps what can be read and logs the rest; a broken file never
  blocks an import.
- tone-core loads on first use, so the app's startup bundle grows by about 1 kB.

## Tone panel

**Shift+T**, the pedal button in the transport, or "Pedal tone" in the phone menu opens it in the
Record panel's column (the two take turns). Files: `apps/desktop/src/tone/toneSession.svelte.ts`
(state), `ToneSidePanel.svelte` (view), `trackTone.ts` (pure helpers).

- Track: pitched tracks of the open song. Song JSON says a track's kind; imports are guessed from
  the GM program (24–31 guitar, 32–39 bass). Bass gets the B2 FOUR, guitar the G2 FOUR; any track
  can pick either.
- Make a tone from a Style (genre, playing style, tone), a Description, or at Random (locked
  effects stay). Nudge, Vary and Shake are BassFXGen's "More like this" at three distances.
- Chain: lock an effect, pick it to edit its knobs. Sliders move one pedal step at a time
  (`knobValues`), so every value is one the pedal really has. Learn texts show for the effect or the
  knob in focus, with BassFXGen's source note. "Why it works" is BassFXGen's explanation.
- Applies to: the whole song or one section. Sections are keyed as tones.json says (Song JSON
  section id, else the marker text). A section without its own tone plays the whole-song tone, and
  the panel starts from it. "Use a saved tone" loads any tone of the song, so a chorus can share the
  verse's tone.
- Save to song: writes the tone at that scope. A tone with the same settings already in the song
  is reused (renamed if the name changed); the scope's old tone is changed in place when nothing else
  plays it, and dropped when nothing plays it any more. Remove takes a section back to the
  whole-song tone. Built-in examples make drafts but can't keep tones.
- Copy as text, Copy link, Open in BassFXGen (`onnihanski.github.io/BassFXGen/#v2/...`).

Outside the panel (1.4), for the panel's track (else the first track with tones):

- Section bar: a chip with the tone's name where the tone changes, and on the first section.
- Stage view (practice mode): a window with the tone playing now, its chain, and the next change
  ("Next: Gritty in Ending").
- Ctrl+K: "Tone for <section>", "Show tone <name>", and copy the tone playing now as text or as a
  BassFXGen link.
- The song's tones are read when it opens; tone-core loads only if the song has a tones.json (or
  the panel opens), so songs without tones cost nothing.

## Claude (MCP) tools

[ADR fork-0003](../adr/fork-0003-mcp-tone-tools.md): `get_tone_spec`, `suggest_tone`, `get_tones`,
`set_tones`, the `pedal_tones` prompt and an optional `pedal` argument on `write_song`. The app
shows tones Claude saves at once (watcher event `tones:changed`).

### The fork's first release (Onni's steps)

The release workflow is upstream's (docs/12 → Releases); on the fork it needs:

1. Turn on Actions for the fork (Settings → Actions → Allow all actions).
2. Make the fork's own updater key on your PC: `bunx tauri signer generate -w %USERPROFILE%\.tauri\fretline-fork.key`.
   Keep the private key and its password offline. Add them as the fork's repository secrets
   `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, and paste the **public**
   key (the `.pub` file) in the thread: Claude puts it in `tauri.conf.json` with the version bump.
3. Sync with upstream first (CLAUDE.md), so the release has Ville's latest fixes.
4. Merge the version-bump PR, then tag it: GitHub → Releases → Draft a new release → new tag
   `vX.Y.Z` on main (cloud sessions can't push tags). The workflow builds, uploads and publishes.
   A version must never be reused, because the app finds its MCP server by version.

Pages (the browser build) is separate: the fork's site is served under `/fretline/`, so the Vite
base needs that path before the Pages workflow will work there.

## Safety rules for the pedal

From msplus-kit and BassFXGen, unchanged: back up all patches first; write only to the scratch patch
the user picked and to slots a same-session backup found empty; read a slot before writing (still
empty) and after (same bytes). AUTO SAVE is on by default on the pedal, so sending to the current
patch overwrites it. Slot writes are not yet tested on a real pedal.
