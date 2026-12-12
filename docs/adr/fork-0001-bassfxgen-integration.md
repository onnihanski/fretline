# ADR fork-0001 — Pedal tones from BassFXGen

- **Status:** accepted (fork only)
- **Date:** 2026-12-12

Fork ADRs are numbered `fork-NNNN` so they never collide with upstream's `NNNN` records.

## Context

The fork adds Zoom B2 FOUR / G2 FOUR tones to songs ([plan](../pedal-tones/README.md)). The
generator, describe mode, explanations and pedal facts already exist in two MIT projects by the
same owner: BassFXGen (generator, styles, vocabulary, learn texts, Listen preview) and msplus-kit
(effect data, chain rules, knob steps, share links, SysEx and a safe MIDI connection). Fretline's
song schema uses strict objects, so an unknown field in `song.json` is error E001 in the upstream
app, and Guitar Pro imports have no `song.json` at all. Upstream changes several times a day.

## Decision

- Tones are stored in a sidecar `library/<id>/tones.json` (`fretline.tones` v1): named tones as
  BassFXGen v2 links, a default tone per track and per-section overrides by section id. `song.json`
  is never changed by this feature.
- BassFXGen and msplus-kit files are copied unchanged into `vendor/` by a script, with SHA-256
  checksums checked by a test. A new pure package `packages/tone-core` wraps them with TypeScript
  types and is shared by the app and the MCP server, like `song-core`.
- New code lives in its own places (`packages/tone-core`, `apps/desktop/src/tone/`,
  `src-tauri/src/midi.rs`, `docs/pedal-tones/`); upstream files get only small hooks, to keep
  upstream merges easy.
- Desktop MIDI goes through the `midir` crate as an msplus-kit transport; the browser build uses
  Web MIDI.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| Sidecar `tones.json` (chosen) | Songs stay readable by upstream; works for imports; no schema merge conflicts | One more file to keep with the song (history, trash, share bundles) |
| `tones` field in `song.json` | One file; Claude writes it in `create_song` | E001 in upstream Fretline; touches `schema.ts`, which upstream edits often; no tones for imports |
| Port BassFXGen to TypeScript | Native types | Two generators drift; same seed no longer gives the same recipe |
| Shared npm package for the generator | Clean dependency | Not published yet; vendoring is proven in BassPractice |

## Consequences

- Licences: the fork stays GPL-3.0-or-later; MIT files are included with their notices. Logic meant
  to be shared with BassFXGen is written in BassFXGen or msplus-kit first, then copied in.
- `tones.json` must follow the song through history, trash, share bundles and deletes.
- A recipe link from Fretline opens in BassFXGen as is, and the other way round.
