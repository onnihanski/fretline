/**
 * Pedal tones for Zoom B2 FOUR (bass) and G2 FOUR (guitar): a typed wrapper around BassFXGen's
 * generator, Describe mode, explanations and share links, copied unchanged into
 * vendor/bassfxgen/ (docs/pedal-tones, ADR fork-0001). Pure: no DOM, no files, no timers, so it
 * runs in the app's WebView and in the MCP server alike.
 *
 * The same pedal, inputs and seed always give the same recipe as BassFXGen, so a tone made here
 * opens in BassFXGen (and the other way round) as the same patch.
 */
import {
  generateFromStyle,
  generateNear,
  generateRandom,
  GAIN_CAP,
  NEAR_DISTANCES,
  recipeToText,
} from '../../../vendor/bassfxgen/js/generator.js';
import { gridOf, linkValues, snapToGrid } from '../../../vendor/bassfxgen/js/param-grid.js';
import { recipeFromDescription } from '../../../vendor/bassfxgen/js/describe.js';
import { explainRecipe } from '../../../vendor/bassfxgen/js/explain.js';
import { describeValue, explainEffect, explainKnob, SOURCE_LABELS } from '../../../vendor/bassfxgen/js/learn.js';
import { PEDALS } from '../../../vendor/bassfxgen/js/pedals.js';
import { validateChain } from '../../../vendor/bassfxgen/js/rules.js';
import { encodeRecipe, decodeRecipe, linkPedalId } from '../../../vendor/bassfxgen/js/link-codec.js';
import { randomSeed } from '../../../vendor/bassfxgen/js/random.js';
import b2Effects from '../../../vendor/bassfxgen/vendor/msplus-kit/data/b2four/effects.json';
import g2Effects from '../../../vendor/bassfxgen/vendor/msplus-kit/data/g2four/effects.json';
import b2Styles from '../../../vendor/bassfxgen/data/styles.json';
import g2Styles from '../../../vendor/bassfxgen/data/g2four-styles.json';
import toneWords from '../../../vendor/bassfxgen/data/tone-words.json';
import learnData from '../../../vendor/bassfxgen/data/learn.json';

/** Pedals that tones can be made for. The MS-60B+ is left out until a song asks for it. */
export const TONE_PEDALS = ['b2four', 'g2four'] as const;
export type TonePedalId = (typeof TONE_PEDALS)[number];

export { GAIN_CAP };

export interface Param {
  name: string;
  type: 'range' | 'list';
  min?: number;
  max?: number;
  decimals?: number;
  values?: string[];
  /** Real steps that depend on another knob (delay TIME follows MODE). */
  stepsByMode?: { param: string } & Record<string, unknown>;
}

export interface Effect {
  id: string;
  name: string;
  category: string;
  params: Param[];
  addon?: boolean;
}

export interface Slot {
  effectId: string;
  name: string;
  category: string;
  values: Record<string, number | string>;
  locked?: boolean;
  off?: boolean;
}

/** A recipe as BassFXGen makes it. Extra fields (style, description, …) pass through untouched. */
export interface Recipe {
  pedal: TonePedalId;
  seed: number | null;
  slots: Slot[];
  patchName?: string;
  level?: number;
  edited?: boolean;
  style?: { genre?: string; playingStyle?: string | null; tone?: string | null; label?: string; description?: string };
  [extra: string]: unknown;
}

export interface StyleOption {
  id: string;
  label: string;
}

interface StyleFile {
  genres: StyleOption[];
  playingStyles: StyleOption[];
  tones: StyleOption[];
}

/** The pedal's profile as msplus-kit and BassFXGen define it (limits, order, instrument). */
export type PedalProfile = (typeof PEDALS)[TonePedalId];

export interface PedalData {
  pedal: PedalProfile;
  effects: Effect[];
  effectsById: Map<string, Effect>;
  styles: StyleFile;
}

const RAW: Record<TonePedalId, { effects: Effect[]; styles: StyleFile }> = {
  b2four: { effects: (b2Effects as { effects: Effect[] }).effects, styles: b2Styles as StyleFile },
  g2four: { effects: (g2Effects as { effects: Effect[] }).effects, styles: g2Styles as StyleFile },
};

const cache = new Map<TonePedalId, PedalData>();

export function isTonePedal(id: unknown): id is TonePedalId {
  return typeof id === 'string' && (TONE_PEDALS as readonly string[]).includes(id);
}

