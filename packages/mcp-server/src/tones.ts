// Fork (docs/pedal-tones phase 1.5, ADR fork-0003): pedal tones for Zoom B2 FOUR / G2 FOUR made by
// BassFXGen. Claude reads a pedal's effects (get_tone_spec), makes or checks a recipe (suggest_tone),
// reads a song's tones (get_tones) and saves them (set_tones) to `library/<id>/tones.json`, which the
// app shows live. Nothing here talks to a pedal.

import {
  bassFxGenUrl,
  checkTone,
  describeTone,
  emptyTones,
  explainTone,
  generateTone,
  isEmptyTones,
  knobSummary,
  newSeed,
  nextRevision,
  parseTones,
  pedalData,
  putTone,
  randomTone,
  removeTone,
  serializeTones,
  setKnob,
  setTrackTone,
  styleOptions,
  TONE_PEDALS,
  toneFromLink,
  toneIdFor,
  toneRecipe,
  toneToLink,
  toneToText,
  varyTone,
  type Recipe,
  type TonePedalId,
  type TonesFile,
} from '@fretline/tone-core';
import type { McpServer } from '@modelcontextprotocol/server';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import * as z from 'zod/v4';
import type { ServerContext } from './context.ts';
import { ToolError } from './errors.ts';
import { atomicWrite, readJson } from './fs.ts';
import { songDir } from './paths.ts';
import { fail, guard, ok } from './result.ts';
import { readAppStatus } from './runtime.ts';

const TONES_FILE = 'tones.json';
const HISTORY = 'tones-history';
const HISTORY_KEEP = 20;

/** The fork's tools, kept apart in the tool-list size budget (test/tones.test.ts). */
export const TONE_TOOLS = ['get_tone_spec', 'suggest_tone', 'get_tones', 'set_tones'];

const PEDAL_NAMES: Record<TonePedalId, string> = { b2four: 'B2 FOUR', g2four: 'G2 FOUR' };
const pedal = z.enum(TONE_PEDALS).describe('b2four = B2 FOUR (bass), g2four = G2 FOUR (guitar)');
const songId = z.string().describe('Song id; default: the open song');

// ── Reading and writing tones.json (same rules as the app's Rust side, src-tauri/src/tones.rs) ──

export async function readTones(root: string, id: string): Promise<{ file: TonesFile; problems: string[]; exists: boolean }> {
  const raw = await readJson<unknown>(join(songDir(root, id), TONES_FILE));
  if (raw === undefined) return { file: emptyTones(), problems: [], exists: false };
  return { ...parseTones(raw), exists: true };
}

/** Writes tones.json, first copying the file it replaces to tones-history/<revision>.json (newest 20 kept). */
export async function writeTones(root: string, id: string, file: TonesFile): Promise<void> {
  const dir = songDir(root, id);
  const old = await readJson<{ revision?: unknown }>(join(dir, TONES_FILE));
  if (old && typeof old.revision === 'number') {
    await atomicWrite(join(dir, HISTORY, `${old.revision}.json`), `${JSON.stringify(old, null, 2)}\n`);
    const revs = (await readdir(join(dir, HISTORY)).catch(() => [] as string[]))
      .map((n) => Number(n.replace(/\.json$/, '')))
      .filter((n) => Number.isInteger(n))
      .sort((a, b) => a - b);
    for (const r of revs.slice(0, Math.max(0, revs.length - HISTORY_KEEP))) await rm(join(dir, HISTORY, `${r}.json`), { force: true });
  }
  await atomicWrite(join(dir, TONES_FILE), serializeTones(file));
}

// ── Song facts: which tracks and sections a tone can go on ──

interface SongShape {
  title: string;
  json: boolean;
  tracks: { key: string; name: string; kind?: string }[];
  sections: { key: string; name: string }[];
}

