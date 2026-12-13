/**
 * The Tone panel's state (fork, docs/pedal-tones phase 1.3): a draft pedal tone for one track of
 * the open song, made with BassFXGen's generator (Style, Describe, Random, Vary), edited knob by
 * knob on the pedal's real steps, and saved to the song's tones.json as the track's tone.
 *
 * tone-core loads when the panel first opens, so the app starts as fast as before.
 */
import type { Recipe, TonePedalId, TonesFile, VaryDistance } from '@fretline/tone-core';
import type { App } from '../app.svelte.ts';
import { trackKey } from '../recording/takes.ts';
import { firstToneTrack, pedalForKind, toneUses, trackKindOf, type ToneTrackKind } from './trackTone.ts';

type Core = typeof import('@fretline/tone-core');

export type ToneMode = 'style' | 'describe' | 'random';

export interface ToneTrack {
  index: number;
  name: string;
  kind: ToneTrackKind;
  isPercussion: boolean;
}

export class ToneSession {
  open = $state(false);
  core = $state.raw<Core | null>(null);
  /** The open song's tones.json, once read. */
  file = $state.raw<TonesFile | null>(null);
  problems = $state<string[]>([]);
  /** The song `file` belongs to. */
  songId = $state<string | null>(null);
  track = $state(-1);
  /** Pedals picked by hand, per track index (else the track's kind decides). */
  pedalPicks = $state<Record<number, TonePedalId>>({});
  mode = $state<ToneMode>('style');
  genre = $state('');
  playingStyle = $state('');
  toneWord = $state('');
  text = $state('');
  draft = $state.raw<Recipe | null>(null);
  notes = $state<string[]>([]);
  name = $state('');
  error = $state<string | null>(null);
  busy = $state(false);
  /** Generator options shared with BassFXGen's defaults: no expression-pedal effects, no add-ons. */
  includePedal = $state(false);

  constructor(private readonly app: App) {}

  /** Pitched tracks of the open song with their guessed kind; drums can't take a tone. */
  get tracks(): ToneTrack[] {
    return this.app.mixer
      .filter((t) => !t.isPercussion)
      .map((t) => ({
        index: t.index,
        name: t.name,
        isPercussion: t.isPercussion,
        kind: trackKindOf({ kind: this.app.songData?.tracks[t.index]?.kind, program: t.program, isPercussion: t.isPercussion }),
      }));
  }

  get trackInfo(): ToneTrack | null {
    return this.tracks.find((t) => t.index === this.track) ?? null;
  }

  /** The pedal for the chosen track: picked by hand, else bass → B2 FOUR, guitar → G2 FOUR. */
  get pedal(): TonePedalId | null {
    const t = this.trackInfo;
    if (!t) return null;
    return this.pedalPicks[t.index] ?? pedalForKind(t.kind);
  }

  /** Tones are kept with songs in the library; built-in examples can only make drafts. */
  get canSave(): boolean {
    const cur = this.app.current;
    return !!cur && cur.source !== 'builtin' && !!this.app.score;
  }

  get key(): string {
    return trackKey(this.app.songData?.tracks[this.track]?.id, this.track);
  }

  /** The id of the tone saved for the chosen track (whole song), or null. */
  get savedId(): string | null {
    return this.file && this.core && this.track >= 0 ? this.core.toneAt(this.file, this.key) : null;
  }

  get savedName(): string | null {
    const id = this.savedId;
    return id ? (this.file?.tones[id]?.name ?? id) : null;
  }

  /** The draft's BassFXGen link, or null when it doesn't fit the pedal. */
  get link(): string | null {
    if (!this.draft || !this.core) return null;
    try {
      return this.core.toneToLink(this.draft);
    } catch {
      return null;
    }
  }

  /** The draft differs from what is saved for the track. */
  get dirty(): boolean {
    if (!this.draft) return false;
    const id = this.savedId;
    return !id || this.file?.tones[id]?.link !== this.link;
  }

  async setOpen(open: boolean): Promise<void> {
    this.open = open;
    if (open) await this.sync();
  }

  /** Loads tone-core and the open song's tones when either is missing or the song changed. */
  async sync(): Promise<void> {
    try {
      this.core ??= await import('@fretline/tone-core');
    } catch (e) {
      this.error = `Can't load pedal tones: ${(e as Error).message}`;
      return;
    }
    const songId = this.app.current?.id ?? null;
    if (songId !== this.songId) {
      this.songId = songId;
      this.file = null;
      this.problems = [];
      this.pedalPicks = {};
      this.track = -1;
      this.draft = null;
      if (songId && this.canSave) {
        const { file, problems } = await this.app.songTones.load(songId);
        if (this.songId !== songId) return; // another song opened meanwhile
        this.file = file;
        this.problems = problems;
        // A sync that ran while this one waited may have picked the track already.
        if (this.track >= 0) this.showSaved();
      } else {
        this.file = songId ? this.core.emptyTones() : null;
      }
    }
    if (!this.tracks.some((t) => t.index === this.track)) this.selectTrack(firstToneTrack(this.tracks));
  }

  selectTrack(index: number): void {
    this.track = index;
    this.error = null;
    this.notes = [];
    this.showSaved();
  }

  setPedal(pedal: TonePedalId): void {
    if (this.track < 0) return;
    this.pedalPicks = { ...this.pedalPicks, [this.track]: pedal };
    this.showSaved();
  }

