# ADR fork-0003 — MCP tools for pedal tones

- **Status:** accepted (fork only)
- **Date:** 2026-12-16

## Context

Phase 1.5 of [docs/pedal-tones](../pedal-tones/README.md): Claude should make pedal tones for the
songs it writes, and change them on request, without inventing effects or knob values. The MCP
server already writes `song.json`; tones live in `tones.json` ([ADR fork-0002](fork-0002-tones-file.md)).

## Decision

Four tools in `packages/mcp-server/src/tones.ts`, all using `@fretline/tone-core` (BassFXGen's
code, copied unchanged):

| Tool | Input | Does |
|---|---|---|
| `get_tone_spec` | `{ pedal, category? }` | Text: every effect as `id \| NAME \| CATEGORY \| KNOB values; …` with each knob's real steps (`knobSummary`), the chain rules, and the style ids |
| `suggest_tone` | `{ pedal, from: style \| describe \| random \| vary \| check, … , seed? }` | A recipe that passes `checkTone`, its BassFXGen link and URL, notes, and "why it works". `check` takes Claude's own chain (effects by id or name, every knob) and snaps each knob to the pedal's steps; list knobs are set first, so delay TIME wins over a MODE that doesn't fit it |
| `get_tones` | `{ id? }` (default: the open song) | The song's tones with their chains, what plays where, `tonesRevision`, and the song's track and section ids |
| `set_tones` | `{ id?, baseRevision, changes: [{ track, section?, tone }] }` | `tone` is `{ name, link }`, an existing tone id, or null. Checks track and section ids against Song JSON (`#<index>` for imports), reuses a tone with the same link, drops tones this call left unplayed, writes revision + 1 with `updatedBy: "claude"`, keeping 20 old files in `tones-history/` like the app |

- `baseRevision` is the tones file's own revision (0 when there is none), separate from the song's,
  and a mismatch is `E_CONFLICT`.
- `set_tones` counts against the library's per-minute write limit.
- The prompt `write_song` takes an optional `pedal` and then adds a tone step. A new prompt,
  `pedal_tones`, makes tones for an existing song.
- The app sees the change live. The desktop watcher emits `tones:changed` for a song whose
  `tones.json` changed, and the app re-reads only the tones, not the song. The app's own writes come
  back with a revision it already has and are ignored.
- Size: upstream keeps its tool list under 17,000 characters of JSON (docs/14 Q5). The fork's four
  tools are left out of that check and have their own 4,000 budget, so neither side grows unseen.

## Consequences

- Pedal data reaches Claude only through tone-core, so it uses the same effect names, ranges and
  steps as BassFXGen, and the same rules (max effects, one amp, gain advice).
- Nothing here talks to a pedal. Sending a tone (`send_tone`) waits for phase 3 and the pedal
  safety rules.