async function songShape(ctx: ServerContext, id: string): Promise<SongShape> {
  const s = await ctx.lib.get(id);
  if (s.kind !== 'json') return { title: String(s.meta.title ?? id), json: false, tracks: [], sections: [] };
  return {
    title: s.song.meta?.title ?? id,
    json: true,
    tracks: (s.song.tracks ?? []).map((t) => ({ key: t.id, name: t.name, kind: t.kind })),
    sections: (s.song.sections ?? []).map((x) => ({ key: x.id, name: x.name ?? x.id })),
  };
}

async function resolveSong(ctx: ServerContext, id: string | undefined): Promise<string> {
  if (id) return id;
  const open = (await readAppStatus(ctx.root, ctx.now().getTime())).openSongId;
  if (!open) throw new ToolError('E_INVALID', 'No song is open in Fretline. Pass id (from list_songs).');
  return open;
}

// ── Recipes ──

function recipeData(recipe: Recipe) {
  const link = toneToLink(recipe);
  return {
    pedal: recipe.pedal,
    slots: recipe.slots.map((s) => ({ effect: s.effectId, name: s.name, category: s.category, values: s.values })),
    link,
    url: bassFxGenUrl(link),
  };
}

/** A hand-written chain: effects by id or name, every knob given; values snap to the pedal's steps. */
function recipeFromSlots(
  pedalId: TonePedalId,
  slots: { effect: string; values: Record<string, number | string> }[],
): { recipe: Recipe; notes: string[]; problems: string[] } {
  const { effects, effectsById } = pedalData(pedalId);
  const problems: string[] = [];
  const notes: string[] = [];
  let recipe: Recipe = { pedal: pedalId, seed: null, edited: true, slots: [] };
  slots.forEach((s, i) => {
    const want = s.effect.trim();
    const effect = effectsById.get(want) ?? effects.find((e) => e.name.toLowerCase() === want.toLowerCase());
    if (!effect) return problems.push(`slot ${i + 1}: no effect "${want}" on the ${PEDAL_NAMES[pedalId]} (get_tone_spec lists them)`);
    const missing = effect.params.filter((p) => s.values[p.name] === undefined).map((p) => p.name);
    const extra = Object.keys(s.values).filter((k) => !effect.params.some((p) => p.name === k));
    if (missing.length) problems.push(`slot ${i + 1} ${effect.name}: give every knob (missing ${missing.join(', ')})`);
    if (extra.length) problems.push(`slot ${i + 1} ${effect.name}: no knob ${extra.join(', ')}`);
    if (missing.length || extra.length) return;
    // Start from the given values, then set each knob so it snaps to a real step. Lists go first, so a
    // number linked to a list (delay TIME and MODE) wins: TIME 1234 with MODE SHORT becomes 1230, LONG.
    const index = recipe.slots.length;
    recipe = {
      ...recipe,
      slots: [...recipe.slots, { effectId: effect.id, name: effect.name, category: effect.category, values: { ...s.values } }],
    };
    const ordered = [...effect.params.filter((p) => p.type === 'list'), ...effect.params.filter((p) => p.type !== 'list')];
    for (const p of ordered) {
      const given = s.values[p.name]!;
      try {
        recipe = setKnob(recipe, index, p.name, given);
      } catch (e) {
        problems.push(`slot ${i + 1} ${effect.name}: ${(e as Error).message}`);
        continue;
      }
      const now = recipe.slots[index]!.values[p.name];
      if (now !== given) notes.push(`${effect.name} ${p.name}: ${given} → ${now} (the pedal's nearest step)`);
    }
  });
  return { recipe, notes, problems };
}

function slotsInput() {
  return z
    .array(
      z.object({
        effect: z.string().describe('id or name'),
        values: z.record(z.string(), z.union([z.number(), z.string()])).describe('every knob'),
      }),
    )
    .min(1)
    .max(7);
}

