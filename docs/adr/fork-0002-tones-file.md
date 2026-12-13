# ADR fork-0002 — tones.json, the sidecar file for pedal tones

- **Status:** accepted (fork only)
- **Date:** 2026-12-12

## Context

ADR fork-0001 put pedal tones in a file next to the song instead of in `song.json`. This record
fixes that file's format, where it lives and how it is written, before the Tone panel and the MCP
tools both start writing it.

## Decision

`library/<id>/tones.json`, format `fretline.tones`, version 1:

| Field | Meaning |
|---|---|
| `revision` | 0 for a new file, +1 per write; `updatedBy` is `user` or `claude` |
| `tones` | `{ <tone id>: { name, link } }`. Ids `[a-z][a-z0-9-]{0,23}`; `link` is a BassFXGen v1/v2 recipe link (no `#`), checked against the pedal's effect data and chain rules (any order) |
| `tracks` | `{ <track key>: { default, sections, slot } }`. Track key = Song JSON track `id`, or `#<index>` for imported formats (same as `recordings/takes.json`). `default`: tone id or null. `sections`: `{ <section key>: tone id }`, the key being the section `id` in Song JSON or the marker text in imports. `slot`: 0-based pedal memory number the track is linked to, or null |

Limits: 64 tones, 16 tracks, 64 sections per track, names 40 characters, links 2000.

- Reading never throws: a damaged entry is left out with a sentence saying why, and the rest
  loads. A newer version or another format is refused whole.
- Edits are copy-on-write functions in `@fretline/tone-core` (`putTone`, `setTrackTone`,
  `setTrackSlot`, `removeTone`, `nextRevision`) that refuse bad input with a reason.
- The app reads and writes it through its key/value store as `tones.<songId>`. The desktop shell
  routes that key into the song folder and keeps 20 old revisions in `tones-history/`. The browser
  build uses localStorage. Share bundles carry an optional `tones.json` entry.
- The desktop library watcher does not reload a song when only tones.json changes. Phase 1.5 (MCP
  writes) adds a separate tones event.

## Alternatives considered

| Option | Pros | Cons |
|---|---|---|
| Key/value store route (chosen) | One small hook in `store.rs`; same code path for desktop and browser | The store is last-write-wins; fine for one app writer, phase 1.5 adds revision checks for MCP writes |
| New Tauri commands `tones_read` / `tones_write` | Explicit IPC contract | More upstream-file hooks (lib.rs, tauri.ts, library.ts) for the same result |
| History inside the song's `history/` | One folder | Upstream's and the MCP server's pruning parse every file name there as a song revision |
| Bar numbers instead of section keys | Works without sections | Breaks when bars are inserted; section ids are stable and easy for Claude to write |

## Consequences

- Songs keep opening in upstream Fretline; a bundle from the fork imports there without its tones.
- A section renamed in an imported file (marker text) loses its override. Song JSON section ids
  don't change on rename.
