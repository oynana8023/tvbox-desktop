// ESLint flat config：覆盖 server/、electron/、web/（不含 vendor 与第三方 min 文件）
const js = require('@eslint/js');
const g = require('globals');

module.exports = [
  {
    // 第三方/打包产物：vendor、压缩文件、drpy2 打包运行时（自包含宿主，误报多）
    ignores: [
      'node_modules/', 'build/', 'dist/', 'web/vendor/**', '**/*.min.js', '**/*.min.mjs',
      'server/runtime/drpy2.mjs',
      // web/src/* 是共享一个 IIFE 的源码片段，不能独立解析；由 build-web.py 装配为 web/app.js 后统一 lint
      'web/src/**',
    ],
  },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'commonjs',
      globals: { ...g.browser, Hls: 'readonly', mpegts: 'readonly' },
    },
  },
  {
    files: ['server/**/*.js', 'electron/**/*.js', 'scripts/**/*.js'],
    languageOptions: {
      globals: { ...g.node },
    },
  },
  {
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      // catch (_) {} 是刻意的防御性吞错，属既有约定
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
];