/** Effects, rules and style templates for a pedal. Throws on an unknown pedal id. */
export function pedalData(id: TonePedalId): PedalData {
  if (!isTonePedal(id)) throw new RangeError(`unknown pedal: ${String(id)} (use ${TONE_PEDALS.join(' or ')})`);
  let data = cache.get(id);
  if (!data) {
    const { effects, styles } = RAW[id];
    data = { pedal: PEDALS[id], effects, effectsById: new Map(effects.map((e) => [e.id, e])), styles };
    cache.set(id, data);
  }
  return data;
}

/** The pedal that suits a Fretline track kind: bass → B2 FOUR, guitar → G2 FOUR, else none. */
export function pedalForTrackKind(kind: string): TonePedalId | null {
  if (kind === 'bass') return 'b2four';
  if (kind === 'guitar') return 'g2four';
  return null;
}

/** Style choices for a pedal, as BassFXGen's dropdowns show them. */
export function styleOptions(id: TonePedalId): StyleFile {
  const { styles } = pedalData(id);
  const pick = (list: StyleOption[]) => list.map(({ id: optionId, label }) => ({ id: optionId, label }));
  return { genres: pick(styles.genres), playingStyles: pick(styles.playingStyles), tones: pick(styles.tones) };
}

/** A new random seed, as BassFXGen makes them. */
export function newSeed(): number {
  return randomSeed();
}

export interface CommonOptions {
  /** Ids of the pedal's add-on effects that are installed (G2 FOUR's Handy Guitar Lab add-ons). Default none. */
  installedAddons?: string[];
  /** Also pick PEDAL effects, which need an expression pedal. Default false. */
  includePedal?: boolean;
}

/** Style mode: a chain from BassFXGen's style templates (genre, and optionally playing style and tone). */
export function generateTone(
  options: CommonOptions & { pedal: TonePedalId; seed: number; genre: string; playingStyle?: string | null; tone?: string | null },
): Recipe {
  const { pedal, effects, styles } = pedalData(options.pedal);
  const choice = { genre: options.genre, playingStyle: options.playingStyle ?? null, tone: options.tone ?? null };
  return generateFromStyle(effects, styles, options.seed, choice, {
    pedal,
    installedAddons: options.installedAddons,
    includePedal: options.includePedal,
  }) as Recipe;
}

/** Random mode: any chain that fits the pedal's rules. Locked slots are kept as they are. */
export function randomTone(options: CommonOptions & { pedal: TonePedalId; seed: number; size?: number; locked?: Slot[] }): Recipe {
  const { pedal, effects } = pedalData(options.pedal);
  return generateRandom(effects, options.seed, {
    pedal,
    size: options.size,
    locked: options.locked ?? [],
    installedAddons: options.installedAddons,
    includePedal: options.includePedal,
  }) as Recipe;
}

/** How far Vary moves from the tone it starts from (BassFXGen's "More like this"). */
export type VaryDistance = keyof typeof NEAR_DISTANCES;

/**
 * Vary: a tone close to `recipe`. Locked slots stay as they are; other slots may swap for an
 * effect of the same category and their knobs move a little ('nudge'), more ('vary') or a lot
 * ('shake').
 */
export function varyTone(options: CommonOptions & { recipe: Recipe; seed: number; distance?: VaryDistance }): Recipe {
  const { pedal, effects } = pedalData(options.recipe.pedal);
  return generateNear(effects, options.recipe, options.seed, {
    pedal,
    distance: NEAR_DISTANCES[options.distance ?? 'vary'],
    installedAddons: options.installedAddons,
  }) as Recipe;
}

// The vendored grid helpers are plain JS with `= null` defaults, so TypeScript infers `null`.
type KnobValues = Record<string, number | string>;
const grid = gridOf as (param: unknown, values?: KnobValues | null) => readonly number[];
const snap = snapToGrid as (param: unknown, value: number, values?: KnobValues | null) => number;
const link = linkValues as (effect: unknown, values: KnobValues, changed?: string | null) => KnobValues;

/** The values a knob can really take on the pedal, smallest first (lists: their values). */
export function knobValues(
  pedalId: TonePedalId,
  effectId: string,
  knob: string,
  values: Slot['values'] = {},
): readonly (number | string)[] {
  const param = pedalData(pedalId)
    .effectsById.get(effectId)
    ?.params.find((p) => p.name === knob);
  if (!param) return [];
  return param.type === 'list' ? (param.values ?? []) : grid(param, values);
}

