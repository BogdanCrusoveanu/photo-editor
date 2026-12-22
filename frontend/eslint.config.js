import { defineConfig, globalIgnores } from 'eslint/config';
import svelte from 'eslint-plugin-svelte';
import ts from 'typescript-eslint';

// Module boundaries from architecture.md § Boundaries.
const konva = {
  regex: '^konva(/|$)',
  message: 'Only src/lib/editor/render may import Konva.'
};

const outsideDoc = [
  {
    regex: '^(svelte|@sveltejs|\\$app|bits-ui|@lucide/svelte)(/|$)|\\.svelte(\\.ts|\\.js)?$',
    message: 'src/lib/doc is plain TypeScript: nothing from Svelte.'
  },
  {
    regex: '^(#lib/|(\\.\\./)+)editor(/|$)',
    message: 'src/lib/doc must not depend on the editor.'
  }
];

export default defineConfig(
  globalIgnores(['.svelte-kit/', 'build/', 'src/lib/api/generated/']),
  ts.configs.recommended,
  svelte.configs.recommended,
  svelte.configs.prettier,
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: ts.parser } }
  },
  {
    ignores: ['src/lib/editor/render/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [konva] }] }
  },
  // A later entry replaces the rule's options, so Konva is listed again.
  {
    files: ['src/lib/doc/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: [konva, ...outsideDoc] }] }
  }
);
