import js from '@eslint/js';
import globals from 'globals';

/** ESLint config for the backend. The frontend has its own config in frontend/. */
export default [
  { ignores: ['frontend/**', 'node_modules/**', 'docs/**'] },
  js.configs.recommended,
  {
    files: ['backend/**/*.js', 'scripts/**/*.js', 'bench/**/*.js', '*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
    },
  },
];
