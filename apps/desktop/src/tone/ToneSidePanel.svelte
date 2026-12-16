<script lang="ts">
  /**
   * Tone panel (fork, docs/pedal-tones phase 1.3): a Zoom B2 FOUR / G2 FOUR tone for a track of the
   * open song, made with BassFXGen. Shares the Record panel's column (class "rec"), so it gets the
   * same wide, narrow and phone layouts.
   */
  import type { Slot } from '@fretline/tone-core';
  import type { App } from '../app.svelte.ts';
  import { bindingLabel, DEFAULT_SHORTCUTS, type Action } from '../shortcuts/shortcuts.ts';
  import type { ToneMode, ToneSession } from './toneSession.svelte.ts';
  import { knobLabel, PEDAL_NAMES } from './trackTone.ts';

  let { app, tone }: { app: App; tone: ToneSession } = $props();

  const key = (a: Action) => bindingLabel(app.settings.shortcuts[a] ?? DEFAULT_SHORTCUTS[a]);
  const core = $derived(tone.core);
  const pedal = $derived(tone.pedal);
  const styles = $derived(core && pedal ? core.styleOptions(pedal) : null);
  const draft = $derived(tone.draft);
  const MODES: [ToneMode, string, string][] = [
    ['style', 'Style', 'From a genre, playing style and tone'],
    ['describe', 'Describe', 'From words, like “warm 70s funk with a little chorus”'],
    ['random', 'Random', 'Any chain that fits the pedal; locked effects stay'],
  ];

  let selected = $state(0);
  let focusKnob = $state<string | null>(null);
  let tab = $state<'chain' | 'why'>('chain');
  $effect(() => {
    if (draft && selected >= draft.slots.length) selected = 0;
  });
  const slot = $derived<Slot | null>(draft?.slots[selected] ?? null);
  const fx = $derived(core && pedal && slot ? core.pedalData(draft!.pedal).effectsById.get(slot.effectId) : undefined);
  const effectHelp = $derived(core && draft && slot ? core.learnEffect(draft.pedal, slot.effectId) : null);
  const knobHelp = $derived(core && draft && slot && focusKnob ? core.learnKnob(draft.pedal, slot.effectId, focusKnob) : null);
  const knobLine = $derived(
    core && draft && slot && focusKnob && slot.values[focusKnob] !== undefined
      ? core.knobValueLine(draft.pedal, slot.effectId, focusKnob, slot.values[focusKnob]!)
      : null,
  );
  const why = $derived(core && draft && tab === 'why' ? core.explainTone(draft) : null);
  const problems = $derived(core && draft ? core.checkTone(draft) : []);

  /** A range knob's real steps, for a slider that moves one pedal step at a time. */
  function steps(name: string): readonly (number | string)[] {
    return core && draft && slot ? core.knobValues(draft.pedal, slot.effectId, name, slot.values) : [];
  }
  function stepIndex(list: readonly (number | string)[], value: number | string | undefined): number {
    const i = list.indexOf(value as number);
    return i < 0 ? 0 : i;
  }
</script>