  /** Shows the track's saved tone, or nothing, and fits the style choices to the pedal. */
  showSaved(): void {
    const core = this.core;
    const pedal = this.pedal;
    const id = this.savedId;
    const saved = core && this.file && id ? core.toneRecipe(this.file, id) : null;
    // A saved tone for another pedal than the one picked stays saved but isn't shown.
    this.draft = saved && (!pedal || saved.pedal === pedal) ? saved : null;
    this.name = this.savedName ?? '';
    if (saved && !this.pedalPicks[this.track] && saved.pedal !== pedalForKind(this.trackInfo?.kind ?? 'other'))
      this.pedalPicks = { ...this.pedalPicks, [this.track]: saved.pedal };
    if (core && this.pedal) {
      const styles = core.styleOptions(this.pedal);
      if (!styles.genres.some((g) => g.id === this.genre)) this.genre = styles.genres[0]?.id ?? '';
      if (this.playingStyle && !styles.playingStyles.some((s) => s.id === this.playingStyle)) this.playingStyle = '';
      if (this.toneWord && !styles.tones.some((s) => s.id === this.toneWord)) this.toneWord = '';
    }
  }

  private run(make: (core: Core, pedal: TonePedalId) => Recipe): void {
    const core = this.core;
    const pedal = this.pedal;
    if (!core || !pedal) return;
    this.error = null;
    this.notes = [];
    try {
      this.draft = make(core, pedal);
    } catch (e) {
      this.error = (e as Error).message;
    }
  }

  /** A new tone in the chosen mode. Random keeps locked slots. */
  generate(): void {
    this.run((core, pedal) => {
      const seed = core.newSeed();
      const options = { pedal, seed, includePedal: this.includePedal };
      if (this.mode === 'style')
        return core.generateTone({ ...options, genre: this.genre, playingStyle: this.playingStyle || null, tone: this.toneWord || null });
      if (this.mode === 'describe') {
        const { recipe, notes } = core.describeTone({ ...options, text: this.text });
        this.notes = notes;
        return recipe;
      }
      const locked = this.draft?.pedal === pedal ? this.draft.slots.filter((s) => s.locked) : [];
      return core.randomTone({ ...options, locked });
    });
  }

  /** BassFXGen's "More like this": a tone near the draft, keeping locked slots. */
  vary(distance: VaryDistance = 'vary'): void {
    const draft = this.draft;
    if (!draft) return;
    this.run((core) => core.varyTone({ recipe: draft, seed: core.newSeed(), distance, includePedal: this.includePedal }));
  }

  setKnob(slot: number, knob: string, value: number | string): void {
    if (!this.draft || !this.core) return;
    try {
      this.draft = this.core.setKnob(this.draft, slot, knob, value);
      this.error = null;
    } catch (e) {
      this.error = (e as Error).message;
    }
  }

  toggleLock(slot: number): void {
    if (!this.draft || !this.core) return;
    this.draft = this.core.lockSlot(this.draft, slot, !this.draft.slots[slot]?.locked);
  }

  /**
   * Saves the draft as the track's tone. The tone the track had is replaced in place when
   * nothing else plays it; otherwise the draft becomes a new tone.
   */
  async save(): Promise<void> {
    const core = this.core;
    const songId = this.songId;
    const link = this.link;
    if (!core || !this.file || !songId || !this.canSave) return;
    if (!link) {
      this.error = "This tone doesn't fit the pedal, so it can't be saved.";
      return;
    }
    const name = this.name.trim() || this.trackInfo?.name || 'Tone';
    const old = this.savedId;
    const id = old && toneUses(this.file.tracks, old) === 1 ? old : core.toneIdFor(this.file, name);
    this.busy = true;
    try {
      const edited = core.setTrackTone(core.putTone(this.file, id, name, link), this.key, id);
      this.file = await this.app.songTones.save(songId, edited);
      this.name = this.savedName ?? name;
      this.error = null;
      this.app.notify(`Saved “${this.name}” for ${this.trackInfo?.name ?? 'the track'}.`);
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.busy = false;
    }
  }

  /** Takes the track's tone off; the tone itself goes too when nothing else plays it. */
  async clear(): Promise<void> {
    const core = this.core;
    const songId = this.songId;
    const id = this.savedId;
    if (!core || !this.file || !songId || !id) return;
    this.busy = true;
    try {
      let edited = core.setTrackTone(this.file, this.key, null);
      if (toneUses(edited.tracks, id) === 0) edited = core.removeTone(edited, id);
      this.file = await this.app.songTones.save(songId, edited);
      this.draft = null;
      this.name = '';
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.busy = false;
    }
  }

  async copyText(): Promise<void> {
    if (!this.draft || !this.core) return;
    const header = this.name.trim() ? `${this.name.trim()}\n` : '';
    try {
      await navigator.clipboard.writeText(header + this.core.toneToText(this.draft));
      this.app.notify('Tone copied as text.');
    } catch {
      this.app.notify('Couldn’t copy to the clipboard.');
    }
  }

  async copyLink(): Promise<void> {
    const link = this.link;
    if (!link || !this.core) return;
    try {
      await navigator.clipboard.writeText(this.core.bassFxGenUrl(link));
      this.app.notify('BassFXGen link copied.');
    } catch {
      this.app.notify('Couldn’t copy to the clipboard.');
    }
  }
}
