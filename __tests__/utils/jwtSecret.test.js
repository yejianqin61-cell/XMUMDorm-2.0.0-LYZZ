const { getJwtSecret } = require('../../utils/jwtSecret');

describe('getJwtSecret（#262）', () => {
  const saved = { s: process.env.JWT_SECRET, e: process.env.NODE_ENV };
  afterEach(() => {
    if (saved.s === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = saved.s;
    process.env.NODE_ENV = saved.e;
  });

  it('生产环境缺失 → 抛错', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);
  });

  it('生产环境仍是公开默认值 → 抛错', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'your-secret-key-change-in-production';
    expect(() => getJwtSecret()).toThrow(/JWT_SECRET/);
  });

  it('生产环境配了真实值 → 原样返回', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(40);
    expect(getJwtSecret()).toBe('a'.repeat(40));
  });

  it('非生产环境缺失 → 用开发兜底值，不抛错', () => {
    process.env.NODE_ENV = 'test';
    delete process.env.JWT_SECRET;
    expect(typeof getJwtSecret()).toBe('string');
  });
});