/**
 * Sets one knob by hand: snaps a number to the knob's real steps, keeps linked knobs in step
 * (delay TIME and MODE) and marks the recipe edited, so its link no longer claims a seed.
 * Returns a new recipe; throws a RangeError for an unknown slot, knob or list value.
 */
export function setKnob(recipe: Recipe, slotIndex: number, knob: string, value: number | string): Recipe {
  const slot = recipe.slots[slotIndex];
  const effect = slot && pedalData(recipe.pedal).effectsById.get(slot.effectId);
  const param = effect?.params.find((p) => p.name === knob);
  if (!slot || !effect || !param) throw new RangeError(`no knob ${knob} in slot ${slotIndex + 1}`);
  let next: number | string = value;
  if (param.type === 'list') {
    if (!param.values?.includes(String(value))) throw new RangeError(`${knob} can't be ${value}`);
  } else {
    const n = Number(value);
    if (!Number.isFinite(n)) throw new RangeError(`${knob} needs a number`);
    // A mode-linked knob (delay TIME) snaps against every mode's steps; linkValues then picks the mode.
    next = snap(param, Math.min(param.max!, Math.max(param.min!, n)), param.stepsByMode ? null : slot.values);
  }
  const values = link(effect, { ...slot.values, [knob]: next }, knob);
  const slots = recipe.slots.map((s, i) => (i === slotIndex ? { ...s, values } : s));
  return { ...recipe, slots, edited: true };
}

/**
 * A knob's real values in words, for Claude and docs: "0–100", "0–10 step 0.5", a list
 * "[SHORT|LONG]", parts with their own steps, or one line per mode for mode-linked knobs
 * ("1–599 when MODE SHORT; 600–4000 step 10 when MODE LONG").
 */
export function knobSummary(param: Param): string {
  if (param.type === 'list') return `[${(param.values ?? []).join('|')}]`;
  const round = (x: number) => Math.round(x * 1000) / 1000;
  // Runs of equal steps: [first, last, step].
  const describe = (values: readonly number[]): string => {
    if (values.length < 2) return String(values[0] ?? param.min);
    const runs: [number, number, number][] = [];
    for (let i = 1; i < values.length; i++) {
      const step = round(values[i]! - values[i - 1]!);
      const run = runs[runs.length - 1];
      if (run && run[2] === step && run[1] === values[i - 1]) run[1] = values[i]!;
      else runs.push([values[i - 1]!, values[i]!, step]);
    }
    // A run of one step is two lone values; a run that starts where the last ended starts one step later.
    const out: string[] = [];
    let last: number | null = null;
    for (const [lo, hi, step] of runs) {
      const from = lo === last ? round(lo + step) : lo;
      if (hi - lo <= step + 1e-9) {
        for (const v of [lo, hi]) {
          if (v === last) continue;
          out.push(String(v));
          last = v;
        }
        continue;
      }
      out.push(from === hi ? `${hi}` : `${from}–${hi}${step === 1 ? '' : ` step ${step}`}`);
      last = hi;
    }
    return out.join(', ');
  };
  if (param.stepsByMode) {
    const { param: modeKnob, ...modes } = param.stepsByMode;
    return Object.keys(modes)
      .map((mode) => `${describe(grid(param, { [modeKnob]: mode }))} when ${modeKnob} ${mode}`)
      .join('; ');
  }
  return describe(grid(param, null));
}

/** Locks or unlocks a slot, so Random and Vary keep it. */
export function lockSlot(recipe: Recipe, slotIndex: number, locked: boolean): Recipe {
  return { ...recipe, slots: recipe.slots.map((s, i) => (i === slotIndex ? { ...s, locked } : s)) };
}

export interface DescribedTone {
  recipe: Recipe;
  /** Notes for the user, e.g. an asked-for effect the pedal doesn't have. */
  notes: string[];
}

/** Describe mode: a recipe from words ("warm 80s chorus", "dirty punk with lots of gain"). */
export function describeTone(options: CommonOptions & { pedal: TonePedalId; seed: number; text: string }): DescribedTone {
  const { pedal, effects, styles } = pedalData(options.pedal);
  const { recipe, description } = recipeFromDescription(effects, styles, toneWords, options.seed, options.text, {
    pedal,
    installedAddons: options.installedAddons,
    includePedal: options.includePedal,
  });
  return { recipe: recipe as Recipe, notes: [...((description as { notes?: string[] }).notes ?? [])] };
}

