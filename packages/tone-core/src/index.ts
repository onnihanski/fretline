/**
 * Pedal tones for Zoom B2 FOUR (bass) and G2 FOUR (guitar): a typed wrapper around BassFXGen's
 * generator, Describe mode, explanations and share links, copied unchanged into
 * vendor/bassfxgen/ (docs/pedal-tones, ADR fork-0001). Pure: no DOM, no files, no timers, so it
 * runs in the app's WebView and in the MCP server alike.
 *
 * The same pedal, inputs and seed always give the same recipe as BassFXGen, so a tone made here
 * opens in BassFXGen (and the other way round) as the same patch.
 */
import { generateFromStyle, generateRandom, GAIN_CAP, recipeToText } from '../../../vendor/bassfxgen/js/generator.js';
import { recipeFromDescription } from '../../../vendor/bassfxgen/js/describe.js';
import { explainRecipe } from '../../../vendor/bassfxgen/js/explain.js';
import { explainEffect, explainKnob } from '../../../vendor/bassfxgen/js/learn.js';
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

/** Learn texts: what an effect does, and what one of its knobs does. */
export function learnEffect(pedalId: TonePedalId, effectId: string): unknown {
  const effect = pedalData(pedalId).effectsById.get(effectId);
  return effect ? explainEffect(learnData, effect) : null;
}

export function learnKnob(pedalId: TonePedalId, effectId: string, knob: string): unknown {
  const effect = pedalData(pedalId).effectsById.get(effectId);
  const param = effect?.params.find((p) => p.name === knob);
  return effect && param ? explainKnob(learnData, effect, param) : null;
}

export * from './tones-file.ts';
