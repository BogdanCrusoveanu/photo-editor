// A stage for tests, on as much of a browser as Konva and the tools need. Nothing is drawn: a canvas
// context here takes every call and does nothing.

import { Konva } from 'konva/lib/Global.js';
import { Group } from 'konva/lib/Group.js';
import { Layer } from 'konva/lib/Layer.js';
import type { Shape } from 'konva/lib/Shape.js';
import { Stage } from 'konva/lib/Stage.js';
import { vi } from 'vitest';
import type { Point } from '#lib/doc/geometry.ts';

class FakeElement extends EventTarget {
  style: Record<string, string> = {};
  width = 0;
  height = 0;
  innerHTML = '';
  ownerDocument = fakeDocument;
  children: FakeElement[] = [];
  private readonly context: unknown = new Proxy(
    { canvas: this, getImageData: () => ({ data: [0, 0, 0, 0] }) },
    { get: (target, key) => Reflect.get(target, key) ?? (() => {}), set: () => true }
  );

  getContext() {
    return this.context;
  }
  appendChild(child: FakeElement) {
    this.children.push(child);
    return child;
  }
  setAttribute() {}
  contains(other: unknown) {
    return other === this;
  }
  setPointerCapture() {}
  remove() {}
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 1000, height: 1000 };
  }
}

const fakeWindow = Object.assign(new EventTarget(), {
  requestAnimationFrame: () => 0,
  devicePixelRatio: 1,
  document: null as unknown
});
const fakeDocument = Object.assign(new EventTarget(), {
  defaultView: fakeWindow,
  createElement: () => new FakeElement(),
  documentElement: null as unknown
});
fakeWindow.document = fakeDocument;

/** Stands in for the globals until `vi.unstubAllGlobals`. */
export function installFakeDom() {
  // Konva has looked for a browser when it was loaded.
  Konva.isBrowser = true;
  vi.stubGlobal('window', fakeWindow);
  vi.stubGlobal('document', fakeDocument);
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('devicePixelRatio', 1);
  // One that never loads.
  vi.stubGlobal('Image', class extends EventTarget {});
  vi.stubGlobal('getComputedStyle', () => ({ color: 'blue', outlineColor: 'white' }));
  vi.stubGlobal('matchMedia', () => new EventTarget());
  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
      disconnect() {}
    }
  );
  return { window: fakeWindow, container: new FakeElement() as unknown as HTMLDivElement };
}

/** A stage of 1000 by 1000 with a group for the items and the overlay for the handles. */
export function createTestStage(zoom = 1) {
  const { window, container } = installFakeDom();
  const stage = new Stage({ container, width: 1000, height: 1000, scaleX: zoom, scaleY: zoom });
  const content = new Layer({ listening: false });
  const group = new Group();
  const overlay = new Layer();
  content.add(group);
  stage.add(content, overlay);
  // The hit canvas is not drawn either, so a handle is found by its place.
  overlay.getIntersection = ({ x, y }: Point) =>
    overlay.find<Shape>('._anchor').find((anchor) => {
      const at = anchor.getAbsolutePosition();
      return anchor.isVisible() && Math.hypot(at.x - x, at.y - y) < 5;
    }) ?? null;
  return {
    window,
    container,
    stage,
    group,
    overlay,
    handle: (name: string) => overlay.findOne(`.${name}`)!.getAbsolutePosition()
  };
}
