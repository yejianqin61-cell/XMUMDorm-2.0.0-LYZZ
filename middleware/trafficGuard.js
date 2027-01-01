'use strict';
/**
 * 挡大流量（2027-01-01 一个 IP 三小时拉了 80 多万次默认图片，静态文件当时没有限流）。
 * 都按 req.ip 算，依赖 server.js 的 trust proxy 设对。
 */
const { rateLimit } = require('express-rate-limit');

// 校园网很多人共用一个出口 IP，额度要放宽；那次攻击约每 15 分钟 7 万次
const STATIC_PER_IP = 5000;

const normalizeIp = (ip) => String(ip || '').trim().replace(/^::ffff:/, '');

/** 封禁名单：环境变量 BLOCKED_IPS，多个用逗号隔开，改完重新部署生效 */
function createIpBlock(list = process.env.BLOCKED_IPS) {
  const blocked = new Set(String(list || '').split(',').map(normalizeIp).filter(Boolean));
  return (req, res, next) => (blocked.has(normalizeIp(req.ip)) ? res.status(403).end() : next());
}

/** /api 以外的地址（图片、首页、健康检查）；/api 另有自己的限流 */
const createStaticLimiter = (limit = STATIC_PER_IP) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path === '/health' || /^\/api(\/|$)/i.test(req.path),
  handler: (req, res) => res.status(429).end(),
});

module.exports = { STATIC_PER_IP, createIpBlock, createStaticLimiter };
