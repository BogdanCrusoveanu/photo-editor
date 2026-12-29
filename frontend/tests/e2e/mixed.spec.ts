// A field that says "Mixed" stands for several values, so the one that it holds can be typed too.

import { expect, test } from '@playwright/test';
import { createDoc, createShape } from '../../src/lib/doc/create.ts';
import type { DesignDoc, ShapeItem } from '../../src/lib/doc/types.ts';
import { openEditor } from './editor.ts';

const shape = (id: string, x: number, width: number) =>
  createShape({ id, x, y: 500, stroke: { width, color: '#000000' } });

for (const typed of [5, 10]) {
  test(`typing ${typed} into "Mixed" gives both strokes that width`, async ({ page }) => {
    let widths: (number | undefined)[] = [];
    const doc = createDoc({ items: [shape('a', 300, 5), shape('b', 700, 10)] });
    await openEditor(page, 'Mixed', doc, (saved: DesignDoc) => {
      widths = (saved.items as ShapeItem[]).map((item) => item.stroke?.width);
    });
    await page.keyboard.press('Control+a');

    const field = page.getByRole('spinbutton', { name: 'Stroke width' });
    await expect(field).toHaveValue('Mixed');
    await field.fill(String(typed));
    await field.press('Enter');

    await expect(field).toHaveValue(`${typed} px`);
    await expect.poll(() => widths).toEqual([typed, typed]);
  });
}
