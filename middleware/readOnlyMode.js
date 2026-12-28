/**
 * 只读开关（#204）：READ_ONLY_MODE=1 时拒绝一切写请求。
 *
 * 用途：本机跑后端直连生产库做验收时，防止手滑写到线上。
 * 只放行登录（要能看登录态页面）；GET/HEAD/OPTIONS 照常。
 * ⚠️ 它按 HTTP 方法拦，挡不住 GET 里顺带的写（浏览计数等），不是数据库层的只读账号。
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOWED_WRITES = new Set(['POST /api/auth/login']);

function readOnlyMode(req, res, next) {
  if (process.env.READ_ONLY_MODE !== '1' || SAFE_METHODS.has(req.method)) return next();
  const target = `${req.method} ${(req.baseUrl + req.path).replace(/\/+$/, '').toLowerCase()}`;
  if (ALLOWED_WRITES.has(target)) return next();
  return res.status(503).json({ status: -1, code: 'READ_ONLY_MODE', message: '当前是只读预览，不能修改数据' });
}

module.exports = readOnlyMode;
