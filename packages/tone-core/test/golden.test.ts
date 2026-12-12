// The same seed must give the same tone here as in BassFXGen. BassFXGen's own golden recipes
// (copied with it) are the reference: first its own cases run under Bun, then tone-core's wrappers
// are checked against the matching entries.
import { expect, test } from 'bun:test';
import { goldenCases, goldenOf } from '../../../vendor/bassfxgen/tests/helpers/golden.js';
import golden from '../../../vendor/bassfxgen/tests/fixtures/golden-recipes.json';
import { describeTone, generateTone, randomTone, styleOptions, TONE_PEDALS } from '../src/index.ts';

const fixture = golden as Record<string, unknown>;
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));

test("BassFXGen's golden recipes come out the same under Bun", () => {
  const cases = goldenCases() as { name: string; run: () => unknown }[];
  expect(cases.length).toBe(Object.keys(fixture).length);
  for (const c of cases) expect({ [c.name]: goldenOf(c.run()) }).toEqual({ [c.name]: fixture[c.name] });
});

test('randomTone matches BassFXGen for the same seed', () => {
  for (const pedal of TONE_PEDALS) {
    for (let seed = 1; seed <= 12; seed++) {
      expect(plain(randomTone({ pedal, seed }))).toEqual(fixture[`${pedal} random ${seed}`]);
    }
  }
});

test('generateTone matches BassFXGen for every genre', () => {
  for (const pedal of TONE_PEDALS) {
    const { genres, playingStyles, tones } = styleOptions(pedal);
    genres.forEach((genre, i) => {
      for (const seed of [1, 2]) {
        expect(plain(generateTone({ pedal, seed, genre: genre.id }))).toEqual(fixture[`${pedal} style ${genre.id} ${seed}`]);
      }
      const playingStyle = playingStyles[i % playingStyles.length]!.id;
      const tone = tones[i % tones.length]!.id;
      expect(plain(generateTone({ pedal, seed: 3, genre: genre.id, playingStyle, tone }))).toEqual(
        fixture[`${pedal} style ${genre.id}/${playingStyle}/${tone} 3`],
      );
    });
  }
});

test('describeTone matches BassFXGen', () => {
  for (const pedal of TONE_PEDALS) {
    for (const text of [
      'warm 80s chorus',
      'dirty punk with lots of gain',
      'funky slap with envelope filter and no reverb',
      'spacey ambient',
    ]) {
      expect(plain(describeTone({ pedal, seed: 7, text }).recipe)).toEqual(fixture[`${pedal} describe "${text}" 7`]);
    }
  }
});
