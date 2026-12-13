/**
 * `tones.json`: the pedal tones of one song, kept next to it in `library/<id>/tones.json`
 * (format `fretline.tones`, version 1; docs/pedal-tones, ADR fork-0002). song.json is never
 * changed for tones, so a song keeps opening in upstream Fretline, and imported Guitar Pro or
 * MusicXML songs get tones too.
 *
 *   {
 *     "format": "fretline.tones", "version": 1, "revision": 3, "updatedBy": "user",
 *     "tones":  { "clean": { "name": "Round clean", "link": "v2/b2four/..." } },
 *     "tracks": { "bass": { "default": "clean", "sections": { "chorus": "gritty" }, "slot": null } }
 *   }
 *
 * - `tones`: named tones. Each is a BassFXGen v2 link (opens in BassFXGen as is).
 * - `tracks`: keyed like recordings/takes.json: the track's `id` in Song JSON, `#<index>` for
 *   imported formats. `default` plays everywhere, `sections` overrides it per section (the
 *   section's `id` in Song JSON, the marker text in imports). `slot` links the track to a saved
 *   pedal patch (0-based memory number) instead of the scratch patch.
 */
import { checkTone, toneFromLink, type Recipe } from './index.ts';

export const TONES_FORMAT = 'fretline.tones';
export const TONES_VERSION = 1;

/** Limits that keep the file small and safe to load. */
export const TONES_LIMITS = { tones: 64, tracks: 16, sections: 64, name: 40, link: 2000, key: 120, slots: 300 };

export type ToneAuthor = 'user' | 'claude';

export interface NamedTone {
  name: string;
  link: string;
}

export interface TrackTones {
  default: string | null;
  sections: Record<string, string>;
  slot: number | null;
}

export interface TonesFile {
  format: typeof TONES_FORMAT;
  version: typeof TONES_VERSION;
  revision: number;
  updatedBy?: ToneAuthor;
  tones: Record<string, NamedTone>;
  tracks: Record<string, TrackTones>;
}

/** Tone ids: short, lowercase, like Song JSON's track ids. */
export const TONE_ID = /^[a-z][a-z0-9-]{0,23}$/;

export const emptyTones = (): TonesFile => ({ format: TONES_FORMAT, version: TONES_VERSION, revision: 0, tones: {}, tracks: {} });

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const okKey = (k: string) => k.length > 0 && k.length <= TONES_LIMITS.key;

export interface ParsedTones {
  /** What could be read. Bad entries are left out, so one broken tone never hides the others. */
  file: TonesFile;
  /** Sentences for each thing that was left out or is wrong. Empty = the file is fine. */
  problems: string[];
}

