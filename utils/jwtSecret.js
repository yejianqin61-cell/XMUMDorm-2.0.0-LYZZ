/**
 * JWT 密钥唯一出口。
 *
 * - 生产环境（NODE_ENV=production）：必须配置 JWT_SECRET，且不能是历史上写在源码里的公开兜底值，
 *   否则抛错（server.js 启动时会调一次，漏配直接起不来，而不是静默用公开密钥）。
 * - 非生产环境：缺省时用开发兜底值，方便本地与测试。
 *
 * 惰性读取 process.env，测试里可以在 require 之后再设置环境变量。
 */
const DEV_FALLBACK = 'your-secret-key-change-in-production';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret === DEV_FALLBACK) {
      throw new Error('JWT_SECRET 未配置或仍是公开的默认值：生产环境必须设置为随机长串');
    }
    return secret;
  }
  return secret || DEV_FALLBACK;
}

module.exports = { getJwtSecret };
