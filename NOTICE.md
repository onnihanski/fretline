# Notice

This repository is a fork of [Fretline](https://github.com/VilleJokinen/fretline),
© Ville Jokinen, licensed under the GNU General Public License v3.0 or later (see `LICENSE`).
The fork, including every change made in it, is distributed under the same licence.

## Changes in this fork

- Its own app identifier (`io.github.onnihanski.fretline`), so it installs and keeps its data
  folder apart from the original app.
- The in-app updater, the release scripts and the MCP server download use this fork's releases
  (`github.com/onnihanski/fretline`). The optional sound pack and transcription model are still
  downloaded from the original repository's public release files.
- Pedal tones for Zoom MultiStomp-family pedals (planned, see `docs/pedal-tones/README.md`).

## Third-party code included for pedal tones

- `vendor/bassfxgen/`: files from [BassFXGen](https://github.com/onnihanski/BassFXGen) and its copy
  of [msplus-kit](https://github.com/onnihanski/msplus-kit), © Onni Hanski, MIT licence, copied
  unchanged (`vendor/bassfxgen/LICENSE`, `vendor/bassfxgen/vendor/msplus-kit/LICENSE` and its
  `NOTICE.md`). The source commit and checksums are in `vendor/bassfxgen/SOURCE.json`.

## Trademarks

Zoom, B2 FOUR, G2 FOUR, G2X FOUR and MultiStomp are names of Zoom Corporation. This fork is
unofficial and is not made, endorsed or supported by Zoom Corporation. Fretline is Ville
Jokinen's project; this fork is not his release.
