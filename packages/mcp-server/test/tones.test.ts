// Fork (docs/pedal-tones phase 1.5): the pedal tone tools.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TONE_TOOLS } from '../src/tones.ts';
import { connect, fixture, tempRoot } from './helpers.ts';

let root: string;
let cleanup: () => void;
let s: Awaited<ReturnType<typeof connect>>;

beforeEach(async () => {
  ({ root, cleanup } = tempRoot());
  s = await connect(root);
});
afterEach(async () => {
  await s.close();
  cleanup();
});

async function song(): Promise<string> {
  const r = await s.call('create_song', { song: fixture('valid/claude-m0-backing-track.json'), open: false });
  expect(r.isError).toBe(false);
  return r.data.id;
}

test('the tone tools stay small in the tool list', async () => {
  const { tools } = await s.client.listTools();
  const mine = tools.filter((t) => TONE_TOOLS.includes(t.name));
  expect(mine.map((t) => t.name).sort()).toEqual([...TONE_TOOLS].sort());
  expect(JSON.stringify(mine).length).toBeLessThan(4_000);
});

describe('get_tone_spec', () => {
  test('lists every effect with real knob values and the rules', async () => {
    const r = await s.call('get_tone_spec', { pedal: 'b2four' });
    expect(r.isError).toBe(false);
    expect(r.text).toContain('B2 FOUR (bass)');
    expect(r.text).toContain('Up to 5 effects');
    expect(r.text).toContain('TIME 1–599 when MODE SHORT; 600–4000 step 10 when MODE LONG');
    expect(r.text).toContain('Styles for suggest_tone: genres ');
    const drive = await s.call('get_tone_spec', { pedal: 'g2four', category: 'drive' });
    expect(drive.text.split('\n').filter((l) => l.includes(' | DRIVE')).length).toBeGreaterThan(3);
    expect((await s.call('get_tone_spec', { pedal: 'b2four', category: 'NOPE' })).isError).toBe(true);
  });
});

