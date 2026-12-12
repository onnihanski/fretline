# Fretline (Onni's fork) — pedal tones

Fork of [VilleJokinen/fretline](https://github.com/VilleJokinen/fretline) (GPL-3.0-or-later) that
adds Zoom B2 FOUR / G2 FOUR pedal tones from [BassFXGen](https://github.com/onnihanski/BassFXGen)
(MIT). Owner: Onni. Plan and status: [docs/pedal-tones/README.md](docs/pedal-tones/README.md).
Design: [docs/adr/fork-0001-bassfxgen-integration.md](docs/adr/fork-0001-bassfxgen-integration.md).
Upstream docs start at [docs/README.md](docs/README.md); follow upstream's
[CONTRIBUTING.md](CONTRIBUTING.md) too.

## Working style

- Working language (replies, commits, code, comments, UI text) is English.
- One small working step per PR, in the order of the plan. Say briefly what changed and why, and tick
  the step in docs/pedal-tones/README.md in the same PR.
- Conventional Commits, as upstream (`feat(tone): ...`). Update docs in the same PR; a new file
  format, IPC contract or dependency gets an ADR named `docs/adr/fork-NNNN-*.md` (never take
  upstream's next number).
- Ask Onni before adding any dependency (npm package or Rust crate) or build tool. `midir` for
  phase 3 is already approved (2026-12-12).
- Checks: `bun run lint && bun run typecheck && bun run test`. One file: `bun test <path>`.
  `packages/song-core/test/perf.test.ts` has time budgets that a slow cloud container can miss;
  rerun it alone and say so if it is the only failure.
- Onni develops on Windows and tests the browser build in Firefox.

## Fork rules

- Keep new code in its own places (`packages/tone-core`, `apps/desktop/src/tone/`,
  `apps/desktop/src-tauri/src/midi.rs`, `docs/pedal-tones/`). Touch upstream files only with small
  hooks, so merges from upstream stay easy.
- Sync with upstream before each phase: GitHub's "Sync fork" button, or
  `git fetch https://github.com/VilleJokinen/fretline main && git merge FETCH_HEAD` on a branch, as a PR.
- Never change `song.json`'s schema for tones: tones live in `library/<id>/tones.json`.
- App id `io.github.onnihanski.fretline`; updater, release scripts and MCP download point at
  onnihanski/fretline. Do not point them back at upstream.
- The fork stays GPL-3.0-or-later. Code meant for BassFXGen or msplus-kit (MIT) is written there
  first, then copied in; never copy fork code into those repos.

## Vendored code

- `vendor/bassfxgen/` (BassFXGen's files with its own msplus-kit copy, keeping BassFXGen's paths) is
  copied UNCHANGED and checked by SHA-256 (`packages/tone-core/test/vendor.test.ts`). Never edit it
  here: change BassFXGen, then `bun packages/tone-core/scripts/vendor-bassfxgen.ts <checkout>`.
  Add a file to `packages/tone-core/scripts/vendor-files.json` before copying it.
- App and MCP code import pedal-tone logic only from `@fretline/tone-core`, never from `vendor/`.
- Effect, knob and category names stay exactly as in Zoom's PDFs (they come from msplus-kit's data).
  Never invent effects, knobs or ranges.

## Pedal safety (phase 3)

- Back up all patches first. Write only to the scratch patch the user picked and to slots that a
  backup in the same session found empty; read before (still empty) and after (same bytes). Use
  msplus-kit's `writeSlotIfEmpty` / `loadSetlist`, never raw slot writes.
- AUTO SAVE is on by default, so sending to the current patch overwrites it.
- Anything not checked on a real pedal is marked GUESS in code. Onni tests on hardware and pastes
  the MIDI log back.

## Content

- Songs, fixtures and examples are original or public domain (upstream rule). No transcriptions of
  copyrighted songs, no lyrics. Zoom is a trademark of Zoom Corporation; this fork is unofficial.
