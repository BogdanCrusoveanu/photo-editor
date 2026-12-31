// Tells every open list, also those in other tabs, what was saved, renamed or deleted.

import type { Asset } from '#lib/api/generated/Asset.ts';

export type Change = { saved: Asset } | { renamed: Asset } | { deleted: string };

const CHANNEL = 'library';

export function announce(change: Change) {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(change);
  channel.close();
}

/** Returns a function that stops listening. */
export function onChange(hear: (change: Change) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }) => hear(data);
  return () => channel.close();
}