const playing = (file: TonesFile) =>
  new Set(
    Object.values(file.tracks)
      .flatMap((t) => [t.default, ...Object.values(t.sections)])
      .filter((x): x is string => !!x),
  );

export function registerToneTools(server: McpServer, ctx: ServerContext) {
  const { log, root } = ctx;

  server.registerTool(
    'get_tone_spec',
    {
      title: 'Get a Zoom pedal’s effects',
      description:
        "Lists a Zoom B2 FOUR (bass) or G2 FOUR (guitar) pedal's effects with every knob's real values, the chain rules and the style choices. " +
        'Call it before writing a tone by hand for suggest_tone. Effect and knob names are exactly as on the pedal; never invent effects, knobs or values.',
      inputSchema: z.object({ pedal, category: z.string().optional().describe('Only this category, e.g. DRIVE') }),
      annotations: { readOnlyHint: true },
    },
    async ({ pedal: id, category }) =>
      guard(log, 'get_tone_spec', async () => {
        const { pedal: p, effects } = pedalData(id);
        const styles = styleOptions(id);
        const cat = category?.toUpperCase();
        const shown = effects.filter((e) => !cat || e.category === cat);
        if (!shown.length) return fail('E_INVALID', `No ${category} effects. Categories: ${p.categoryOrder.join(', ')}.`);
        const caps = Object.entries(p.maxPerCategory as Record<string, number>)
          .map(([c, n]) => `${n} ${c}`)
          .join(', ');
        const lines = [
          `# ${PEDAL_NAMES[id]} (${p.instrument})`,
          `Up to ${p.maxEffects} effects per patch, at most ${caps}. PEDAL effects need an expression pedal: leave them out unless asked.`,
          `Usual order: ${p.categoryOrder.join(' → ')} (any order works on the pedal).`,
          'Knob values: a range lists its real steps (1 unless a step is given); a list in [..] takes one of its values; give every knob.',
          'Gain-type knobs (GAIN, DRIVE, FUZZ, SUSTAIN, BOOST, DIST) above about 25 get noisy.',
          `Styles for suggest_tone: genres ${styles.genres.map((g) => g.id).join(', ')}; playing styles ${styles.playingStyles.map((g) => g.id).join(', ')}; tones ${styles.tones.map((g) => g.id).join(', ')}.`,
          '',
          ...shown.map(
            (e) =>
              `${e.id} | ${e.name} | ${e.category}${e.addon ? ' (add-on)' : ''} | ${e.params.map((x) => `${x.name} ${knobSummary(x)}`).join('; ')}`,
          ),
        ];
        return { content: [{ type: 'text', text: lines.join('\n') }] };
      }),
  );

  server.registerTool(
    'suggest_tone',
    {
      title: 'Make or check a pedal tone',
      description:
        'Makes a Zoom B2 FOUR / G2 FOUR tone with BassFXGen: from a style, words, at random, near a link (vary), or checks your own chain (check). ' +
        "Returns the chain, a link for set_tones and why it works. Use it rather than inventing settings; check snaps every knob to the pedal's steps.",
      inputSchema: z.object({
        pedal,
        from: z.enum(['style', 'describe', 'random', 'vary', 'check']),
        genre: z.string().optional().describe('style: ids in get_tone_spec'),
        playingStyle: z.string().optional(),
        tone: z.string().optional(),
        text: z.string().max(300).optional().describe('describe'),
        link: z.string().optional().describe('vary'),
        distance: z.enum(['nudge', 'vary', 'shake']).default('vary'),
        slots: slotsInput().optional().describe('check: first effect first'),
        seed: z.number().int().optional(),
      }),
      annotations: { readOnlyHint: true },
    },
    async (a) =>
      guard(log, 'suggest_tone', async () => {
        const seed = a.seed ?? newSeed();
        let recipe: Recipe;
        let notes: string[] = [];
        if (a.from === 'style') {
          const genres = styleOptions(a.pedal).genres.map((g) => g.id);
          if (!a.genre || !genres.includes(a.genre)) return fail('E_INVALID', `genre must be one of: ${genres.join(', ')}.`);
          recipe = generateTone({ pedal: a.pedal, seed, genre: a.genre, playingStyle: a.playingStyle ?? null, tone: a.tone ?? null });
        } else if (a.from === 'describe') {
          if (!a.text?.trim()) return fail('E_INVALID', 'describe needs text.');
          ({ recipe, notes } = describeTone({ pedal: a.pedal, seed, text: a.text }));
        } else if (a.from === 'random') {
          recipe = randomTone({ pedal: a.pedal, seed });
        } else if (a.from === 'vary') {
          const read = a.link ? toneFromLink(a.link) : { error: 'vary needs link' };
          if ('error' in read) return fail('E_INVALID', `The link can't be read: ${read.error}.`);
          recipe = varyTone({ recipe: read.recipe, seed, distance: a.distance });
        } else {
          if (!a.slots) return fail('E_INVALID', 'check needs slots.');
          const built = recipeFromSlots(a.pedal, a.slots);
          if (built.problems.length) return fail('E_INVALID', `The chain doesn't fit the pedal:\n- ${built.problems.join('\n- ')}`);
          recipe = built.recipe;
          notes = built.notes;
        }
        const problems = checkTone(recipe);
        if (problems.length) return fail('E_INVALID', `The chain doesn't fit the pedal:\n- ${problems.join('\n- ')}`);
        const why = explainTone(recipe);
        const data = { ...recipeData(recipe), seed: recipe.seed, notes, why: why.reasons.map((r) => r.text) };
        const text = [
          toneToText(recipe),
          notes.length ? `Notes:\n- ${notes.join('\n- ')}` : '',
          `Link for set_tones: ${data.link}`,
          `Open in BassFXGen: ${data.url}`,
          `Why it works: ${why.reasons.map((r) => r.text).join(' ')} ${why.caveat}`,
        ]
          .filter(Boolean)
          .join('\n\n');
        return ok(text, data, false);
      }),
  );

  server.registerTool(
    'get_tones',
    {
      title: 'Get a song’s pedal tones',
      description:
        "Returns a song's pedal tones: each named tone with its chain and link, and which tone plays on which track, for the whole song and per section. " +
        'Call it before set_tones and pass tonesRevision as baseRevision. Defaults to the open song.',
      inputSchema: z.object({ id: songId.optional() }),
      annotations: { readOnlyHint: true },
    },
    async (a) =>
      guard(log, 'get_tones', async () => {
        const id = await resolveSong(ctx, a.id);
        const shape = await songShape(ctx, id);
        const { file, problems } = await readTones(root, id);
        const tones = Object.entries(file.tones).map(([toneId, t]) => {
          const recipe = toneRecipe(file, toneId);
          return { id: toneId, name: t.name, link: t.link, pedal: recipe?.pedal, chain: recipe ? toneToText(recipe) : 'unreadable link' };
        });
        const trackName = (key: string) => shape.tracks.find((t) => t.key === key)?.name;
        const tracks = Object.entries(file.tracks).map(([key, t]) => ({ track: key, name: trackName(key), ...t }));
        const lines = [
          `"${shape.title}": tonesRevision ${file.revision}, ${tones.length} tone${tones.length === 1 ? '' : 's'}.`,
          ...tracks.map(
            (t) =>
              `${t.name ?? t.track}: whole song ${t.default ?? 'none'}${
                Object.entries(t.sections).length
                  ? `; ${Object.entries(t.sections)
                      .map(([s, v]) => `${s} ${v}`)
                      .join(', ')}`
                  : ''
              }`,
          ),
          ...problems.map((p) => `Problem: ${p}`),
        ];
        return ok(lines.join('\n'), {
          songId: id,
          tonesRevision: file.revision,
          tones,
          tracks,
          songTracks: shape.tracks,
          songSections: shape.sections,
          problems,
        });
      }),
  );

  server.registerTool(
    'set_tones',
    {
      title: 'Save pedal tones to a song',
      description:
        'Saves pedal tones to a song: each change plays a tone on a track for the whole song or one section. tone = { name, link } from suggest_tone, a tone id already in the song, or null to clear. ' +
        'baseRevision = tonesRevision from get_tones (0 if none). Fretline shows it at once.',
      inputSchema: z.object({
        id: songId.optional(),
        baseRevision: z.number().int().min(0),
        changes: z
          .array(
            z.object({
              track: z.string().describe('track id (#<index> in imports)'),
              section: z.string().optional().describe('section id; none = whole song'),
              tone: z.union([z.object({ name: z.string().min(1).max(40), link: z.string() }), z.string(), z.null()]),
            }),
          )
          .min(1)
          .max(32),
      }),
    },
    async (a) =>
      guard(log, 'set_tones', async () => {
        const id = await resolveSong(ctx, a.id);
        const shape = await songShape(ctx, id);
        const { file: current } = await readTones(root, id);
        if (current.revision !== a.baseRevision)
          throw new ToolError('E_CONFLICT', `The tones changed (now revision ${current.revision}). Call get_tones and re-apply.`);
        let file = current;
        const playedBefore = playing(file);
        for (const [i, c] of a.changes.entries()) {
          const where = `changes[${i}]`;
          if (shape.json && !shape.tracks.some((t) => t.key === c.track))
            return fail(
              'E_INVALID',
              `${where}: no track "${c.track}". Tracks: ${shape.tracks.map((t) => `${t.key} (${t.name})`).join(', ')}.`,
            );
          if (!shape.json && !/^#\d+$/.test(c.track))
            return fail('E_INVALID', `${where}: tracks of imported files are "#<index>", e.g. "#0".`);
          if (c.section !== undefined && shape.json && !shape.sections.some((s) => s.key === c.section))
            return fail('E_INVALID', `${where}: no section "${c.section}". Sections: ${shape.sections.map((s) => s.key).join(', ')}.`);
          let toneId: string | null;
          if (c.tone === null) toneId = null;
          else if (typeof c.tone === 'string') {
            if (!file.tones[c.tone]) return fail('E_INVALID', `${where}: no tone "${c.tone}" in this song.`);
            toneId = c.tone;
          } else {
            const link = c.tone.link.replace(/^.*#/, '');
            const same = Object.entries(file.tones).find(([, t]) => t.link === link)?.[0];
            toneId = same ?? toneIdFor(file, c.tone.name);
            try {
              file = putTone(file, toneId, c.tone.name, link);
            } catch (e) {
              return fail('E_INVALID', `${where}: ${(e as Error).message}`);
            }
          }
          try {
            file = setTrackTone(file, c.track, toneId, c.section ?? null);
          } catch (e) {
            return fail('E_INVALID', `${where}: ${(e as Error).message}`);
          }
        }
        // A tone this call stopped playing anywhere goes, as in the app; tones nothing played before stay.
        const used = playing(file);
        for (const t of playedBefore) if (!used.has(t) && file.tones[t]) file = removeTone(file, t);
        ctx.lib.takeWriteSlot();
        const saved = nextRevision(file, 'claude');
        try {
          await writeTones(root, id, saved);
        } catch (e) {
          throw new ToolError('E_IO', (e as Error).message);
        }
        const summary = isEmptyTones(saved) ? 'No tones left.' : `${Object.keys(saved.tones).length} tone(s).`;
        return ok(
          `Saved tonesRevision ${saved.revision} for "${shape.title}". ${summary} Fretline shows them on the section bar and in the Tone panel (Shift+T).`,
          {
            songId: id,
            tonesRevision: saved.revision,
            tones: saved.tones,
            tracks: saved.tracks,
          },
        );
      }),
  );
}
