import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'data/**',
      'certs/**',
      'deploy/offline/bundle/**',
      'deploy/offline/certs/**',
      'public/**',
      '.playwright-mcp/**',
      'playwright-report/**',
      'test-results/**',
      'design/asistentes/**',
      'eslint.config.js',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      // El proyecto usa bloques catch vacíos con comentario explicativo.
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Las expresiones regulares de caracteres de control son intencionales
      // al limpiar nombres de archivo y texto.
      'no-control-regex': 'off',
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // Reglas clásicas de hooks. Las reglas nuevas del React Compiler
      // (set-state-in-effect, purity…) se activarán al refactorizar las
      // páginas grandes; hoy marcarían patrones heredados válidos.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
);
