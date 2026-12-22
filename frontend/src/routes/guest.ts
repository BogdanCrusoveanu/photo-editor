import { redirect } from '@sveltejs/kit';
import { safeNext } from '#lib/next.ts';
import { session } from '#lib/session.svelte.ts';

/** For the sign-in and register pages: someone who is signed in goes straight on. */
export async function guestOnly({ url }: { url: URL }) {
  // Without a connection the form is still shown, and says so when it is sent.
  const user = await session.load().catch(() => null);
  if (user) redirect(307, safeNext(url.searchParams.get('next')));
}
