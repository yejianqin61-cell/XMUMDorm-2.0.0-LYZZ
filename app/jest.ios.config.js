// iOS 自己的一套单测：按 iOS 解析 `.ios.*` 文件，只跑 `*.ios.test.tsx`；安卓那套见 jest.config.js，互不影响。
const base = require('./jest.config.js');
const iosPreset = require('jest-expo/ios/jest-preset');

module.exports = {
  ...base,
  preset: 'jest-expo/ios',
  setupFiles: [...(iosPreset.setupFiles ?? []), '<rootDir>/jest.setup.js'],
  testMatch: ['**/__tests__/ios/**/*.ios.test.tsx'],
  testPathIgnorePatterns: ['/node_modules/'],
  moduleNameMapper: { ...base.moduleNameMapper, ...iosPreset.moduleNameMapper, '^@/(.*)$': '<rootDir>/src/$1' },
};
