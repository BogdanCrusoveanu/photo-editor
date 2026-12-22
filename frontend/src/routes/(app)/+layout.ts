import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { ApiError } from '#lib/api/client.ts';
import { session } from '#lib/session.svelte.ts';

export async function load({ url }) {
  const user = await session.load().catch((cause) => {
    if (cause instanceof ApiError) error(cause.status || 503, cause.message);
    throw cause;
  });
  if (!user) {
    const next = encodeURIComponent(url.pathname + url.search);
    redirect(307, resolve(`login?next=${next}`));
  }
}
