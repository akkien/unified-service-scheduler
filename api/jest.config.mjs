/** @type {import('jest').Config} */
const shared = {
  moduleFileExtensions: ['ts', 'js', 'json'],
  testEnvironment: 'node',
  // The generated Prisma client imports its own `.ts` files as `./x.js` (Node ESM style).
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
};

/** @type {import('jest').Config} */
export default {
  projects: [
    { ...shared, displayName: 'unit', roots: ['<rootDir>/src'], testMatch: ['**/*.spec.ts'] },
    {
      ...shared,
      displayName: 'int',
      roots: ['<rootDir>/test'],
      testMatch: ['**/*.int-spec.ts'],
    },
  ],
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/**/*.spec.ts', '!src/generated/**'],
  coverageDirectory: 'coverage',
  // ADR-0006 / spec §7: enforced whenever coverage is collected (`yarn test:cov`, unit + integration merged).
  coverageThreshold: { './src/modules/appointments/': { lines: 80 } },
};
