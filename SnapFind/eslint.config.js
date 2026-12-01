import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      'src-tauri',
      'src-tauri/**',
      // Vendored upstream sources (AlterSend, Apache-2.0). Third-party code is
      // not ours to restyle; see sidecar/src/vendor/VENDOR.md. Linting it made
      // `npm run lint` fail on 20 upstream `catch {}` blocks.
      'sidecar/src/vendor/**',
      // Compiled sidecar output. `npm run build:sidecar` creates it, so without
      // this ignore `npm run lint` passed on a clean tree and failed after any
      // sidecar build — a build-order trap.
      'sidecar/dist/**',
      // Staged sidecar build output (scripts/build-sidecar.mjs).
      'src-tauri/binaries/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  prettier,
);
