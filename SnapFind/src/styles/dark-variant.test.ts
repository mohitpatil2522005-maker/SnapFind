//! Regression test: Tailwind CSS v4 must compile `dark:` utilities against the
//! `.dark` class that `useTheme` toggles on `<html>`, not only against the OS
//! `prefers-color-scheme` media query. Without `@custom-variant dark`, manual
//! light/dark switching has no effect (and forced light cannot override a dark
//! OS). See `src/lib/use-theme.ts` (`applyResolved`).

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const stylesDir = path.dirname(fileURLToPath(import.meta.url));
const tailwindIndexCss = require.resolve('tailwindcss/index.css');

async function loadStylesheet(id: string, base: string) {
  const resolved = id.startsWith('.')
    ? path.resolve(base, id)
    : id === 'tailwindcss'
      ? tailwindIndexCss
      : require.resolve(id, { paths: [base] });
  return {
    content: await readFile(resolved, 'utf8'),
    base: path.dirname(resolved),
    path: resolved,
  };
}

/** Compile the app's real global.css and emit CSS for the given candidates. */
async function buildCss(candidates: string[]): Promise<string> {
  const source = await readFile(path.join(stylesDir, 'global.css'), 'utf8');
  const compiler = await compile(source, { base: stylesDir, loadStylesheet });
  return compiler.build(candidates);
}

describe('Tailwind `dark` variant', () => {
  it('applies `dark:` utilities under the `.dark` class, not only prefers-color-scheme', async () => {
    const css = await buildCss(['dark:bg-slate-950', 'dark:text-slate-100']);

    // The emitted selectors must match `.dark` on the root element (set by
    // `useTheme.applyResolved` on `document.documentElement`).
    expect(css).toContain('.dark');
    expect(css).toContain(':where(.dark, .dark *)');

    // ...and must not be reachable ONLY through the OS media query, which is
    // Tailwind v4's default when no `@custom-variant dark` is declared.
    expect(css).not.toContain('@media (prefers-color-scheme: dark)');
  });

  it('compiles the body base rule against `.dark` as well', async () => {
    const css = await buildCss(['underline']); // base layer always emitted

    expect(css).toMatch(/dark[\s\S]*background-color:\s*var\(--color-slate-950\)/);
    expect(css).not.toContain('@media (prefers-color-scheme: dark)');
  });
});