/** Reads a tones file (a parsed JSON value, or undefined for none). Never throws. */
export function parseTones(value: unknown): ParsedTones {
  const problems: string[] = [];
  const file = emptyTones();
  if (value === undefined || value === null) return { file, problems };
  if (!isObj(value) || value.format !== TONES_FORMAT) return { file, problems: ['not a Fretline tones file'] };
  if (typeof value.version !== 'number' || value.version > TONES_VERSION) {
    return { file, problems: ['the tones file was made by a newer Fretline'] };
  }
  if (Number.isInteger(value.revision) && (value.revision as number) >= 0) file.revision = value.revision as number;
  if (value.updatedBy === 'user' || value.updatedBy === 'claude') file.updatedBy = value.updatedBy;

  const tones = isObj(value.tones) ? Object.entries(value.tones) : [];
  if (tones.length > TONES_LIMITS.tones) problems.push(`only the first ${TONES_LIMITS.tones} tones were read`);
  for (const [id, t] of tones.slice(0, TONES_LIMITS.tones)) {
    const where = `tone "${id}"`;
    if (!TONE_ID.test(id)) {
      problems.push(`${where}: an id is a lowercase letter, then up to 23 letters, digits or -`);
      continue;
    }
    if (!isObj(t) || typeof t.link !== 'string' || t.link.length > TONES_LIMITS.link) {
      problems.push(`${where}: needs a BassFXGen link`);
      continue;
    }
    const read = toneFromLink(t.link);
    if ('error' in read) {
      problems.push(`${where}: the link can't be opened: ${read.error}`);
      continue;
    }
    const name = typeof t.name === 'string' && t.name.trim() ? t.name.trim().slice(0, TONES_LIMITS.name) : (read.recipe.patchName ?? id);
    file.tones[id] = { name, link: t.link.replace(/^#/, '') };
  }

  const tracks = isObj(value.tracks) ? Object.entries(value.tracks) : [];
  if (tracks.length > TONES_LIMITS.tracks) problems.push(`only the first ${TONES_LIMITS.tracks} tracks were read`);
  for (const [key, t] of tracks.slice(0, TONES_LIMITS.tracks)) {
    if (!okKey(key) || !isObj(t)) {
      problems.push(`track "${key}" was left out`);
      continue;
    }
    const known = (id: unknown, where: string): string | null => {
      if (id === null || id === undefined) return null;
      if (typeof id === 'string' && file.tones[id]) return id;
      problems.push(`${where}: unknown tone "${String(id)}"`);
      return null;
    };
    const entry: TrackTones = { default: known(t.default, `track "${key}"`), sections: {}, slot: null };
    const sections = isObj(t.sections) ? Object.entries(t.sections) : [];
    for (const [section, id] of sections.slice(0, TONES_LIMITS.sections)) {
      const tone = okKey(section) ? known(id, `track "${key}", section "${section}"`) : null;
      if (tone) entry.sections[section] = tone;
    }
    if (t.slot !== undefined && t.slot !== null) {
      if (Number.isInteger(t.slot) && (t.slot as number) >= 0 && (t.slot as number) < TONES_LIMITS.slots) entry.slot = t.slot as number;
      else problems.push(`track "${key}": slot must be a patch number 0–${TONES_LIMITS.slots - 1}`);
    }
    file.tracks[key] = entry;
  }
  return { file, problems };
}

/** JSON text to store: two-space indent, trailing newline. */
export const serializeTones = (file: TonesFile): string => JSON.stringify(file, null, 2) + '\n';

/** True when the file has nothing worth keeping. */
export const isEmptyTones = (file: TonesFile): boolean =>
  Object.keys(file.tones).length === 0 &&
  Object.values(file.tracks).every((t) => !t.default && !Object.keys(t.sections).length && t.slot === null);

/** The recipe of a tone in the file, or null. */
export function toneRecipe(file: TonesFile, toneId: string): Recipe | null {
  const tone = file.tones[toneId];
  if (!tone) return null;
  const read = toneFromLink(tone.link);
  return 'recipe' in read ? read.recipe : null;
}

/** Which tone plays on a track in a section: the section's own, else the track's default. */
export function toneAt(file: TonesFile, trackKey: string, sectionKey?: string | null): string | null {
  const track = file.tracks[trackKey];
  if (!track) return null;
  return (sectionKey && track.sections[sectionKey]) || track.default;
}

// ── Edits. Each returns a new file (copy-on-write) and never changes the one passed in. ──

const clone = (file: TonesFile): TonesFile => JSON.parse(JSON.stringify(file)) as TonesFile;

/** A free tone id made from a name ("Gritty SVT" → "gritty-svt", then "gritty-svt-2", …). */
export function toneIdFor(file: TonesFile, name: string): string {
  let base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^[^a-z]+|-+$/g, '')
      .slice(0, 20) || 'tone';
  if (!TONE_ID.test(base)) base = 'tone';
  if (!file.tones[base]) return base;
  for (let n = 2; ; n++) if (!file.tones[`${base}-${n}`]) return `${base}-${n}`;
}

/**
 * Adds or replaces a named tone. Throws a RangeError with the reason when the recipe doesn't
 * fit the pedal, when the id is malformed, or when the file is full.
 */
export function putTone(file: TonesFile, id: string, name: string, link: string): TonesFile {
  if (!TONE_ID.test(id)) throw new RangeError(`tone id "${id}": a lowercase letter, then up to 23 letters, digits or -`);
  if (!file.tones[id] && Object.keys(file.tones).length >= TONES_LIMITS.tones)
    throw new RangeError(`a song holds at most ${TONES_LIMITS.tones} tones`);
  const read = toneFromLink(link);
  if ('error' in read) throw new RangeError(`the link can't be opened: ${read.error}`);
  const problems = checkTone(read.recipe);
  if (problems.length) throw new RangeError(`the tone doesn't fit the pedal: ${problems.join('; ')}`);
  const next = clone(file);
  next.tones[id] = { name: name.trim().slice(0, TONES_LIMITS.name) || id, link: link.replace(/^#/, '') };
  return next;
}

/** Plays `toneId` on a track: everywhere (no section) or in one section. null clears it. */
export function setTrackTone(file: TonesFile, trackKey: string, toneId: string | null, sectionKey?: string | null): TonesFile {
  if (toneId !== null && !file.tones[toneId]) throw new RangeError(`unknown tone "${toneId}"`);
  if (!okKey(trackKey) || (sectionKey != null && !okKey(sectionKey))) throw new RangeError('track and section keys are 1–120 characters');
  const next = clone(file);
  const track = (next.tracks[trackKey] ??= { default: null, sections: {}, slot: null });
  if (sectionKey == null) track.default = toneId;
  else if (toneId === null) delete track.sections[sectionKey];
  else track.sections[sectionKey] = toneId;
  return next;
}

/** Links a track to a saved pedal patch (0-based memory number), or null to use the scratch patch. */
export function setTrackSlot(file: TonesFile, trackKey: string, slot: number | null): TonesFile {
  if (slot !== null && !(Number.isInteger(slot) && slot >= 0 && slot < TONES_LIMITS.slots))
    throw new RangeError(`slot must be 0–${TONES_LIMITS.slots - 1}`);
  const next = clone(file);
  (next.tracks[trackKey] ??= { default: null, sections: {}, slot: null }).slot = slot;
  return next;
}

/** Removes a tone and every place that plays it. */
export function removeTone(file: TonesFile, toneId: string): TonesFile {
  const next = clone(file);
  delete next.tones[toneId];
  for (const track of Object.values(next.tracks)) {
    if (track.default === toneId) track.default = null;
    for (const [section, id] of Object.entries(track.sections)) if (id === toneId) delete track.sections[section];
  }
  return next;
}

/** The file as the next revision, stamped with who wrote it. */
export const nextRevision = (file: TonesFile, by: ToneAuthor): TonesFile => ({
  ...clone(file),
  revision: file.revision + 1,
  updatedBy: by,
});
