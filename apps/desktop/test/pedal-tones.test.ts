// Fork: tones.json in the app (docs/pedal-tones): stored per song, and carried in share bundles.
import { expect, test } from 'bun:test';
import { emptyTones, generateTone, putTone, setTrackTone, toneAt, toneToLink } from '@fretline/tone-core';
import { buildBundle, openBundle, readBundle } from '../src/library/bundle.ts';
import { MemoryStore } from '../src/settings/settings.ts';
import { SongTones, tonesKey } from '../src/tone/songTones.ts';

const link = toneToLink(generateTone({ pedal: 'b2four', seed: 4, genre: 'funk' }));
const song = { fileName: 'song.json', bytes: new TextEncoder().encode('{"format":"fretline.song"}'), title: 'Groove' };

test('a song without tones loads an empty file and shares none', async () => {
  const tones = new SongTones(new MemoryStore());
  expect(await tones.load('S1')).toEqual({ file: emptyTones(), problems: [] });
  expect(await tones.bundleText('S1')).toBeNull();
});

test('saving stamps the next revision and who wrote it', async () => {
  const store = new MemoryStore();
  const tones = new SongTones(store);
  const file = setTrackTone(putTone(emptyTones(), 'funk', 'Funk', link), 'bass', 'funk');
  expect((await tones.save('S1', file)).revision).toBe(1);
  expect(await tones.save('S1', (await tones.load('S1')).file, 'claude')).toMatchObject({ revision: 2, updatedBy: 'claude' });
  expect(store.data.has(tonesKey('S1'))).toBe(true);
  expect(toneAt((await tones.load('S1')).file, 'bass')).toBe('funk');
});

test('tones travel in a bundle and arrive with the imported song', async () => {
  const from = new SongTones(new MemoryStore());
  await from.save('S1', setTrackTone(putTone(emptyTones(), 'funk', 'Funk', link), 'bass', 'funk'));
  const bundle = buildBundle({ song, takes: null, audio: new Map(), tones: await from.bundleText('S1') });

  const opened = await openBundle(bundle);
  const to = new SongTones(new MemoryStore());
  expect(await to.importBundleText('NEW', opened.tones)).toEqual([]);
  const { file } = await to.load('NEW');
  expect(toneAt(file, 'bass')).toBe('funk');
  expect(file.tones.funk!.link).toBe(link);
});

test('a bundle without tones, or with a broken tones.json, still imports', async () => {
  const plain = await readBundle(buildBundle({ song, takes: null, audio: new Map() }));
  expect(plain.tones).toBeNull();
  const tones = new SongTones(new MemoryStore());
  expect(await tones.importBundleText('A', plain.tones)).toEqual([]);
  expect(await tones.importBundleText('B', '{not json')).toEqual(["the song's tones.json is not valid JSON"]);
  expect(await tones.importBundleText('C', '{"format":"fretline.tones","version":9}')).toEqual([
    'the tones file was made by a newer Fretline',
  ]);
  expect((await tones.load('B')).file).toEqual(emptyTones());
});
