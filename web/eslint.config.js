import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

/** Same strictness as api/ (typescript-eslint strict, type-checked) plus the React hooks rules (decision 2). */
export default defineConfig([
  { ignores: ['dist/', 'node_modules/'] },
  tseslint.configs.strictTypeChecked,
  reactHooks.configs.flat.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['eslint.config.js'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // This file is plain JS outside the tsconfig (no Node types for `import.meta.dirname`): lint it without type information.
  { files: ['eslint.config.js'], extends: [tseslint.configs.disableTypeChecked] },
]);
