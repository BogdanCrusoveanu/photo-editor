import { Group } from 'konva/lib/Group.js';
import type { Shape } from 'konva/lib/Shape.js';
import { describe, expect, test, vi } from 'vitest';
import { createDoc, createShape } from '#lib/doc/create.ts';
import { removeItems, reorderItems, updateItems } from '#lib/doc/ops.ts';
import type { ImageSource } from './imageCache.ts';
import { itemOf, syncItems, type ItemNodes } from './items.ts';

const images: ImageSource = { get: () => null, state: () => 'loading' };

function setup(count: number) {
  const doc = createDoc({ items: Array.from({ length: count }, (_, i) => createShape({ x: i })) });
  const group = new Group();
  const nodes: ItemNodes = new Map();
  syncItems(group, nodes, null, doc, images);
  return { doc, group, nodes };
}

const shown = (group: Group) => group.getChildren().map((node) => itemOf(node as Shape).id);
const ids = (doc: ReturnType<typeof setup>['doc']) => doc.items.map((item) => item.id);

describe('syncItems', () => {
  test('one changed item out of 200 updates one node', () => {
    const { doc, group, nodes } = setup(200);
    let updates = 0;
    for (const node of nodes.values()) {
      const setAttrs = node.setAttrs.bind(node);
      vi.spyOn(node, 'setAttrs').mockImplementation((attrs) => {
        updates++;
        return setAttrs(attrs);
      });
    }
    const id = doc.items[120]!.id;
    const next = updateItems(doc, [id], { x: 999 });
    syncItems(group, nodes, doc, next, images);
    expect(updates).toBe(1);
    expect(nodes.get(id)!.x()).toBe(999);
    expect(group.getChildren()).toHaveLength(200);
  });

  test('places a node by its centre', () => {
    const { nodes, doc } = setup(1);
    const node = nodes.get(doc.items[0]!.id)!;
    expect([node.offsetX(), node.offsetY()]).toEqual([150, 150]);
  });

  test('adds, removes and reorders', () => {
    const { doc, group, nodes } = setup(5);
    const [first, second] = ids(doc) as [string, string];

    const removed = removeItems(doc, [second]);
    syncItems(group, nodes, doc, removed, images);
    expect(shown(group)).toEqual(ids(removed));
    expect(nodes.has(second)).toBe(false);

    const moved = reorderItems(removed, [first], 'front');
    syncItems(group, nodes, removed, moved, images);
    expect(shown(group)).toEqual(ids(moved));

    syncItems(group, nodes, moved, doc, images);
    expect(shown(group)).toEqual(ids(doc));
  });

  test('keeps other children below the items', () => {
    const group = new Group();
    const background = new Group();
    group.add(background);
    const doc = createDoc({ items: [createShape(), createShape()] });
    const nodes: ItemNodes = new Map();
    syncItems(group, nodes, null, doc, images, 1);
    const moved = reorderItems(doc, [doc.items[1]!.id], 'back');
    syncItems(group, nodes, doc, moved, images, 1);
    expect(group.getChildren()[0]).toBe(background);
    expect(nodes.get(moved.items[0]!.id)!.zIndex()).toBe(1);
  });
});