describe('suggest_tone', () => {
  test('style, describe, random and vary give checked tones with links', async () => {
    const style = await s.call('suggest_tone', { pedal: 'b2four', from: 'style', genre: 'funk', seed: 7 });
    expect(style.isError).toBe(false);
    expect(style.data.link).toMatch(/^v2\/b2four\//);
    expect(style.data.url).toContain('onnihanski.github.io/BassFXGen/#v2/');
    expect(style.data.why.length).toBeGreaterThan(0);
    // Same seed, same tone.
    expect((await s.call('suggest_tone', { pedal: 'b2four', from: 'style', genre: 'funk', seed: 7 })).data.link).toBe(style.data.link);
    const words = await s.call('suggest_tone', { pedal: 'g2four', from: 'describe', text: 'crunchy 70s rock with a bit of delay' });
    expect(words.isError).toBe(false);
    expect(words.data.pedal).toBe('g2four');
    expect((await s.call('suggest_tone', { pedal: 'g2four', from: 'random' })).isError).toBe(false);
    const near = await s.call('suggest_tone', { pedal: 'b2four', from: 'vary', link: style.data.link, distance: 'nudge' });
    expect(near.isError).toBe(false);
    expect((await s.call('suggest_tone', { pedal: 'b2four', from: 'style', genre: 'polka-core' })).isError).toBe(true);
  });

  test("check snaps Claude's own chain to the pedal's steps and refuses what doesn't fit", async () => {
    const ok = await s.call('suggest_tone', {
      pedal: 'b2four',
      from: 'check',
      slots: [{ effect: 'DELAY', values: { TIME: 1234, MODE: 'SHORT', REPEAT: 30, MIX: 250 } }],
    });
    expect(ok.isError).toBe(false);
    expect(ok.data.slots[0].values).toMatchObject({ TIME: 1230, MODE: 'LONG', MIX: 100 });
    expect(ok.data.notes.join(' ')).toContain('TIME: 1234 → 1230');
    const bad = await s.call('suggest_tone', {
      pedal: 'b2four',
      from: 'check',
      slots: [
        { effect: 'Moon Fuzz 9000', values: {} },
        { effect: 'delay', values: { TIME: 300 } },
      ],
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('no effect "Moon Fuzz 9000"');
    expect(bad.text).toContain('missing MODE');
  });
});

describe('get_tones and set_tones', () => {
  test('saves a whole-song tone and a section tone, with history, revision checks and cleanup', async () => {
    const id = await song();
    const empty = await s.call('get_tones', { id });
    expect(empty.data).toMatchObject({ tonesRevision: 0, tones: [], tracks: [] });
    expect(empty.data.songSections.map((x: any) => x.key)).toEqual(['loop', 'end']);

    const clean = (await s.call('suggest_tone', { pedal: 'b2four', from: 'style', genre: 'funk', seed: 1 })).data.link;
    const dirt = (await s.call('suggest_tone', { pedal: 'b2four', from: 'describe', text: 'dirty fuzz', seed: 2 })).data.link;
    const set = await s.call('set_tones', {
      id,
      baseRevision: 0,
      changes: [
        { track: 'bass', tone: { name: 'Funk Clean', link: clean } },
        { track: 'bass', section: 'end', tone: { name: 'Fuzz Out', link: `https://onnihanski.github.io/BassFXGen/#${dirt}` } },
      ],
    });
    expect(set.isError).toBe(false);
    expect(set.data.tonesRevision).toBe(1);
    const file = JSON.parse(readFileSync(join(root, 'library', id, 'tones.json'), 'utf8'));
    expect(file).toMatchObject({ format: 'fretline.tones', revision: 1, updatedBy: 'claude' });
    expect(file.tracks.bass).toEqual({ default: 'funk-clean', sections: { end: 'fuzz-out' }, slot: null });
    expect(file.tones['fuzz-out'].link).toBe(dirt);

    // A stale revision is refused; unknown tracks and sections are named.
    expect((await s.call('set_tones', { id, baseRevision: 0, changes: [{ track: 'bass', tone: null }] })).data.code).toBe('E_CONFLICT');
    const badTrack = await s.call('set_tones', { id, baseRevision: 1, changes: [{ track: 'gtr', tone: 'funk-clean' }] });
    expect(badTrack.text).toContain('Tracks: bass (');
    expect(
      (await s.call('set_tones', { id, baseRevision: 1, changes: [{ track: 'bass', section: 'bridge', tone: 'funk-clean' }] })).isError,
    ).toBe(true);
    expect(
      (await s.call('set_tones', { id, baseRevision: 1, changes: [{ track: 'bass', tone: { name: 'X', link: 'v2/b2four/nope:1' } }] }))
        .isError,
    ).toBe(true);

    // The end section goes back to the whole-song tone: Fuzz Out plays nowhere, so it goes.
    const cleared = await s.call('set_tones', { id, baseRevision: 1, changes: [{ track: 'bass', section: 'end', tone: null }] });
    expect(cleared.data.tonesRevision).toBe(2);
    expect(Object.keys(cleared.data.tones)).toEqual(['funk-clean']);
    expect(readdirSync(join(root, 'library', id, 'tones-history'))).toEqual(['1.json']);

    const read = await s.call('get_tones', { id });
    expect(read.data.tonesRevision).toBe(2);
    expect(read.data.tones[0]).toMatchObject({ id: 'funk-clean', name: 'Funk Clean', pedal: 'b2four' });
    expect(read.text).toContain('Bass: whole song funk-clean');
  });

  test('defaults to the open song, and says so when none is open', async () => {
    expect((await s.call('get_tones', {})).text).toContain('No song is open');
    expect(existsSync(join(root, 'library'))).toBe(false);
  });
});

describe('prompts', () => {
  test('pedal_tones and the write_song tone step', async () => {
    const p = await s.client.getPrompt({ name: 'pedal_tones', arguments: { feel: 'warm' } });
    const text = (p.messages[0]!.content as { text: string }).text;
    expect(text).toContain('get_tones');
    expect(text).toContain('suggest_tone');
    const w = await s.client.getPrompt({ name: 'write_song', arguments: { style: 'funk', pedal: 'B2 FOUR' } });
    expect((w.messages[0]!.content as { text: string }).text).toContain('Pedal tones (B2 FOUR)');
    const plain = await s.client.getPrompt({ name: 'write_song', arguments: { style: 'funk' } });
    expect((plain.messages[0]!.content as { text: string }).text).not.toContain('Pedal tones');
  });
});
