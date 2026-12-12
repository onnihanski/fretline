import { expect, test } from 'bun:test';
import {
  emptyTones,
  generateTone,
  isEmptyTones,
  nextRevision,
  parseTones,
  putTone,
  removeTone,
  serializeTones,
  setTrackSlot,
  setTrackTone,
  toneAt,
  toneIdFor,
  toneRecipe,
  toneToLink,
} from '../src/index.ts';

const clean = toneToLink({ ...generateTone({ pedal: 'b2four', seed: 1, genre: 'soul', tone: 'warm' }), patchName: 'Round clean' });
const gritty = toneToLink({ ...generateTone({ pedal: 'b2four', seed: 2, genre: 'rock', tone: 'dirty' }), patchName: 'Gritty' });

function sample() {
  let f = emptyTones();
  f = putTone(f, 'clean', 'Round clean', clean);
  f = putTone(f, 'gritty', 'Gritty', gritty);
  f = setTrackTone(f, 'bass', 'clean');
  f = setTrackTone(f, 'bass', 'gritty', 'chorus');
  return f;
}

test('a song with no tones file has an empty one, and empty is recognised', () => {
  expect(parseTones(undefined)).toEqual({ file: emptyTones(), problems: [] });
  expect(isEmptyTones(emptyTones())).toBe(true);
  expect(isEmptyTones(sample())).toBe(false);
});

test('tones per track and section, with the default everywhere else', () => {
  const f = sample();
  expect(toneAt(f, 'bass', 'verse')).toBe('clean');
  expect(toneAt(f, 'bass', 'chorus')).toBe('gritty');
  expect(toneAt(f, 'bass')).toBe('clean');
  expect(toneAt(f, 'gtr', 'chorus')).toBeNull();
  expect(toneRecipe(f, 'gritty')?.patchName).toBe('Gritty');
  expect(toneRecipe(f, 'nope')).toBeNull();
});

test('round-trips through JSON text unchanged', () => {
  const f = nextRevision(setTrackSlot(sample(), 'bass', 22), 'claude');
  const back = parseTones(JSON.parse(serializeTones(f)));
  expect(back.problems).toEqual([]);
  expect(back.file).toEqual(f);
  expect(back.file.revision).toBe(1);
  expect(back.file.updatedBy).toBe('claude');
});

test('edits copy the file and never change the one passed in', () => {
  const f = sample();
  const before = serializeTones(f);
  setTrackTone(f, 'bass', null, 'chorus');
  removeTone(f, 'clean');
  setTrackSlot(f, 'bass', 3);
  expect(serializeTones(f)).toBe(before);
});

test('removing a tone clears every place that plays it', () => {
  const f = removeTone(sample(), 'gritty');
  expect(f.tones.gritty).toBeUndefined();
  expect(f.tracks.bass!.sections).toEqual({});
  expect(toneAt(f, 'bass', 'chorus')).toBe('clean');
});

test('edits refuse what would make a bad file', () => {
  expect(() => putTone(emptyTones(), 'Bad Id', 'x', clean)).toThrow('tone id');
  expect(() => putTone(emptyTones(), 'x', 'x', 'v2/b2four/no-such-effect:1')).toThrow("can't be opened");
  expect(() => setTrackTone(emptyTones(), 'bass', 'missing')).toThrow('unknown tone');
  expect(() => setTrackSlot(emptyTones(), 'bass', 300)).toThrow('slot');
});

test('a damaged file keeps what can be read and says what was left out', () => {
  const { file, problems } = parseTones({
    format: 'fretline.tones',
    version: 1,
    tones: { clean: { name: 'Round clean', link: clean }, 'Bad!': { link: clean }, broken: { link: 'v2/b2four/zzz:1' }, nolink: {} },
    tracks: { bass: { default: 'clean', sections: { chorus: 'broken', verse: 'clean' }, slot: 999 }, '': { default: 'clean' } },
  });
  expect(Object.keys(file.tones)).toEqual(['clean']);
  expect(file.tracks.bass).toEqual({ default: 'clean', sections: { verse: 'clean' }, slot: null });
  expect(problems.length).toBe(6);
  expect(problems.join('\n')).toContain('tone "broken": the link can\'t be opened');
});

test('other files and newer versions are refused whole', () => {
  expect(parseTones({ format: 'fretline.song' }).problems).toEqual(['not a Fretline tones file']);
  expect(parseTones({ format: 'fretline.tones', version: 2 }).problems).toEqual(['the tones file was made by a newer Fretline']);
});

test('tone ids are made from names and never collide', () => {
  const f = sample();
  expect(toneIdFor(f, 'Gritty SVT!')).toBe('gritty-svt');
  expect(toneIdFor(f, 'Gritty')).toBe('gritty-2');
  expect(toneIdFor(f, '123')).toBe('tone');
  expect(toneIdFor(f, 'Äänekäs')).toBe('aanekas');
});
