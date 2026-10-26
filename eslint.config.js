import js from '@eslint/js';
import globals from 'globals';

export default [
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'prefer-const': 'error',
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    // The simulation must stay deterministic and headless: no Math.random, no DOM.
    files: [
      'src/sim/**/*.js',
      'src/buildings/**/*.js',
      'src/perception/**/*.js',
      'src/guards/**/*.js',
      'src/security/**/*.js',
      'src/crew/**/*.js',
      'src/planning/**/*.js',
      'src/solver/**/*.js',
      'src/analysis/**/*.js',
      'src/campaign/**/*.js',
      'src/loot/**/*.js',
      'src/data/**/*.js',
      'src/save/**/*.js',
    ],
    languageOptions: { globals: { ...globals.es2021 } },
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded RNG in src/sim/rng.js.' },
      ],
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'navigator'],
    },
  },
  {
    files: ['test/**/*.js', 'tools/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
];
