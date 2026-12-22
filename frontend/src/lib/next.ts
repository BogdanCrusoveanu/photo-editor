/**
 * The page to open after signing in, from the `next` parameter. Only a path of this app is accepted,
 * anything that could lead to another site gives the dashboard.
 */
export function safeNext(next: string | null): string {
  if (!next?.startsWith('/')) return '/';
  // Parsed as a browser would, which reads `\` as `/` and drops tabs and newlines.
  const base = 'http://app.invalid';
  const url = new URL(next, base);
  const path = url.pathname + url.search + url.hash;
  return url.origin === base && !path.startsWith('//') ? path : '/';
}
