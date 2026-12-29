// One Konva node for each item, kept in step with the document.

import { Group } from 'konva/lib/Group.js';
import type { Layer } from 'konva/lib/Layer.js';
import type { Stage } from 'konva/lib/Stage.js';
import { Shape } from 'konva/lib/Shape.js';
import { tracePath } from '#lib/doc/shapes.ts';
import type { DesignDoc, Item } from '#lib/doc/types.ts';
import { applyFlip, drawItem, paintFill } from './drawItem.ts';
import type { ImageSource } from './imageCache.ts';

/** For the tools, which leave Konva to this folder. */
export type { Group, Layer, Shape, Stage };
export type ItemNodes = Map<string, Shape>;

export const itemOf = (node: Shape) => node.getAttr('item') as Item;

/** Everything about a node that comes from its item. */
export function itemAttrs(item: Item) {
  return {
    item,
    x: item.x,
    y: item.y,
    width: item.w,
    height: item.h,
    offsetX: item.w / 2,
    offsetY: item.h / 2,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    rotation: item.rotation,
    opacity: item.opacity,
    visible: item.visible
  };
}

/**
 * The group of everything in the design, clipped to its shape, with the background as its first
 * child. The items come after it.
 */
export function createDesignGroup(docOf: () => DesignDoc | null): Group {
  const group = new Group({
    clipFunc: (ctx) => {
      const doc = docOf();
      if (doc) tracePath(ctx, doc.shape, doc.width, doc.height);
    }
  });
  group.add(
    new Shape({
      listening: false,
      sceneFunc: (ctx) => {
        const doc = docOf();
        if (doc) paintFill(ctx._context, doc.background, doc.width, doc.height);
      }
    })
  );
  return group;
}

/** `hints` as in `drawItem`: only the screen shows them. */
export function createItemNode(item: Item, images: ImageSource, hints = true): Shape {
  return new Shape({
    ...itemAttrs(item),
    sceneFunc: (ctx, node) => drawItem(ctx._context, itemOf(node), images, hints),
    hitFunc: (ctx, node) => {
      const current = itemOf(node);
      ctx.save();
      applyFlip(ctx, current);
      ctx.beginPath();
      // Text is hit anywhere in its box.
      const shape =
        current.kind === 'text' ? ({ kind: 'rect', radius: 0 } as const) : current.shape;
      tracePath(ctx, shape, current.w, current.h);
      ctx.fillStrokeShape(node);
      ctx.restore();
    }
  });
}

/**
 * Brings the nodes of `group` from `previous` to `next`. Items are compared by reference, so only
 * those that changed are touched. The items come after the `below` other children of the group.
 */
export function syncItems(
  group: Group,
  nodes: ItemNodes,
  previous: DesignDoc | null,
  next: DesignDoc,
  images: ImageSource,
  below = 0
) {
  if (previous?.items === next.items) return;
  const before = new Map(previous?.items.map((item) => [item.id, item]));
  for (const item of next.items) {
    const node = nodes.get(item.id);
    if (!node) {
      const created = createItemNode(item, images);
      nodes.set(item.id, created);
      group.add(created);
    } else if (before.get(item.id) !== item) {
      node.setAttrs(itemAttrs(item));
    }
    before.delete(item.id);
  }
  // What is left was removed.
  for (const id of before.keys()) {
    nodes.get(id)?.destroy();
    nodes.delete(id);
  }
  next.items.forEach((item, index) => {
    const node = nodes.get(item.id)!;
    if (node.zIndex() !== below + index) node.zIndex(below + index);
  });
}
