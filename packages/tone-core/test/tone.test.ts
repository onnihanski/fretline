import { expect, test } from 'bun:test';
import {
  bassFxGenUrl,
  checkTone,
  explainTone,
  GAIN_CAP,
  generateTone,
  knobSummary,
  knobValueLine,
  knobValues,
  LEARN_SOURCES,
  learnEffect,
  learnKnob,
  lockSlot,
  pedalData,
  pedalForTrackKind,
  randomTone,
  setKnob,
  toneFromLink,
  toneToLink,
  toneToText,
  varyTone,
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

test('vary keeps locked slots and stays on the pedal', () => {
  const start = lockSlot(generateTone({ pedal: 'b2four', seed: 8, genre: 'rock' }), 0, true);
  for (const distance of ['nudge', 'vary', 'shake'] as const) {
    const near = varyTone({ recipe: start, seed: 21, distance });
    expect(near.slots[0]).toEqual(start.slots[0]!);
    expect(checkTone(near)).toEqual([]);
  }
});

test('setKnob snaps to real steps, keeps delay MODE in step and marks the tone edited', () => {
  const recipe: Recipe = {
    pedal: 'b2four',
    seed: 1,
    slots: [{ effectId: 'delay', name: 'DELAY', category: 'DELAY', values: { TIME: 300, MODE: 'SHORT', REPEAT: 30, MIX: 30 } }],
  };
  const long = setKnob(recipe, 0, 'TIME', 1234);
  expect(long.slots[0]!.values).toMatchObject({ TIME: 1230, MODE: 'LONG' });
  expect(long.edited).toBe(true);
  expect(recipe.slots[0]!.values.TIME).toBe(300);
  expect(setKnob(recipe, 0, 'MIX', 250).slots[0]!.values.MIX).toBe(100);
  expect(() => setKnob(recipe, 0, 'MODE', 'MEDIUM')).toThrow("can't be");
  expect(() => setKnob(recipe, 3, 'MIX', 1)).toThrow('no knob');
  expect(knobValues('b2four', 'delay', 'MODE')).toEqual(['SHORT', 'LONG']);
  expect(knobValues('b2four', 'delay', 'TIME', { MODE: 'LONG' })[0]).toBe(600);
});

test('learn texts carry their source, and knob values read in words', () => {
  const effect = pedalData('b2four').effects[0]!;
  const help = learnEffect('b2four', effect.id);
  expect(help?.text).toBeTruthy();
  expect(LEARN_SOURCES[help!.source]).toBeTruthy();
  expect(knobValueLine('b2four', 'delay', 'MIX', 5)).toMatch(/^5 of 0–100: very low\./);
  expect(knobValueLine('b2four', 'delay', 'MODE', 'LONG')).toBeNull();
  expect(knobValueLine('b2four', 'nope', 'MIX', 5)).toBeNull();
});

test('knobSummary describes real steps for Claude', () => {
  const param = (effect: string, knob: string, pedal: 'b2four' | 'g2four' = 'b2four') =>
    pedalData(pedal)
      .effectsById.get(effect)!
      .params.find((p) => p.name === knob)!;
  expect(knobSummary(param('delay', 'MIX'))).toBe('0–100');
  expect(knobSummary(param('delay', 'MODE'))).toBe('[SHORT|LONG]');
  expect(knobSummary(param('delay', 'TIME'))).toBe('1–599 when MODE SHORT; 600–4000 step 10 when MODE LONG');
  expect(knobSummary(param('bass-parametric-eq', 'Q'))).toBe('0.5–5 step 0.1, 5.5–16 step 0.5');
  expect(knobSummary(param('dual-delay', 'TIMEA'))).toBe('0–600, 610–1490 step 10');
});
