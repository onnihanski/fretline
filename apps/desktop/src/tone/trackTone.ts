/**
 * Which pedal suits a track (fork, docs/pedal-tones). Pure, so it is tested without the app.
 *
 * Song JSON tracks say their kind. Imported scores don't, so the General MIDI program guesses it:
 * 24–31 are guitars, 32–39 basses. Anything else gets no default pedal (the user can still pick one).
 */
import type { TonePedalId } from '@fretline/tone-core';

export type ToneTrackKind = 'guitar' | 'bass' | 'other';

export const GM_GUITARS = { min: 24, max: 31 };
export const GM_BASSES = { min: 32, max: 39 };

export function trackKindOf(track: { kind?: string; program: number; isPercussion: boolean }): ToneTrackKind {
  if (track.isPercussion) return 'other';
  if (track.kind === 'guitar' || track.kind === 'bass') return track.kind;
  if (track.kind) return 'other';
  if (track.program >= GM_GUITARS.min && track.program <= GM_GUITARS.max) return 'guitar';
  if (track.program >= GM_BASSES.min && track.program <= GM_BASSES.max) return 'bass';
  return 'other';
}

/** bass → B2 FOUR, guitar → G2 FOUR, else null. */
export function pedalForKind(kind: ToneTrackKind): TonePedalId | null {
  return kind === 'bass' ? 'b2four' : kind === 'guitar' ? 'g2four' : null;
}

/** The pedal names as Zoom prints them. */
export const PEDAL_NAMES: Record<TonePedalId, string> = { b2four: 'B2 FOUR', g2four: 'G2 FOUR' };

/** The track to show first: the first bass, else the first guitar, else the first pitched track. */
export function firstToneTrack(tracks: { index: number; kind: ToneTrackKind; isPercussion: boolean }[]): number {
  return (
    tracks.find((t) => t.kind === 'bass')?.index ??
    tracks.find((t) => t.kind === 'guitar')?.index ??
    tracks.find((t) => !t.isPercussion)?.index ??
    -1
  );
}

/** How many places (track defaults and sections) play a tone. */
export function toneUses(tracks: Record<string, { default: string | null; sections: Record<string, string> }>, toneId: string): number {
  let n = 0;
  for (const t of Object.values(tracks)) {
    if (t.default === toneId) n++;
    for (const id of Object.values(t.sections)) if (id === toneId) n++;
  }
  return n;
}

/** A knob's value for display: lists as they are, numbers to one decimal at most. */
export function knobLabel(value: number | string | undefined): string {
  if (value === undefined) return '–';
  return typeof value === 'number' ? String(Math.round(value * 10) / 10) : value;
}
