// Fork: the Tone panel's state (docs/pedal-tones phase 1.3).
import { beforeAll, describe, expect, test } from 'bun:test';
import { plugin } from 'bun';
import { compileModule } from 'svelte/compiler';
import { MemoryStore } from '../src/settings/settings.ts';
import { SongTones, tonesKey } from '../src/tone/songTones.ts';
import {
  firstToneTrack,
  knobLabel,
  nextToneChange,
  pedalForKind,
  sectionChoices,
  sectionKeyOf,
  sectionTones,
  toneIn,
  toneUses,
  trackKindOf,
} from '../src/tone/trackTone.ts';

// The session is a rune module: compile it the way Vite does.
plugin({
  name: 'svelte-rune-modules',
  setup(build) {
    build.onLoad({ filter: /\.svelte\.ts$/ }, async ({ path }) => {
      const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(await Bun.file(path).text());
      return { contents: compileModule(js, { filename: path, generate: 'client' }).js.code, loader: 'js' };
    });
  },
});

let ToneSession: typeof import('../src/tone/toneSession.svelte.ts').ToneSession;
beforeAll(async () => {
  ({ ToneSession } = await import('../src/tone/toneSession.svelte.ts'));
});

describe('track kinds', () => {
  test('Song JSON kinds win; imports are guessed from the GM program', () => {
    expect(trackKindOf({ kind: 'bass', program: 0, isPercussion: false })).toBe('bass');
    expect(trackKindOf({ kind: 'keys', program: 33, isPercussion: false })).toBe('other');
    expect(trackKindOf({ program: 29, isPercussion: false })).toBe('guitar');
    expect(trackKindOf({ program: 33, isPercussion: false })).toBe('bass');
    expect(trackKindOf({ program: 0, isPercussion: false })).toBe('other');
    expect(trackKindOf({ program: 33, isPercussion: true })).toBe('other');
    expect(pedalForKind('bass')).toBe('b2four');
    expect(pedalForKind('guitar')).toBe('g2four');
    expect(pedalForKind('other')).toBeNull();
  });

  test('the panel starts on the bass, then a guitar, then any pitched track', () => {
    const t = (index: number, kind: 'guitar' | 'bass' | 'other', isPercussion = false) => ({ index, kind, isPercussion });
    expect(firstToneTrack([t(0, 'guitar'), t(1, 'bass')])).toBe(1);
    expect(firstToneTrack([t(0, 'other', true), t(1, 'guitar')])).toBe(1);
    expect(firstToneTrack([t(0, 'other', true), t(1, 'other')])).toBe(1);
    expect(firstToneTrack([])).toBe(-1);
  });

  test('tone uses and knob labels', () => {
    const tracks = { a: { default: 'x', sections: { verse: 'x', chorus: 'y' } }, b: { default: null, sections: {} } };
    expect(toneUses(tracks, 'x')).toBe(2);
    expect(toneUses(tracks, 'z')).toBe(0);
    expect(knobLabel(12.345)).toBe('12.3');
    expect(knobLabel('LONG')).toBe('LONG');
    expect(knobLabel(undefined)).toBe('–');
  });
});

function fakeApp(source: 'library' | 'builtin' = 'library') {
  const store = new MemoryStore();
  const notes: string[] = [];
  return {
    store,
    notes,
    app: {
      current: { id: 'song-1', source },
      score: {},
      bar: 0,
      rec: null,
      sectionRefs: [
        { id: 'verse', name: 'Verse' },
        { id: 'chorus', name: 'Chorus' },
      ],
      timeline: {
        bars: [{ sectionIndex: 0 }, { sectionIndex: 1 }, { sectionIndex: 2 }],
        sections: [{ name: 'Verse' }, { name: 'Chorus' }, { name: 'Verse' }],
      },
      songData: {
        tracks: [
          { id: 'gtr', kind: 'guitar' },
          { id: 'bass', kind: 'bass' },
          { id: 'drums', kind: 'drums' },
        ],
      },
      mixer: [
        { index: 0, name: 'Guitar', isPercussion: false, program: 29 },
        { index: 1, name: 'Bass', isPercussion: false, program: 33 },
        { index: 2, name: 'Drums', isPercussion: true, program: 0 },
      ],
      songTones: new SongTones(store),
      notify: (m: string) => void notes.push(m),
    },
  };
}