<aside class="rec tone" aria-label="Tone">
  <header>
    <h2>Tone</h2>
    <button class="ghost" onclick={() => app.toggleTonePanel()} title="Hide ({key('tonePanel')})" aria-label="Hide">×</button>
  </header>

  {#if !core}
    <p class="hint">{tone.error ?? 'Loading pedal tones…'}</p>
  {:else if !app.score || !tone.tracks.length}
    <p class="hint">Open a song with a guitar or bass track to make a pedal tone for it.</p>
  {:else}
    <section>
      <div class="row">
        <label class="field grow">
          <span class="label">Track</span>
          <select value={tone.track} onchange={(e) => tone.selectTrack(Number(e.currentTarget.value))}>
            {#each tone.tracks as t (t.index)}<option value={t.index}>{t.name}</option>{/each}
          </select>
        </label>
        <label class="field">
          <span class="label">Pedal</span>
          <select value={pedal ?? ''} onchange={(e) => tone.setPedal(e.currentTarget.value as 'b2four' | 'g2four')}>
            {#if !pedal}<option value="" disabled>Pick one</option>{/if}
            <option value="b2four">{PEDAL_NAMES.b2four} (bass)</option>
            <option value="g2four">{PEDAL_NAMES.g2four} (guitar)</option>
          </select>
        </label>
      </div>
      <div class="row">
        <label class="field grow">
          <span class="label">Applies to</span>
          <select value={tone.scope ?? ''} onchange={(e) => tone.setScope(e.currentTarget.value || null)} data-testid="tone-scope">
            <option value="">Whole song</option>
            {#each tone.sections as s (s.key)}
              {@const own = tone.file?.tracks[tone.key]?.sections[s.key]}
              <option value={s.key}>{s.name}{own ? ` · ${tone.toneName(own)}` : ''}</option>
            {/each}
          </select>
        </label>
        {#if tone.file && Object.keys(tone.file.tones).length}
          <label class="field grow">
            <span class="label">Song's tones</span>
            <select
              value=""
              onchange={(e) => {
                if (e.currentTarget.value) tone.useTone(e.currentTarget.value);
                e.currentTarget.value = '';
              }}
            >
              <option value="">Use a saved tone…</option>
              {#each Object.entries(tone.file.tones) as [id, t] (id)}<option value={id}>{t.name}</option>{/each}
            </select>
          </label>
        {/if}
      </div>
      <p class="dim small saved" data-testid="tone-saved">
        {#if !tone.canSave}
          Built-in examples can't keep tones. Import or create a song to save one.
        {:else if tone.savedName}
          {tone.scope === null ? 'Whole song' : 'This section'}: <strong>{tone.savedName}</strong>
        {:else if tone.inheritedName}
          This section plays the whole-song tone, <strong>{tone.inheritedName}</strong>. Save to give it its own.
        {:else}
          No tone saved {tone.scope === null ? 'for this track' : 'here'} yet.
        {/if}
      </p>
      {#each tone.problems as p, i (i)}<p class="warn">tones.json: {p}</p>{/each}
    </section>

    {#if pedal && styles}
      <section>
        <div class="seg" role="radiogroup" aria-label="Make a tone from">
          {#each MODES as [id, label, title] (id)}
            <button class:on={tone.mode === id} role="radio" aria-checked={tone.mode === id} {title} onclick={() => (tone.mode = id)}>{label}</button>
          {/each}
        </div>
        {#if tone.mode === 'style'}
          <label class="field">
            <span class="label">Genre</span>
            <select bind:value={tone.genre}>
              {#each styles.genres as g (g.id)}<option value={g.id}>{g.label}</option>{/each}
            </select>
          </label>
          <div class="row">
            <label class="field grow">
              <span class="label">Playing style</span>
              <select bind:value={tone.playingStyle}>
                <option value="">Any</option>
                {#each styles.playingStyles as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
              </select>
            </label>
            <label class="field grow">
              <span class="label">Tone</span>
              <select bind:value={tone.toneWord}>
                <option value="">Any</option>
                {#each styles.tones as s (s.id)}<option value={s.id}>{s.label}</option>{/each}
              </select>
            </label>
          </div>
        {:else if tone.mode === 'describe'}
          <label class="field">
            <span class="label">Describe the tone</span>
            <textarea
              rows="2"
              bind:value={tone.text}
              placeholder="warm 70s funk with a little chorus"
              onkeydown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  tone.generate();
                }
              }}
            ></textarea>
          </label>
        {:else}
          <p class="dim small">Any chain that fits the pedal's rules. Locked effects stay where they are.</p>
        {/if}
        <label class="check small">
          <input type="checkbox" bind:checked={tone.includePedal} />
          Include PEDAL effects (need an expression pedal)
        </label>
        <div class="row actions">
          <button class="primary" disabled={tone.mode === 'describe' && !tone.text.trim()} onclick={() => tone.generate()}>Generate</button>
          <span class="dim small">Vary:</span>
          <button disabled={!draft} title="Small changes to the knobs" onclick={() => tone.vary('nudge')}>Nudge</button>
          <button disabled={!draft} title="More like this" onclick={() => tone.vary('vary')}>Vary</button>
          <button disabled={!draft} title="Bigger changes, maybe other effects" onclick={() => tone.vary('shake')}>Shake</button>
        </div>
        {#each tone.notes as n, i (i)}<p class="dim small">{n}</p>{/each}
        {#if tone.error}<p class="warn" role="alert">{tone.error}</p>{/if}
      </section>
    {/if}

    {#if draft}
      <section>
        <div class="tabs" role="tablist">
          <button role="tab" class:on={tab === 'chain'} aria-selected={tab === 'chain'} onclick={() => (tab = 'chain')}>Chain</button>
          <button role="tab" class:on={tab === 'why'} aria-selected={tab === 'why'} onclick={() => (tab = 'why')}>Why it works</button>
        </div>

        {#if tab === 'chain'}
          <ol class="chain" aria-label="Effect chain">
            {#each draft.slots as s, i (i)}
              <li class:sel={i === selected}>
                <button
                  class="slot ghost"
                  aria-expanded={i === selected}
                  onclick={() => {
                    selected = i;
                    focusKnob = null;
                  }}
                >
                  <span class="n">{i + 1}</span>
                  <span class="name">{s.name}</span>
                  <span class="cat dim">{s.category}</span>
                </button>
                <button
                  class="ghost lock"
                  class:on={!!s.locked}
                  aria-pressed={!!s.locked}
                  title={s.locked ? 'Locked: Random and Vary keep this effect' : 'Lock this effect'}
                  aria-label="Lock {s.name}"
                  onclick={() => tone.toggleLock(i)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    {#if s.locked}
                      <path d="M7 10V7a5 5 0 0 1 10 0v3h1v11H6V10zm2 0h6V7a3 3 0 0 0-6 0z" />
                    {:else}
                      <path d="M7 10V7a5 5 0 0 1 9.6-2l-1.8.9A3 3 0 0 0 9 7v3h9v11H6V10z" />
                    {/if}
                  </svg>
                </button>
              </li>
            {/each}
          </ol>

          {#if slot && fx}
            <div class="knobs" aria-label="{slot.name} knobs">
              {#each fx.params as p (p.name)}
                {@const value = slot.values[p.name]}
                <label class="knob">
                  <span class="kname">{p.name}</span>
                  {#if p.type === 'list'}
                    <select
                      value={value}
                      onfocus={() => (focusKnob = p.name)}
                      onchange={(e) => tone.setKnob(selected, p.name, e.currentTarget.value)}
                    >
                      {#each p.values ?? [] as v (v)}<option value={v}>{v}</option>{/each}
                    </select>
                  {:else}
                    {@const list = steps(p.name)}
                    <input
                      type="range"
                      min="0"
                      max={Math.max(0, list.length - 1)}
                      step="1"
                      value={stepIndex(list, value)}
                      aria-valuetext={knobLabel(value)}
                      onfocus={() => (focusKnob = p.name)}
                      oninput={(e) => {
                        focusKnob = p.name;
                        const v = list[Number(e.currentTarget.value)];
                        if (v !== undefined) tone.setKnob(selected, p.name, v);
                      }}
                    />
                    <span class="kval">{knobLabel(value)}</span>
                  {/if}
                </label>
              {/each}
            </div>
            <div class="learn" aria-live="polite">
              {#if focusKnob && knobHelp}
                <p><strong>{focusKnob}</strong>: {knobHelp.text}</p>
                {#if knobLine}<p class="dim">{knobLine}</p>{/if}
                <p class="src dim">{core?.LEARN_SOURCES[knobHelp.source]}</p>
              {:else if effectHelp}
                <p><strong>{slot.name}</strong>: {effectHelp.text}</p>
                <p class="src dim">{core?.LEARN_SOURCES[effectHelp.source]}</p>
              {/if}
            </div>
          {/if}
        {:else if why}
          <p class="small">{why.intro}</p>
          <ul class="why">
            {#each why.reasons as r, i (i)}<li>{r.text}</li>{/each}
          </ul>
          <p class="dim small">{why.caveat}</p>
        {/if}
        {#each problems as p, i (i)}<p class="warn">{p}</p>{/each}
      </section>

      <section class="save">
        <label class="field">
          <span class="label">Name</span>
          <input
            type="text"
            maxlength="40"
            bind:value={tone.name}
            placeholder={tone.trackInfo?.name ?? 'Tone'}
            onkeydown={(e) => e.stopPropagation()}
          />
        </label>
        <div class="row actions">
          <button
            class="primary"
            disabled={!tone.canSave || tone.busy || !tone.link || (!tone.dirty && tone.name.trim() === (tone.savedName ?? ''))}
            onclick={() => void tone.save()}
            title={tone.canSave ? 'Keep this tone with the song, for this track' : "Built-in examples can't keep tones"}
          >
            {tone.savedId ? 'Save changes' : 'Save to song'}
          </button>
          {#if tone.savedId}
            <button disabled={tone.busy} onclick={() => void tone.clear()} title={tone.scope === null ? 'Take the tone off this track' : 'This section plays the whole-song tone again'}>Remove</button>
          {/if}
        </div>
        <div class="row actions">
          <button onclick={() => void tone.copyText()} title="Every effect and knob, to dial in by hand">Copy as text</button>
          <button disabled={!tone.link} onclick={() => void tone.copyLink()}>Copy link</button>
          {#if tone.link && core}
            <a class="button" href={core.bassFxGenUrl(tone.link)} target="_blank" rel="noreferrer">Open in BassFXGen</a>
          {/if}
        </div>
        <p class="dim small">
          Dial it in on your {PEDAL_NAMES[draft.pedal]} by hand for now. Sending it to the pedal comes later. Zoom is a trademark
          of Zoom Corporation; this is not an official Zoom tool.
        </p>
      </section>
    {/if}
  {/if}
</aside>

<style>
  .rec {
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
    padding: 12px 14px;
    box-sizing: border-box;
    background: var(--surface);
    border-left: 1px solid var(--border);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: 16px;
  }
  section {
    margin-top: 14px;
  }
  .label {
    display: block;
    color: var(--text-dim);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .field {
    display: block;
    margin-bottom: 8px;
  }
  .field select,
  .field input,
  .field textarea {
    width: 100%;
    margin-top: 3px;
    box-sizing: border-box;
  }
  textarea {
    resize: vertical;
    font: inherit;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .row.actions {
    flex-wrap: wrap;
    margin-top: 8px;
  }
  .grow {
    flex: 1;
    min-width: 0;
  }
  .dim {
    color: var(--text-dim);
  }
  .small {
    font-size: 12px;
  }
  .hint {
    color: var(--text-dim);
    font-size: 13px;
  }
  .warn {
    color: var(--danger);
    font-size: 12px;
    margin: 6px 0 0;
  }
  .saved {
    margin: 0;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
  }
  .seg,
  .tabs {
    display: flex;
    margin-bottom: 10px;
  }
  .seg button,
  .tabs button {
    flex: 1;
    border-radius: 0;
  }
  .seg button:first-child,
  .tabs button:first-child {
    border-radius: 6px 0 0 6px;
  }
  .seg button:last-child,
  .tabs button:last-child {
    border-radius: 0 6px 6px 0;
  }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent, #fff);
  }
  button.primary:disabled {
    background: var(--surface2);
    border-color: var(--border);
    color: var(--text-dim);
  }
  .chain {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .chain li {
    display: flex;
    align-items: center;
    border: 1px solid var(--border);
    border-radius: 6px;
    margin-bottom: 4px;
  }
  .chain li.sel {
    border-color: var(--accent);
  }
  .slot {
    flex: 1;
    display: flex;
    align-items: baseline;
    gap: 8px;
    text-align: left;
    min-width: 0;
  }
  .slot .n {
    color: var(--text-dim);
    font-variant-numeric: tabular-nums;
  }
  .slot .name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .slot .cat {
    margin-left: auto;
    font-size: 11px;
  }
  .lock svg {
    width: 16px;
    height: 16px;
    fill: currentColor;
    display: block;
  }
  .lock:not(.on) {
    color: var(--text-dim);
  }
  .knobs {
    margin-top: 8px;
    display: grid;
    gap: 6px;
  }
  .knob {
    display: grid;
    grid-template-columns: 78px 1fr 48px;
    align-items: center;
    gap: 8px;
    font-size: 12px;
  }
  .knob select {
    grid-column: 2 / 4;
  }
  .kname {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .kval {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .learn {
    margin-top: 10px;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--surface2);
    font-size: 12px;
    min-height: 1em;
  }
  .learn:empty {
    display: none;
  }
  .learn p {
    margin: 0 0 4px;
  }
  .learn .src {
    font-size: 11px;
    margin: 0;
  }
  .why {
    padding-left: 18px;
    font-size: 12px;
  }
  .why li {
    margin-bottom: 4px;
  }
  .save {
    border-top: 1px solid var(--border);
    padding-top: 12px;
  }
  a.button {
    display: inline-block;
    padding: 4px 10px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface2);
    color: inherit;
    text-decoration: none;
    font-size: 13px;
  }
  a.button:hover {
    background: var(--border);
  }
</style>
