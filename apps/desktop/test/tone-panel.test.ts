// Fork: the Tone panel's state (docs/pedal-tones phase 1.3).
import { beforeAll, describe, expect, test } from 'bun:test';
import { plugin } from 'bun';
import { compileModule } from 'svelte/compiler';
import { MemoryStore } from '../src/settings/settings.ts';
import { SongTones, tonesKey } from '../src/tone/songTones.ts';
import { firstToneTrack, knobLabel, pedalForKind, toneUses, trackKindOf } from '../src/tone/trackTone.ts';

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

    const slot = tone.draft!.slots[1] ?? tone.draft!.slots[0]!;
    const index = tone.draft!.slots.indexOf(slot);
    const knob = Object.keys(slot.values).find((k) => typeof slot.values[k] === 'number')!;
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
