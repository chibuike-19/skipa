import { base, react } from '@skipa/config/eslint';

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.turbo/**',
      'docs/architecture-pack/**',
      'packages/ui/e2e/__screenshots__/**',
      'apps/*/src/routeTree.gen.ts',
      'apps/*/dev-dist/**',
      // k6 scripts run in k6's own JavaScript runtime (open, __ENV, k6/* modules), not Node.
      'e2e/k6/**',
    ],
  },
  ...base,
  ...react,
  ...apiModuleRules(),
  {
    // TanStack Router's control flow is `throw redirect(…)` / `throw notFound()`; allow exactly
    // those two, every other throw must still be an Error.
    files: ['apps/*/src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/only-throw-error': [
        'error',
        {
          allow: [
            {
              from: 'package',
              package: '@tanstack/router-core',
              name: ['Redirect', 'NotFoundError'],
            },
          ],
        },
      ],
    },
  },
];

// API module rules (brief §4): routes validate and call the service; service.ts has no Fastify
// imports; only repo.ts touches tables; only identity and privacy may touch pii.* tables.
// A later block replaces an earlier block's rule for the same file, so each block lists every
// restriction that applies to the files it matches.
function apiModuleRules() {
  const SCHEMA = {
    group: ['**/db/schema.ts', '**/db/schema'],
    message: 'Only repo.ts touches tables (brief §4).',
  };
  const FASTIFY = {
    group: ['fastify', 'fastify/*', '@fastify/*', 'fastify-*'],
    message: 'service.ts has no Fastify imports (brief §4).',
  };
  const PII_TABLES = [
    'pii',
    'shoppersInPii',
    'consentsInPii',
    'dataRequestsInPii',
    'contactDetailsInPii',
    'shopperDevicesInPii',
    'visitedStoresInPii',
  ];
  const modules = 'apps/api/src/modules';
  return [
    {
      files: [`${modules}/**/*.ts`],
      ignores: [`${modules}/*/repo.ts`, '**/*.test.ts'],
      rules: { 'no-restricted-imports': ['error', { patterns: [SCHEMA] }] },
    },
    {
      files: [`${modules}/*/service.ts`],
      rules: { 'no-restricted-imports': ['error', { patterns: [SCHEMA, FASTIFY] }] },
    },
    {
      files: [`${modules}/*/repo.ts`],
      ignores: [`${modules}/identity/repo.ts`, `${modules}/privacy/repo.ts`],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: SCHEMA.group,
                importNames: PII_TABLES,
                message: 'Only modules/identity and modules/privacy may touch pii.* (brief §4).',
              },
            ],
          },
        ],
      },
    },
  ];
}
