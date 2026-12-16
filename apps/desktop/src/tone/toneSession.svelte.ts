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
import {
  firstToneTrack,
  nextToneChange,
  pedalForKind,
  sectionChoices,
  sectionKeyOf,
  sectionTones,
  toneIn,
  toneUses,
  trackKindOf,
  type ToneTrackKind,
} from './trackTone.ts';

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
  /** Where a save applies: null = the whole song, else a section key (Song JSON id or marker text). */
  scope = $state<string | null>(null);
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

  keyOf(index: number): string {
    return trackKey(this.app.songData?.tracks[index]?.id, index);
  }

  get key(): string {
    return this.keyOf(this.track);
  }

  /** The song's sections once each, for "Applies to". */
  get sections(): { key: string; name: string }[] {
    const tl = this.app.score ? this.app.timeline : null;
    return tl ? sectionChoices(tl.sections, this.app.sectionRefs) : [];
  }

  /** The id of the tone saved for the chosen track at the chosen scope (its own, not inherited), or null. */
  get savedId(): string | null {
    const t = this.track >= 0 ? this.file?.tracks[this.key] : undefined;
    if (!t) return null;
    return this.scope === null ? t.default : (t.sections[this.scope] ?? null);
  }

  /** In a section without its own tone: the whole-song tone that plays there. */
  get inheritedId(): string | null {
    if (this.scope === null || this.savedId) return null;
    return this.track >= 0 ? (this.file?.tracks[this.key]?.default ?? null) : null;
  }

  get inheritedName(): string | null {
    const id = this.inheritedId;
    return id ? (this.file?.tones[id]?.name ?? id) : null;
  }

  /** The track the section bar and stage view show: the panel's track. */
  get shownTrackKey(): string | null {
    return this.track >= 0 ? this.key : null;
  }

  /** Each timeline section's tone on the shown track (ids), for the section bar and stage view. */
  get timelineTones(): ReturnType<typeof sectionTones> | null {
    const tl = this.app.score ? this.app.timeline : null;
    const key = this.shownTrackKey;
    const track = key ? this.file?.tracks[key] : undefined;
    if (!tl || !track) return null;
    return sectionTones(track, tl.sections, this.app.sectionRefs);
  }

  toneName(id: string | null): string | null {
    return id ? (this.file?.tones[id]?.name ?? id) : null;
  }

  /** The tone id playing at the current bar on the shown track, or null. */
  get playingId(): string | null {
    const tl = this.app.score ? this.app.timeline : null;
    const key = this.shownTrackKey;
    if (!tl || !key) return null;
    const bar = tl.bars[this.app.bar];
    const sectionKey = bar ? sectionKeyOf(tl.sections, this.app.sectionRefs, bar.sectionIndex) : null;
    return toneIn(this.file?.tracks[key], sectionKey);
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

  /** For the stage view: the tone playing now (name and effect chain) and the next change. */
  get stage(): { name: string; chain: string[]; next: { name: string; section: string } | null } | null {
    const id = this.playingId;
    const tl = this.app.score ? this.app.timeline : null;
    const tones = this.timelineTones;
    if (!id || !tl || !tones || !this.core || !this.file) return null;
    const recipe = this.core.toneRecipe(this.file, id);
    const bar = tl.bars[this.app.bar];
    const change = bar ? nextToneChange(tones, bar.sectionIndex) : null;
    const nextSection = change ? tl.sections[change.sectionIndex] : undefined;
    return {
      name: this.toneName(id) ?? id,
      chain: recipe?.slots.filter((s) => !s.off).map((s) => s.name) ?? [],
      next: change && nextSection ? { name: this.toneName(change.tone) ?? 'no tone', section: nextSection.name } : null,
    };
  }

  async setOpen(open: boolean): Promise<void> {
    this.open = open;
    if (open) await this.sync();
  }

  /** Opens the panel on a section (null = whole song), e.g. from Ctrl+K. */
  async openAt(sectionKey: string | null): Promise<void> {
    if (this.app.rec?.open) await this.app.rec.setOpen(false);
    await this.setOpen(true);
    this.setScope(sectionKey);
  }

  /**
   * Keeps up with the open song: reads its tones.json when the song changes. tone-core loads only
   * when the panel is open or the song has tones, so songs without tones cost nothing.
   */
  async sync(): Promise<void> {
    const songId = this.app.current?.id ?? null;
    const changed = songId !== this.songId;
    if (changed) {
      this.songId = songId;
      this.file = null;
      this.problems = [];
      this.pedalPicks = {};
      this.track = -1;
      this.scope = null;
      this.draft = null;
    }
    const stored = !!songId && this.canSave && (await this.app.songTones.has(songId));
    if (this.songId !== songId) return; // another song opened meanwhile
    if (!this.core && (this.open || stored)) {
      try {
        this.core = await import('@fretline/tone-core');
      } catch (e) {
        this.error = `Can't load pedal tones: ${(e as Error).message}`;
        return;
      }
    }
    if (!this.core) return;
    if (!this.file && songId) {
      if (stored) {
        const { file, problems } = await this.app.songTones.load(songId);
        if (this.songId !== songId) return;
        this.file ??= file;
        this.problems = problems;
      } else {
        this.file = this.core.emptyTones();
      }
      // A sync that ran while this one waited may have picked the track already.
      if (this.track >= 0) this.showSaved();
    }
    if (!this.tracks.some((t) => t.index === this.track)) {
      // Start on a track that has tones, else the bass, else a guitar.
      const withTones = this.tracks.find((t) => {
        const tt = this.file?.tracks[this.keyOf(t.index)];
        return !!tt && (!!tt.default || Object.keys(tt.sections).length > 0);
      });
      this.selectTrack(withTones?.index ?? firstToneTrack(this.tracks));
    }
  }

  /**
   * tones.json changed on disk (Claude saved tones through the MCP server). The app's own saves
   * come back here too; they carry the revision already shown, so they are skipped.
   */
  async onTonesChanged(ids: string[]): Promise<void> {
    const songId = this.songId;
    if (!songId || !ids.includes(songId)) return;
    this.app.songTones.forget(songId);
    if (!this.core) this.core = await import('@fretline/tone-core');
    const { file, problems } = await this.app.songTones.load(songId);
    if (this.songId !== songId || (this.file && file.revision <= this.file.revision)) return;
    this.file = file;
    this.problems = problems;
    if (!this.tracks.some((t) => t.index === this.track)) this.track = -1;
    await this.sync();
    if (!this.dirty || !this.open) this.showSaved();
    if (file.updatedBy === 'claude') this.app.notify('Claude updated the pedal tones.');
  }

  setScope(scope: string | null): void {
    this.scope = scope;
    this.error = null;
    this.notes = [];
    this.showSaved();
  }

  /** Loads one of the song's saved tones into the draft (to use it here too, or start from it). */
  useTone(id: string): void {
    const recipe = this.core && this.file ? this.core.toneRecipe(this.file, id) : null;
    if (!recipe) return;
    if (recipe.pedal !== this.pedal && this.track >= 0) this.pedalPicks = { ...this.pedalPicks, [this.track]: recipe.pedal };
    this.draft = recipe;
    this.name = this.file?.tones[id]?.name ?? id;
    this.error = null;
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

  /**
   * Shows the tone saved at the scope (or, in a section without its own, the whole-song tone that
   * plays there), or nothing, and fits the style choices to the pedal.
   */
  showSaved(): void {
    const core = this.core;
    const id = this.savedId ?? this.inheritedId;
    const saved = core && this.file && id ? core.toneRecipe(this.file, id) : null;
    // A tone saved for the other pedal than the track's kind suggests: show that pedal.
    if (saved && !this.pedalPicks[this.track] && saved.pedal !== pedalForKind(this.trackInfo?.kind ?? 'other'))
      this.pedalPicks = { ...this.pedalPicks, [this.track]: saved.pedal };
    const pedal = this.pedal;
    // A saved tone for another pedal than the one picked stays saved but isn't shown.
    this.draft = saved && (!pedal || saved.pedal === pedal) ? saved : null;
    this.name = this.savedName ?? this.inheritedName ?? '';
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
   * Saves the draft as the track's tone at the scope (whole song or one section). A tone already in
   * the song with the same settings is reused (and renamed if the name changed); the tone the scope
   * had is changed in place when nothing else plays it; otherwise the draft becomes a new tone.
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
    const same = Object.entries(this.file.tones).find(([, t]) => t.link === link)?.[0];
    const id = same ?? (old && toneUses(this.file.tracks, old) === 1 ? old : core.toneIdFor(this.file, name));
    this.busy = true;
    try {
      let edited = core.setTrackTone(core.putTone(this.file, id, name, link), this.key, id, this.scope);
      // The tone this scope played before goes when nothing plays it any more.
      if (old && old !== id && toneUses(edited.tracks, old) === 0) edited = core.removeTone(edited, old);
      this.file = await this.app.songTones.save(songId, edited);
      this.name = this.savedName ?? name;
      this.error = null;
      const where = this.scope === null ? 'the whole song' : (this.sections.find((x) => x.key === this.scope)?.name ?? this.scope);
      this.app.notify(`Saved “${this.name}” for ${this.trackInfo?.name ?? 'the track'}, ${where}.`);
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.busy = false;
    }
  }

  /** Takes the tone off the scope (a section then plays the whole-song tone); the tone goes too when nothing plays it. */
  async clear(): Promise<void> {
    const core = this.core;
    const songId = this.songId;
    const id = this.savedId;
    if (!core || !this.file || !songId || !id) return;
    this.busy = true;
    try {
      let edited = core.setTrackTone(this.file, this.key, null, this.scope);
      if (toneUses(edited.tracks, id) === 0) edited = core.removeTone(edited, id);
      this.file = await this.app.songTones.save(songId, edited);
      this.showSaved();
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      this.busy = false;
    }
  }

  // ── Ctrl+K (phase 1.4) ─────────────────────────────────────────────────

  /** Tone commands for the command palette: { id, label, hint }. */
  paletteItems(): { id: string; label: string; hint?: string }[] {
    if (!this.app.score) return [];
    const out: { id: string; label: string; hint?: string }[] = [];
    const track = this.trackInfo?.name;
    out.push({ id: 'scope:', label: 'Tone for the whole song', hint: track });
    for (const s of this.sections) out.push({ id: `scope:${s.key}`, label: `Tone for ${s.name}`, hint: track });
    for (const [id, t] of Object.entries(this.file?.tones ?? {})) out.push({ id: `tone:${id}`, label: `Show tone ${t.name}` });
    const playing = this.toneName(this.playingId);
    if (playing) {
      out.push({ id: 'copy-playing', label: 'Copy the tone playing now as text', hint: playing });
      out.push({ id: 'link-playing', label: 'Copy the BassFXGen link of the tone playing now', hint: playing });
    }
    return out;
  }

  async runPalette(id: string): Promise<void> {
    if (id.startsWith('scope:')) return this.openAt(id.slice(6) || null);
    if (id.startsWith('tone:')) {
      await this.openAt(this.scope);
      return this.useTone(id.slice(5));
    }
    const playing = this.playingId;
    if (!playing) return;
    await this.sync();
    const recipe = this.core && this.file ? this.core.toneRecipe(this.file, playing) : null;
    if (!recipe || !this.core) return;
    const name = this.toneName(playing) ?? '';
    const text =
      id === 'copy-playing' ? `${name}\n${this.core.toneToText(recipe)}` : this.core.bassFxGenUrl(this.file!.tones[playing]!.link);
    try {
      await navigator.clipboard.writeText(text);
      this.app.notify(id === 'copy-playing' ? `“${name}” copied as text.` : `BassFXGen link of “${name}” copied.`);
    } catch {
      this.app.notify('Couldn’t copy to the clipboard.');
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
