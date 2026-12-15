import js from '@eslint/js'
import globals from 'globals'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'
import controlTitle from './eslint-rules/control-title.js'

export default defineConfig([
  globalIgnores(['dist', 'public/sw.js']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      jsxA11y.flatConfigs.recommended,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: { locations: { rules: { 'control-title': controlTitle } } },
    rules: {
      'locations/control-title': 'error',
      // Use AlertDialog: browser dialogs ignore the theme and some browsers block them.
      'no-alert': 'error',
      // 12px (text-xs) is the smallest text that stays readable on a phone.
      'no-restricted-syntax': [
        'error',
        ...['Literal[value=', 'TemplateElement[value.raw='].map((node) => ({
          selector: `${node}/text-\\[([0-9]|1[01])px\\]/]`,
          message: 'Use text-xs (12px) or larger.',
        })),
        // One place decides how dates and numbers look, so they follow the reader's settings.
        ...[
          'MemberExpression[property.name=/^toLocale(Date|Time)?String$/]',
          "MemberExpression[object.name='Intl'][property.name=/^(DateTime|Number)Format$/]",
          "CallExpression[callee.name='format'] > Literal[value=/[dE].*MMM|MMM.*y/]",
        ].map((selector) => ({ selector, message: 'Use the formatters in utils/format.ts.' })),
      ],
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'react-hooks/refs': 'error',
      'react-hooks/immutability': 'error',
      // App uses @vitejs/plugin-react without babel-plugin-react-compiler; controlled
      // form-reset effects and explicit useMemo/useCallback dependencies are intentional.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
      // Include Label + Radix Switch/SelectTrigger so real associations are checked at call sites.
      'jsx-a11y/label-has-associated-control': [
        'error',
        {
          labelComponents: ['Label'],
          labelAttributes: ['htmlFor'],
          controlComponents: ['Switch', 'SelectTrigger', 'Input', 'PasswordInput'],
          depth: 3,
        },
      ],
    },
  },
  {
    files: [
      'src/components/ui/**/*.{ts,tsx}',
      'src/components/admin/AdminUi.tsx',
      'src/lib/**/*.{ts,tsx}',
    ],
    rules: {
      // shadcn/ui barrels and theme helpers export non-components alongside components.
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    files: ['src/components/ui/**/*.tsx', 'src/components/auth/PasswordInput.tsx'],
    rules: {
      // Wrappers pass on the title their caller gives them.
      'locations/control-title': ['error', { allowSpread: true }],
    },
  },
  {
    files: ['src/components/ui/label.tsx', 'src/components/ui/card.tsx'],
    rules: {
      // Primitive shells: association and heading text come from callers via props/children.
      'jsx-a11y/label-has-associated-control': 'off',
      'jsx-a11y/heading-has-content': 'off',
    },
  },
  {
    files: ['src/utils/format.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
])
