/**
 * The app's side of `tones.json` (fork, docs/pedal-tones): one song's pedal tones, read and written
 * through the app's key/value store as `tones.<songId>`. The desktop shell routes that key to
 * `library/<id>/tones.json` (keeping a history), the browser build keeps it in localStorage.
 *
 * tone-core (BassFXGen's code and effect data, ~200 kB) loads on first use, so songs without
 * tones cost nothing at startup.
 */
import type { ToneAuthor, TonesFile } from '@fretline/tone-core';
import type { KeyValueStore } from '../settings/settings.ts';

export const tonesKey = (songId: string) => `tones.${songId}`;

const core = () => import('@fretline/tone-core');

export class SongTones {
  constructor(private readonly store: KeyValueStore) {}

  /** Forgets the cached file, so the next read sees what is on disk (after Claude wrote it). */
  forget(songId: string): void {
    (this.store as { forget?: (key: string) => void }).forget?.(tonesKey(songId));
  }

  /** Whether the song has a tones file, without loading tone-core. */
  async has(songId: string): Promise<boolean> {
    await this.store.load?.(tonesKey(songId));
    return this.store.get(tonesKey(songId)) != null;
  }

  /** The song's tones (an empty file when it has none). `problems` lists what couldn't be read. */
  async load(songId: string): Promise<{ file: TonesFile; problems: string[] }> {
    await this.store.load?.(tonesKey(songId));
    return (await core()).parseTones(this.store.get(tonesKey(songId)));
  }

  /** Saves the file as its next revision. Returns what was saved. */
  async save(songId: string, file: TonesFile, by: ToneAuthor = 'user'): Promise<TonesFile> {
    const next = (await core()).nextRevision(file, by);
    this.store.set(tonesKey(songId), next);
    return next;
  }

  /** The stored file as JSON text for a share bundle, or null when the song has no tones. */
  async bundleText(songId: string): Promise<string | null> {
    await this.store.load?.(tonesKey(songId));
    if (this.store.get(tonesKey(songId)) == null) return null;
    const { isEmptyTones, serializeTones } = await core();
    const { file } = await this.load(songId);
    return isEmptyTones(file) ? null : serializeTones(file);
  }

  /**
   * Keeps the tones that came in a bundle for the newly imported song. A file that can't be read
   * is dropped with its reasons, so a damaged tones.json never blocks the import.
   */
  async importBundleText(songId: string, text: string | null | undefined): Promise<string[]> {
    if (!text) return [];
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return ["the song's tones.json is not valid JSON"];
    }
    const { isEmptyTones, parseTones } = await core();
    const { file, problems } = parseTones(value);
    if (!isEmptyTones(file)) this.store.set(tonesKey(songId), { ...file, revision: Math.max(1, file.revision) });
    return problems;
  }
}