describe('tone session', () => {
  test('opens on the bass with the B2 FOUR, generates, edits, locks, saves and removes', async () => {
    const { app, store } = fakeApp();
    const tone = new ToneSession(app as never);
    await tone.setOpen(true);
    expect(tone.tracks.map((t) => t.name)).toEqual(['Guitar', 'Bass']);
    expect(tone.track).toBe(1);
    expect(tone.pedal).toBe('b2four');
    expect(tone.draft).toBeNull();
    expect(tone.genre).not.toBe('');

    tone.generate();
    expect(tone.error).toBeNull();
    const first = tone.draft!;
    expect(first.pedal).toBe('b2four');
    expect(tone.link).toMatch(/^v2\/b2four\//);
    expect(tone.dirty).toBe(true);

    tone.toggleLock(0);
    tone.vary('shake');
    expect(tone.draft!.slots[0]).toEqual({ ...first.slots[0]!, locked: true });

    // Generate uses a random seed: find a slot with a number knob (some effects only have lists).
    const numberKnob = () => {
      for (const [i, sl] of tone.draft!.slots.entries()) {
        const k = Object.keys(sl.values).find((key) => typeof sl.values[key] === 'number');
        if (k) return { index: i, knob: k };
      }
      return null;
    };
    for (let tries = 0; !numberKnob() && tries < 20; tries++) tone.generate();
    const { index, knob } = numberKnob()!;
    tone.setKnob(index, knob, -1e9);
    expect(tone.draft!.edited).toBe(true);
    expect(tone.draft!.slots[index]!.values[knob]).not.toBe(-1e9);

    tone.name = 'Gritty Bass';
    await tone.save();
    expect(tone.error).toBeNull();
    expect(tone.savedId).toBe('gritty-bass');
    expect(tone.savedName).toBe('Gritty Bass');
    expect(tone.dirty).toBe(false);
    const saved = store.get(tonesKey('song-1')) as { tones: Record<string, unknown>; tracks: Record<string, { default: string }> };
    expect(Object.keys(saved.tones)).toEqual(['gritty-bass']);
    expect(saved.tracks.bass!.default).toBe('gritty-bass');

    // Saving again changes the same tone in place.
    tone.vary('nudge');
    tone.name = 'Gritty Bass 2';
    await tone.save();
    expect(Object.keys((store.get(tonesKey('song-1')) as { tones: object }).tones)).toEqual(['gritty-bass']);

    // Another track starts empty, with the G2 FOUR; coming back shows the saved tone.
    tone.selectTrack(0);
    expect(tone.pedal).toBe('g2four');
    expect(tone.draft).toBeNull();
    tone.selectTrack(1);
    expect(tone.draft?.pedal).toBe('b2four');
    expect(tone.name).toBe('Gritty Bass 2');

    await tone.clear();
    expect(tone.savedId).toBeNull();
    expect(Object.keys((store.get(tonesKey('song-1')) as { tones: object }).tones)).toEqual([]);
  });

  test('describe mode and a hand-picked pedal', async () => {
    const { app } = fakeApp();
    const tone = new ToneSession(app as never);
    await tone.setOpen(true);
    tone.selectTrack(0);
    tone.setPedal('b2four');
    expect(tone.pedal).toBe('b2four');
    tone.mode = 'describe';
    tone.text = 'warm funk with a little chorus';
    tone.generate();
    expect(tone.draft?.pedal).toBe('b2four');
    expect(Array.isArray(tone.notes)).toBe(true);
  });

  test('built-in examples make drafts but never save', async () => {
    const { app, store } = fakeApp('builtin');
    const tone = new ToneSession(app as never);
    await tone.setOpen(true);
    expect(tone.canSave).toBe(false);
    tone.generate();
    expect(tone.draft).not.toBeNull();
    await tone.save();
    expect(store.get(tonesKey('song-1'))).toBeUndefined();
  });

  test('a new song resets the panel', async () => {
    const { app } = fakeApp();
    const tone = new ToneSession(app as never);
    await tone.setOpen(true);
    tone.generate();
    app.current = { id: 'song-2', source: 'library' };
    await tone.sync();
    expect(tone.songId).toBe('song-2');
    expect(tone.draft).toBeNull();
    expect(tone.track).toBe(1);
  });
});

test('a sync during the first load still shows the saved tone', async () => {
  const { app, store } = fakeApp();
  const first = new ToneSession(app as never);
  await first.setOpen(true);
  first.generate();
  await first.save();
  const tone = new ToneSession(app as never);
  // The panel's effect can run sync twice while tones.json loads.
  await Promise.all([tone.setOpen(true), tone.sync()]);
  expect(tone.draft?.slots.length).toBeGreaterThan(0);
  expect(store.get(tonesKey('song-1'))).toBeDefined();
});

describe('section tones', () => {
  const sections = [{ name: 'Intro' }, { name: 'Verse' }, { name: 'Chorus' }, { name: 'Verse' }];
  const refs = [
    { id: 'v', name: 'Verse' },
    { id: 'c', name: 'Chorus' },
  ];

  test('keys are Song JSON ids, else marker text; choices list each section once', () => {
    expect(sectionKeyOf(sections, refs, 1)).toBe('v');
    expect(sectionKeyOf(sections, refs, 0)).toBe('Intro');
    expect(sectionKeyOf(sections, null, 1)).toBe('Verse');
    expect(sectionKeyOf(sections, refs, -1)).toBeNull();
    expect(sectionChoices(sections, refs)).toEqual([
      { key: 'Intro', name: 'Intro' },
      { key: 'v', name: 'Verse' },
      { key: 'c', name: 'Chorus' },
    ]);
  });

  test('a section plays its own tone, else the whole-song tone; chips mark the changes', () => {
    const track = { default: 'clean', sections: { c: 'drive' } };
    expect(toneIn(track, 'c')).toBe('drive');
    expect(toneIn(track, 'v')).toBe('clean');
    expect(toneIn(undefined, 'v')).toBeNull();
    const tones = sectionTones(track, sections, refs);
    expect(tones.before).toBe('clean');
    expect(tones.list).toEqual([
      { tone: 'clean', changes: true },
      { tone: 'clean', changes: false },
      { tone: 'drive', changes: true },
      { tone: 'clean', changes: true },
    ]);
    expect(nextToneChange(tones, 0)).toEqual({ sectionIndex: 2, tone: 'drive' });
    expect(nextToneChange(tones, -1)).toEqual({ sectionIndex: 2, tone: 'drive' });
    expect(nextToneChange(tones, 3)).toBeNull();
  });
});

test('per-section tones: save, reuse, inherit, remove, palette and stage', async () => {
  const { app, store } = fakeApp();
  const tone = new ToneSession(app as never);
  await tone.setOpen(true);
  expect(tone.sections.map((s) => s.key)).toEqual(['verse', 'chorus']);
  tone.generate();
  tone.name = 'Clean';
  await tone.save();
  const cleanLink = tone.link;

  // The chorus starts from the whole-song tone, then gets its own.
  tone.setScope('chorus');
  expect(tone.savedId).toBeNull();
  expect(tone.inheritedName).toBe('Clean');
  expect(tone.link).toBe(cleanLink);
  tone.vary('shake');
  tone.name = 'Drive';
  await tone.save();
  type Saved = { tones: Record<string, { name: string }>; tracks: Record<string, { default: string; sections: Record<string, string> }> };
  let saved = store.get(tonesKey('song-1')) as Saved;
  expect(saved.tracks.bass!.default).toBe('clean');
  expect(saved.tracks.bass!.sections).toEqual({ chorus: 'drive' });

  // The verse reuses the saved Drive tone instead of copying it.
  tone.setScope('verse');
  tone.useTone('drive');
  await tone.save();
  saved = store.get(tonesKey('song-1')) as Saved;
  expect(Object.keys(saved.tones).sort()).toEqual(['clean', 'drive']);
  expect(saved.tracks.bass!.sections).toEqual({ chorus: 'drive', verse: 'drive' });

  // Section bar, stage view and Ctrl+K read the same file.
  expect(tone.timelineTones?.list.map((t) => t.tone)).toEqual(['drive', 'drive', 'drive']);
  expect(tone.stage?.name).toBe('Drive');
  expect(tone.stage?.next).toBeNull();
  const ids = tone.paletteItems().map((i) => i.id);
  expect(ids).toEqual(expect.arrayContaining(['scope:', 'scope:verse', 'scope:chorus', 'tone:clean', 'tone:drive', 'copy-playing']));

  // Removing the verse's tone makes it play the whole-song tone again.
  await tone.clear();
  expect(tone.savedId).toBeNull();
  expect(tone.inheritedName).toBe('Clean');
  expect(tone.stage?.name).toBe('Clean');
  expect(tone.stage?.next).toEqual({ name: 'Drive', section: 'Chorus' });

  await tone.runPalette('scope:chorus');
  expect(tone.scope).toBe('chorus');
  expect(tone.savedName).toBe('Drive');
});

test('tones load with the panel closed only when the song has some', async () => {
  const { app } = fakeApp();
  const closed = new ToneSession(app as never);
  await closed.sync();
  expect(closed.core).toBeNull();
  const writer = new ToneSession(app as never);
  await writer.setOpen(true);
  writer.generate();
  await writer.save();
  const reader = new ToneSession(app as never);
  await reader.sync();
  expect(reader.core).not.toBeNull();
  expect(reader.timelineTones?.before).toBeTruthy();
});

test('tones Claude saved on disk show up live; the app’s own saves are not re-read', async () => {
  const { app, store, notes } = fakeApp();
  const tone = new ToneSession(app as never);
  await tone.setOpen(true);
  tone.generate();
  tone.name = 'Mine';
  await tone.save();
  // The app's own write comes back from the watcher with the same revision: nothing changes.
  await tone.onTonesChanged(['song-1']);
  expect(tone.savedName).toBe('Mine');

  // Claude writes a new revision with a section tone.
  const file = structuredClone(store.get(tonesKey('song-1'))) as {
    revision: number;
    updatedBy: string;
    tones: Record<string, { name: string; link: string }>;
    tracks: Record<string, { sections: Record<string, string> }>;
  };
  file.revision += 1;
  file.updatedBy = 'claude';
  file.tones['lead'] = { ...file.tones['mine']!, name: 'Lead' };
  file.tracks.bass!.sections = { chorus: 'lead' };
  store.set(tonesKey('song-1'), file);
  await tone.onTonesChanged(['other-song']);
  expect(tone.file?.tones['lead']).toBeUndefined();
  await tone.onTonesChanged(['song-1']);
  expect(tone.file?.tones['lead']?.name).toBe('Lead');
  expect(notes).toContain('Claude updated the pedal tones.');
  expect(tone.timelineTones?.list.map((t) => t.tone)).toEqual(['mine', 'lead', 'mine']);
});
