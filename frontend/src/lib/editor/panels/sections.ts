// The sections of the properties panel. Each one shows when it fits the whole selection.

import type { Component } from 'svelte';
import type { Item } from '#lib/doc/types.ts';
import type { Shell } from '../commands.ts';
import AdjustSection from './AdjustSection.svelte';
import ArrangeSection from './ArrangeSection.svelte';
import DesignSection from './DesignSection.svelte';
import FillSection from './FillSection.svelte';
import LookSection from './LookSection.svelte';
import PhotoSection from './PhotoSection.svelte';
import ShadowSection from './ShadowSection.svelte';
import ShapeSection from './ShapeSection.svelte';
import SizeSection from './SizeSection.svelte';
import StrokeSection from './StrokeSection.svelte';
import TextSection from './TextSection.svelte';

/** What every section gets: the selected items, from the back to the front. */
export type SectionProps = { items: readonly Item[]; shell: Shell };

export interface Section {
  id: string;
  /** Whether it fits all of these items. With nothing selected there are none. */
  appliesTo(items: readonly Item[]): boolean;
  component: Component<SectionProps>;
}

const some = (items: readonly Item[]) => items.length > 0;
const shapes = (items: readonly Item[]) => some(items) && items.every((i) => i.kind === 'shape');

/** From the top of the panel to its bottom. */
export const sections: readonly Section[] = [
  {
    id: 'design',
    appliesTo: (items) => items.length === 0,
    component: DesignSection as unknown as Section['component']
  },
  {
    id: 'photo',
    appliesTo: (items) => items.length === 1 && items[0]!.kind === 'photo',
    component: PhotoSection
  },
  {
    id: 'shape',
    appliesTo: (items) => items.length === 1 && shapes(items),
    component: ShapeSection
  },
  {
    id: 'text',
    appliesTo: (items) => some(items) && items.every((i) => i.kind === 'text'),
    component: TextSection
  },
  { id: 'fill', appliesTo: shapes, component: FillSection },
  {
    id: 'adjust',
    appliesTo: (items) => some(items) && items.every((i) => i.kind === 'photo'),
    component: AdjustSection
  },
  {
    id: 'stroke',
    appliesTo: (items) => some(items) && items.every((i) => i.kind !== 'text'),
    component: StrokeSection
  },
  { id: 'shadow', appliesTo: some, component: ShadowSection },
  { id: 'size', appliesTo: some, component: SizeSection },
  { id: 'arrange', appliesTo: some, component: ArrangeSection },
  { id: 'look', appliesTo: some, component: LookSection }
];
