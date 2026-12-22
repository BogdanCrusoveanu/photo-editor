# 003 · Frontend skeleton

**Needs:** none · **Read:** `architecture.md § Folders`, `stack.md § Frontend` and `§ Traps` · **Files:** `frontend/`

## Goal

An empty SvelteKit single-page app with styling, type checks, lint, formatting and tests working.

## Build

- npm project with exact versions from `stack.md` (no `^`). `"type": "module"`, `"imports": { "#lib/*": "./src/lib/*" }`.
- `vite.config.ts`. This version was tested:

```ts
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [tailwindcss(), sveltekit({ adapter: adapter({ fallback: '200.html' }) })],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3000', changeOrigin: false } }
  },
  test: { include: ['src/**/*.test.ts'], environment: 'node' }
});
```

  `changeOrigin: false` matters: the server compares `Origin` with `Host` to block cross-site requests.
- `tsconfig.json`: extends `$app/tsconfig`, `strict`, `noUncheckedIndexedAccess`, `"include": ["src", "*"]`.
- `src/routes/+layout.ts`: `export const ssr = false;`. `src/app.css`: `@import "tailwindcss";`.
- `eslint.config.js`: typescript-eslint and eslint-plugin-svelte recommended sets. For `**/*.svelte` and `**/*.svelte.ts`
  set `parserOptions.parser` to `ts.parser`. Add `no-restricted-imports` rules for two boundaries: `konva` only in
  `src/lib/editor/render`, and nothing from Svelte or `lib/editor` inside `src/lib/doc`.
- Scripts: `dev`, `build`, `check`, `lint` (eslint and `prettier --check`), `format`, `test`.
- A page with the app name and one passing sample test.

## Done when

- [x] `npm ci`, `npm run build`, `npm run check`, `npm run lint` and `npm test` pass
- [x] `build/200.html` exists
- [x] Importing `konva` in a file outside `render/` makes `npm run lint` fail (try it, then remove it)

## Notes

- `package.json` overrides the SvelteKit peer of `runed`; see `stack.md § Traps`.
- Prettier uses `endOfLine: auto`, so checkouts with CRLF line endings pass `npm run lint`.
