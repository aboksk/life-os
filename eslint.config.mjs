import next from 'eslint-config-next';
import tseslint from 'typescript-eslint';

const web = ['apps/web/**/*.{ts,tsx}'];
export default tseslint.config(
  { ignores: ['**/dist/**', '**/.next/**', '**/generated/**', '**/next-env.d.ts', '.pgdata/**', 'test-results/**', 'playwright-report/**'] },
  ...tseslint.configs.recommended.map((c) => ({ ...c, files: ['**/*.{ts,tsx}'] })),
  ...next.map((c) => ({ ...c, files: c.files ? web : web, settings: { ...c.settings, next: { rootDir: 'apps/web' }, react: { version: '19' } } })),
  { files: ['**/*.{ts,tsx}'], rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }] } },
  // После входа и выхода нужна полная перезагрузка: она сбрасывает кэш чужого аккаунта.
  { files: web, rules: { '@next/next/no-location-assign-relative-destination': 'off' } },
);
