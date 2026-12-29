// Opens the editor on a design. The tests answer for the server.

import { expect, type Page } from '@playwright/test';
import type { DesignDoc } from '../../src/lib/doc/types.ts';

/** `saved` hears of every document that the editor saves. */
export async function openEditor(
  page: Page,
  name: string,
  doc: DesignDoc,
  saved: (doc: DesignDoc) => void = () => {}
) {
  const design = {
    id: 'one',
    name,
    width: doc.width,
    height: doc.height,
    shape: doc.shape,
    revision: 1,
    hasThumbnail: false,
    createdAt: 0,
    updatedAt: 0,
    doc
  };
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/auth/me') {
        return route.fulfill({ json: { id: 'me', email: 'me@example.com', displayName: 'Me' } });
      }
      if (pathname === '/api/designs/one') {
        if (route.request().method() !== 'PUT') return route.fulfill({ json: design });
        saved(route.request().postDataJSON().doc);
        return route.fulfill({ json: { ...design, revision: ++design.revision } });
      }
      return route.fulfill({ json: { items: [], nextCursor: null } });
    }
  );
  await page.goto('/design/one');
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
}