/**
 * Problems that keep a recipe off the pedal: unknown effects, too many effects, a second amp,
 * values out of range or off the knob's steps. Empty means it fits. Any order is allowed, as on
 * the pedal itself.
 */
export function checkTone(recipe: Recipe): string[] {
  if (!isTonePedal(recipe?.pedal)) return [`unknown pedal: ${String(recipe?.pedal)}`];
  if (!Array.isArray(recipe.slots)) return ['slots must be a list'];
  const { pedal, effectsById } = pedalData(recipe.pedal);
  return validateChain(recipe.slots, effectsById, pedal, { checkOrder: false }) as string[];
}

/** The BassFXGen v2 link for a recipe, without '#' (opens in BassFXGen as `…/BassFXGen/#<link>`). */
export function toneToLink(recipe: Recipe): string {
  const problems = checkTone(recipe);
  if (problems.length) throw new RangeError(`the tone doesn't fit the pedal: ${problems.join('; ')}`);
  const { pedal, effectsById } = pedalData(recipe.pedal);
  return encodeRecipe(recipe, effectsById, pedal);
}

/** Reads a BassFXGen v1/v2 link (with or without '#'). */
export function toneFromLink(link: string): { recipe: Recipe } | { error: string } {
  const id = linkPedalId(link);
  if (!isTonePedal(id)) return { error: id ? `it is for a pedal tones don't support yet (${id})` : "it isn't a BassFXGen recipe link" };
  const { pedal, effectsById } = pedalData(id);
  return decodeRecipe(link, effectsById, pedal) as { recipe: Recipe } | { error: string };
}

/** Where a BassFXGen link opens in the browser. */
export const BASSFXGEN_URL = 'https://onnihanski.github.io/BassFXGen/';

export function bassFxGenUrl(link: string): string {
  return `${BASSFXGEN_URL}#${link.replace(/^#/, '')}`;
}

/** The recipe as plain text, one line per effect with every knob ("Copy as text"). */
export function toneToText(recipe: Recipe): string {
  const { pedal, effectsById } = pedalData(recipe.pedal);
  return recipeToText(recipe, effectsById, pedal);
}

export interface Explanation {
  intro: string;
  reasons: { text: string; source: string }[];
  caveat: string;
}

/** "Why it works": the reasons BassFXGen gives for a recipe, from what it knows. */
export function explainTone(recipe: Recipe): Explanation {
  const { pedal, effectsById, styles } = pedalData(recipe.pedal);
  return explainRecipe(recipe, { effectsById, pedal, styles, learn: learnData }) as Explanation;
}

/** A Learn text from BassFXGen's learn.json (meanings paraphrased, never copied from Zoom). */
export interface LearnText {
  text: string;
  /** zoom (Zoom's Effects List, in BassFXGen's words), general, or guess. */
  source: 'zoom' | 'general' | 'guess';
  /** Effects: the category's text, or null. */
  category?: string | null;
  /** Range knobs: hints for the low and high side. */
  low?: string;
  high?: string;
}

/** What a Learn text's source means, as BassFXGen shows it under the text. */
export const LEARN_SOURCES = SOURCE_LABELS as Record<LearnText['source'], string>;

/** Learn texts: what an effect does, and what one of its knobs does. */
export function learnEffect(pedalId: TonePedalId, effectId: string): LearnText | null {
  const effect = pedalData(pedalId).effectsById.get(effectId);
  return effect ? (explainEffect(learnData, effect) as LearnText | null) : null;
}

export function learnKnob(pedalId: TonePedalId, effectId: string, knob: string): LearnText | null {
  const effect = pedalData(pedalId).effectsById.get(effectId);
  const param = effect?.params.find((p) => p.name === knob);
  return effect && param ? (explainKnob(learnData, effect, param) as LearnText | null) : null;
}

/** Where a knob's value sits, in words ("18 of 0–100: low. Clean or slightly warm."), or null. */
export function knobValueLine(pedalId: TonePedalId, effectId: string, knob: string, value: number | string): string | null {
  const effect = pedalData(pedalId).effectsById.get(effectId);
  const param = effect?.params.find((p) => p.name === knob);
  if (!effect || !param) return null;
  return describeValue(explainKnob(learnData, effect, param), param, value) as string | null;
}

export * from './tones-file.ts';
