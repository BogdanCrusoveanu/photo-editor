<script lang="ts">
  // A list of the fonts with a search, each name in its own font.

  import Check from '@lucide/svelte/icons/check';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import { Command, Popover } from 'bits-ui';
  import { recentFonts } from '#lib/fonts/recent.svelte.ts';
  import {
    cssFont,
    listFonts,
    loadFont,
    regularWeight,
    type FontInfo,
    type FontRef
  } from '#lib/fonts/registry.ts';

  type Props = {
    /** `null` when the texts have different fonts. */
    value: FontRef | null;
    disabled?: boolean;
    onchoose: (font: FontRef) => void;
  };

  let { value, disabled = false, onchoose }: Props = $props();

  let open = $state(false);

  const keyOf = ({ source, family }: FontRef) => `${source}:${family}`;
  const current = $derived(value ? value.family : 'Mixed');

  const groups = $derived.by(() => {
    const all = listFonts();
    const recent = recentFonts.list
      .map((key) => all.find((font) => keyOf(font) === key))
      .filter((font) => font !== undefined);
    const rest = all.filter((font) => !recent.includes(font));
    return [
      { name: 'Latest used', fonts: recent },
      { name: recent.length ? 'All fonts' : 'Fonts', fonts: rest }
    ].filter(({ fonts }) => fonts.length > 0);
  });

  const style = (font: FontInfo) =>
    cssFont({ font, size: 16, weight: regularWeight(font), italic: false });

  /** A font is loaded when its row comes into view. */
  const load = (font: FontInfo) => (row: HTMLElement) => {
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      seen.disconnect();
      void loadFont(font, regularWeight(font), false, font.family);
    });
    seen.observe(row);
    return () => seen.disconnect();
  };

  function choose(font: FontInfo) {
    open = false;
    recentFonts.add(keyOf(font));
    onchoose({ source: font.source, family: font.family });
  }
</script>

<div class="flex flex-col items-start gap-1">
  <span class="ui-label" aria-hidden="true">Font</span>
  <Popover.Root bind:open>
    <Popover.Trigger
      class="ui-button w-full !justify-between"
      {disabled}
      aria-label="Font: {current}"
    >
      {current}
      <ChevronDown size={16} />
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content sideOffset={4} class="ui-popup w-64" aria-label="Font">
        <Command.Root label="Font" loop>
          <Command.Input class="ui-input" placeholder="Search fonts" aria-label="Search fonts" />
          <Command.List class="mt-1 max-h-72 overflow-y-auto">
            <Command.Viewport>
              <Command.Empty class="p-2 text-muted">No font has this name.</Command.Empty>
              {#each groups as group (group.name)}
                <Command.Group>
                  <Command.GroupHeading class="ui-label px-2 py-1">
                    {group.name}
                  </Command.GroupHeading>
                  <Command.GroupItems>
                    {#each group.fonts as font (keyOf(font))}
                      <Command.Item
                        class="ui-option justify-between data-[selected]:bg-bg data-[selected]:shadow-[inset_0_0_0_2px_var(--accent)]"
                        value={keyOf(font)}
                        keywords={[font.family]}
                        onSelect={() => choose(font)}
                      >
                        <span class="text-base" style:font={style(font)} {@attach load(font)}>
                          {font.family}
                        </span>
                        {#if value && keyOf(value) === keyOf(font)}<Check size={16} />{/if}
                      </Command.Item>
                    {/each}
                  </Command.GroupItems>
                </Command.Group>
              {/each}
            </Command.Viewport>
          </Command.List>
        </Command.Root>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>
</div>
