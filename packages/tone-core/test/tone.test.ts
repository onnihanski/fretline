import { expect, test } from 'bun:test';
import {
  bassFxGenUrl,
  checkTone,
  explainTone,
  GAIN_CAP,
  generateTone,
  learnKnob,
  pedalData,
  pedalForTrackKind,
  randomTone,
  toneFromLink,
  toneToLink,
  toneToText,
  type Recipe,
} from '../src/index.ts';

const gainKnobs = ['GAIN', 'DRIVE', 'FUZZ', 'SUSTAIN', 'BOOST', 'DIST'];

test('every generated tone fits its pedal, and generated gain stays at the cap or below', () => {
  for (const pedal of ['b2four', 'g2four'] as const) {
    for (let seed = 1; seed <= 200; seed++) {
      const recipe = randomTone({ pedal, seed });
      expect(checkTone(recipe)).toEqual([]);
      for (const slot of recipe.slots) {
        const effect = pedalData(pedal).effectsById.get(slot.effectId)!;
        for (const p of effect.params) {
          if (gainKnobs.includes(p.name) && p.type === 'range' && p.min! <= GAIN_CAP)
            expect(slot.values[p.name] as number).toBeLessThanOrEqual(GAIN_CAP);
        }
      }
    }
  }
});

test('track kinds map to pedals', () => {
  expect(pedalForTrackKind('bass')).toBe('b2four');
  expect(pedalForTrackKind('guitar')).toBe('g2four');
  expect(pedalForTrackKind('drums')).toBeNull();
});

test('checkTone names what keeps a tone off the pedal', () => {
  const recipe = generateTone({ pedal: 'b2four', seed: 5, genre: 'rock' });
  const first = recipe.slots[0]!;
  const broken: Recipe = { ...recipe, slots: [{ ...first, effectId: 'no-such-effect' }, ...recipe.slots.slice(1)] };
  expect(checkTone(broken).join(' ')).toContain('unknown effect no-such-effect');
  const tooMany: Recipe = { ...recipe, slots: Array(6).fill(first) };
  expect(checkTone(tooMany).join(' ')).toContain('too many effects');
  expect(checkTone({ ...recipe, pedal: 'ms100' as never })).toEqual(['unknown pedal: ms100']);
});

test('links round-trip and open in BassFXGen', () => {
  const recipe = { ...generateTone({ pedal: 'g2four', seed: 11, genre: 'blues' }), patchName: 'Blues lead', level: 80 };
  const link = toneToLink(recipe);
  expect(link.startsWith('v2/g2four/n=Blues%20lead/l=80/s=11/')).toBe(true);
  const back = toneFromLink(`#${link}`);
  if (!('recipe' in back)) throw new Error(back.error);
  expect(back.recipe.slots.map((s) => [s.effectId, s.values])).toEqual(recipe.slots.map((s) => [s.effectId, s.values]));
  expect(toneToLink(back.recipe)).toBe(link);
  expect(bassFxGenUrl(link)).toBe(`https://onnihanski.github.io/BassFXGen/#${link}`);
});

test('bad links give a sentence, not a throw', () => {
  expect(toneFromLink('v2/ms60bplus/x:1')).toEqual({ error: "it is for a pedal tones don't support yet (ms60bplus)" });
  expect('error' in toneFromLink('hello')).toBe(true);
  expect('error' in toneFromLink('v2/b2four/no-such-effect:1,2')).toBe(true);
});

test('text, explanation and learn texts', () => {
  const recipe = generateTone({ pedal: 'b2four', seed: 2, genre: 'funk', playingStyle: 'slap' });
  const text = toneToText(recipe);
  for (const slot of recipe.slots) expect(text).toContain(slot.name);
  const why = explainTone(recipe);
  expect(why.reasons.length).toBeGreaterThan(0);
  expect(why.caveat).toContain('not a promise');
  const slot = recipe.slots[0]!;
  const knob = Object.keys(slot.values)[0]!;
  expect(learnKnob('b2four', slot.effectId, knob)).not.toBeNull();
});
