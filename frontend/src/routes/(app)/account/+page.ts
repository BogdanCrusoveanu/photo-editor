import { error } from '@sveltejs/kit';
import { ApiError, get } from '#lib/api/client.ts';
import type { Me } from '#lib/api/generated/Me.ts';

export async function load({ parent }) {
  // Sends a visitor who is not signed in to the login page first.
  await parent();
  const me = await get<Me>('/api/auth/me').catch((cause) => {
    if (cause instanceof ApiError) error(cause.status || 503, cause.message);
    throw cause;
  });
  return { me };
}
