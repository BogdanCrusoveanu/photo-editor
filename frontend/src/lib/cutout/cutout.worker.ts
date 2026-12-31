// Finds areas of one colour away from the page, so that a click on a large image does not freeze it.

import type { WandReply, WandRequest } from './selector.ts';
import type { Pixels } from './compose.ts';
import { cornerSelect, floodSelect } from './wand.ts';

const worker = self as unknown as {
  onmessage: (event: MessageEvent<WandRequest | Pixels>) => void;
  postMessage(reply: WandReply, transfer?: Transferable[]): void;
};

let image: Pixels | null = null;

worker.onmessage = ({ data: message }) => {
  // The image comes first, and once.
  if ('data' in message) {
    image = message;
    return;
  }
  try {
    const { data, width, height } = image!;
    const { from, options } = message;
    const selection =
      'corners' in from
        ? cornerSelect(data, width, height, from.corners, options)
        : floodSelect(data, width, height, from.x, from.y, options);
    worker.postMessage({ selection }, selection ? [selection.data.buffer] : []);
  } catch {
    worker.postMessage({ failed: true });
  }
};
