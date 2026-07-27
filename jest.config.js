module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Run before any module is required in the Jest worker — needed to polyfill
  // the `File` Web API global on Node 18 (cheerio@1.0.0 → undici uses it at
  // module-evaluation time; it became a Node global only in v20).
  setupFiles: ['<rootDir>/tests/setup/node18-polyfills.ts'],
  testMatch: ['**/tests/**/*.test.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      tsconfig: 'tsconfig.test.json',
    }],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/server.ts',
    '!src/config/env.ts',  // defensive throw-on-bad-env branches; not exercised in normal test runs
    '!src/**/*.d.ts',
  ],
  coverageThreshold: {
    global: {
      branches: 75,
      functions: 85,
      lines: 85,
      statements: 85,
    },
  },
  coverageReporters: ['text', 'lcov', 'clover', 'json-summary'],
  testTimeout: 15000,
  verbose: true,
};
