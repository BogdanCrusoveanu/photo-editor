// Takes the background out of a photo in its full size, away from the page.

import { cut, type Pixels } from './compose.ts';
import { cleanFringe } from './edges.ts';
import type { FinishReply, FinishRequest } from './finish.ts';

const worker = self as unknown as {
  onmessage: (event: MessageEvent<FinishRequest>) => void;
  postMessage(reply: FinishReply, transfer?: Transferable[]): void;
};

const isEmpty = ({ data }: Pixels) => {
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) return false;
  return true;
};

worker.onmessage = ({ data: { source, mask } }) => {
  try {
    const { width, height } = source;
    const whole = { x: 0, y: 0, w: width, h: height };
    const picture = cut({ source: cleanFringe(source, mask), mask }, whole);
    if (isEmpty(picture)) worker.postMessage({ picture: null });
    else worker.postMessage({ picture }, [picture.data.buffer]);
  } catch {
    worker.postMessage({ failed: true });
  }
};
