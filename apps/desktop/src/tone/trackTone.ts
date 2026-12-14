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

// ── Sections (phase 1.4) ─────────────────────────────────────────────────────
// tones.json keys a section by its Song JSON id, or by its marker text in imported files
// (ADR fork-0002). The timeline knows sections by marker text, so Song JSON ids come from `refs`.

type SectionRefs = { id: string; name: string }[] | null;
type TrackTonesLike = { default: string | null; sections: Record<string, string> };

/** The tones.json key of a timeline section. */
export function sectionKeyOf(sections: readonly { name: string }[], refs: SectionRefs, sectionIndex: number): string | null {
  const s = sections[sectionIndex];
  if (!s) return null;
  return refs?.find((r) => r.name === s.name)?.id ?? s.name;
}

/** The song's sections once each, in order of first appearance: { key, name }. */
export function sectionChoices(sections: readonly { name: string }[], refs: SectionRefs): { key: string; name: string }[] {
  const out: { key: string; name: string }[] = [];
  sections.forEach((s, i) => {
    const key = sectionKeyOf(sections, refs, i)!;
    if (!out.some((o) => o.key === key)) out.push({ key, name: s.name });
  });
  return out;
}

/** The tone that plays in a section: its own, else the track's whole-song tone. */
export function toneIn(track: TrackTonesLike | undefined, sectionKey: string | null): string | null {
  if (!track) return null;
  return (sectionKey && track.sections[sectionKey]) || track.default;
}

/**
 * The tone of every timeline section, and whether it changes there (for the section bar's chips:
 * a chip where the tone changes, and on the first section). `before` is the lead-in's tone.
 */
export function sectionTones(
  track: TrackTonesLike | undefined,
  sections: readonly { name: string }[],
  refs: SectionRefs,
): { before: string | null; list: { tone: string | null; changes: boolean }[] } {
  const before = toneIn(track, null);
  let prev = before;
  const list = sections.map((_, i) => {
    const tone = toneIn(track, sectionKeyOf(sections, refs, i));
    const changes = i === 0 || tone !== prev;
    prev = tone;
    return { tone, changes };
  });
  return { before, list };
}

/** The next section after `sectionIndex` (-1 = lead-in) whose tone differs from the one there, or null. */
export function nextToneChange(
  tones: { before: string | null; list: readonly { tone: string | null }[] },
  sectionIndex: number,
): { sectionIndex: number; tone: string | null } | null {
  const { list } = tones;
  const now = sectionIndex < 0 ? tones.before : (list[sectionIndex]?.tone ?? null);
  for (let i = Math.max(0, sectionIndex + 1); i < list.length; i++)
    if (list[i]!.tone !== now) return { sectionIndex: i, tone: list[i]!.tone };
  return null;
}
