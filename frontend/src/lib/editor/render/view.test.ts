import { describe, expect, test } from 'vitest';
import { clampView, fitView, MAX_ZOOM, MIN_ZOOM, zoomAt } from './view.ts';

const design = { width: 2000, height: 1000 };
const viewport = { width: 1096, height: 800 };

describe('fitView', () => {
  test('centres the design with 48 px around it', () => {
    expect(fitView(design, viewport)).toEqual({ zoom: 0.5, x: 48, y: 150 });
  });

  test('stays within the zoom limits', () => {
    expect(fitView({ width: 16, height: 16 }, viewport).zoom).toBe(MAX_ZOOM);
    expect(fitView({ width: 8000, height: 8000 }, { width: 60, height: 60 }).zoom).toBe(MIN_ZOOM);
  });
});

describe('zoomAt', () => {
  test('keeps the point under the pointer in place', () => {
    const point = { x: 733, y: 211 };
    let view = fitView(design, viewport);
    const under = { x: (point.x - view.x) / view.zoom, y: (point.y - view.y) / view.zoom };
    for (const factor of [1.28, 1.28, 3, 0.4, 7, 100, 0.001, 2]) {
      view = zoomAt(view, point, view.zoom * factor);
      expect(Math.abs(view.x + under.x * view.zoom - point.x)).toBeLessThan(1);
      expect(Math.abs(view.y + under.y * view.zoom - point.y)).toBeLessThan(1);
    }
  });

  test('stops at 5% and 1600%', () => {
    const view = { zoom: 1, x: 0, y: 0 };
    expect(zoomAt(view, { x: 0, y: 0 }, 100).zoom).toBe(16);
    expect(zoomAt(view, { x: 0, y: 0 }, 0).zoom).toBe(0.05);
  });
});

describe('clampView', () => {
  test('leaves a visible design alone', () => {
    const view = { zoom: 1, x: -500, y: 20 };
    expect(clampView(view, design, viewport)).toBe(view);
  });

  test('keeps 64 px on screen', () => {
    expect(clampView({ zoom: 0.5, x: 5000, y: -5000 }, design, viewport)).toEqual({
      zoom: 0.5,
      x: viewport.width - 64,
      y: 64 - 500
    });
  });

  test('keeps all of a design that is smaller than that', () => {
    const view = clampView({ zoom: 1, x: -100, y: 900 }, { width: 16, height: 16 }, viewport);
    expect(view).toEqual({ zoom: 1, x: 0, y: viewport.height - 16 });
  });
});
