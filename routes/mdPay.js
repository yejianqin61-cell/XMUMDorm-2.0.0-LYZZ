/**
 * ============================================
 * md-pay 路由（MelayuDuolingo 支付 / 权益）
 * ============================================
 *
 * 挂载：app.use('/api/md-pay', require('./routes/mdPay'))
 *
 * 端点（协议对齐 melayu-duolingo 的 docs/PAYMENT.md）：
 *   POST /api/md-pay/checkout            建订单（站内直付，自动发货）
 *   POST /api/md-pay/payment_status      核对到账（发码/写权益）
 *   POST /api/md-pay/redeem              兑换码激活（同 cid 重复兑换幂等）
 *   GET  /api/md-pay/entitlement?cid=    查权益（无权益是 plan:"none"，不是 404）
 *   POST /api/md-pay/trial               领 7 天全站试用（同 cid 只能一次）
 *   POST /api/md-pay/pronounce           发音评分代理（需 Azure 配置）
 *   POST /api/md-pay/feedback            AI 评语
 *   POST /api/md-pay/dodo/webhook        付款通知（转发上游）
 *
 * 运行模式（MD_PAY_MODE）：
 *   proxy（默认）—— 全部请求转发给上游后端（MelayuDuolingo 已上线的 Apps Script 后端）。
 *                   **不需要在部署平台配任何变量，合并即用**；权益也只有一份，
 *                   站点在两个后端之间切换不会丢已购权益。
 *   local         —— 走本仓库自己的实现（Postgres + LICENSE_SECRET 等环境变量）。
 *   off           —— 整个模块关闭（返回 payment_not_configured）。
 *
 * 约定：
 *   - 响应体沿用本仓库风格：{status:0, data:{...}} / {status:-1, code, message}；
 *     代理模式下 data 里是上游的平铺响应（前端两种风格都能认）。
 *   - 未配置（local 模式且缺 LICENSE_SECRET）时，所有端点返回
 *     {status:-1, code:'payment_not_configured'}，不抛异常、不影响本仓库其它功能。
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const mdPay = require('../services/mdPay');
const { createStore } = require('../services/mdPayStore');

/** 单个 IP 的请求上限（#264） */
const RATE_LIMITS = Object.freeze({
  trialPerHour: 20,
  redeemPer15Min: 30,
  checkoutPer15Min: 30,
  aiPerMinute: 60,
  aiPerDay: 2000,
});

/**
 * 创建路由（依赖注入，便于测试）。
 * @param {{ query: Function, config?: object|Function, httpRequest?: Function, now?: Function }} deps
 */
function createMdPayRouter({ query, config, httpRequest, now: nowFn } = {}) {
  const router = express.Router();
  const store = createStore({ query });
  const doRequest = typeof httpRequest === 'function' ? httpRequest : mdPay.defaultHttpRequest;
  const clock = typeof nowFn === 'function' ? nowFn : () => Date.now();

  // 配置每次请求现读：模块加载时不读必需环境变量，缺配置也只是「关着」。
  const currentConfig = () => (typeof config === 'function' ? config() : (config || mdPay.readConfig()));
  const now = () => clock();

  const ok = (res, data) => res.json({ status: 0, data });
  const fail = (res, status, code, message) => res.status(status).json({ status: -1, code, message });

  // 统一异常兜底：绝不让这个模块把异常抛到本仓库其它功能上。
  const wrap = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      console.error('[md-pay]', err && (err.stack || err.message || err));
      if (res.headersSent) return;
      res.status(500).json({ status: -1, code: 'server_error', message: '服务器错误，请稍后重试 / Server error, please retry' });
    }
  };

  // ==========================================
  // 代理模式（默认）：转发到上游后端，**维护者零配置**
  // ==========================================
  // 为什么默认代理：本地模式要 LICENSE_SECRET / CODEPAY_* / PUBLIC_BASE_URL / AZURE_*，
  // 这些变量只有仓库维护者能在部署平台配置，站点那边的付费功能就被卡在别人身上。
  // 代理模式把依赖去掉：合并即用，权益也只有一份（在��游存储里），切换后端不会丢。
  const handleProxy = wrap(async (req, res) => {
    const cfg = currentConfig();
    const mapped = mdPay.mapProxyRequest(req);
    if (mapped.error === 'codepay_not_supported') {
      return fail(res, 501, 'codepay_not_supported', '代理模式不支持码支付回调 / Codepay callback is not supported in proxy mode');
    }
    if (mapped.error) {
      return fail(res, 404, 'not_found', '接口不存在 / Unknown endpoint');
    }
    const upstream = await mdPay.proxyToUpstream(cfg, doRequest, mapped);
    if (!upstream || upstream.error) {
      console.error('[md-pay] 上游不可达:', upstream && upstream.error, (upstream && upstream.detail) || '');
      return fail(res, 502, (upstream && upstream.error) || 'upstream_unreachable', '上游支付服务暂不可用 / Upstream payment service is unavailable');
    }
    const payload = upstream.json;
    if (payload && payload.ok === false) {
      // 上游用平铺风格回报错误（ok:false + error + status），这里换成本仓库的包装。
      const status = Number(payload.status) || 400;
      return res.status(status >= 400 && status < 600 ? status : 400).json({
        status: -1,
        code: String(payload.error || 'backend_error'),
        message: '上游返回错误 / Upstream returned an error',
        data: payload,
      });
    }
    return res.status(200).json({ status: 0, data: payload });
  });

  // ==========================================
  // 按 IP 限流（#264）
  // ==========================================
  // 本模块不登录、身份只有客户端自报的 cid，换 cid 就能重复领试用、刷付费代理接口，
  // 所以按 IP 限。必须挂在模式分发之前：代理模式与本地模式都要受限。
  // 额度考虑了校园共用出口 IP，正常使用碰不到。
  const limit = (windowMs, max) => rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => fail(res, 429, 'rate_limited', '请求过于频繁，请稍后再试 / Too many requests'),
  });
  router.use('/trial', limit(60 * 60 * 1000, RATE_LIMITS.trialPerHour));
  router.use('/redeem', limit(15 * 60 * 1000, RATE_LIMITS.redeemPer15Min)); // 兼防兑换码爆破
  router.use('/checkout', limit(15 * 60 * 1000, RATE_LIMITS.checkoutPer15Min));
  router.use(['/pronounce', '/feedback'], limit(60 * 1000, RATE_LIMITS.aiPerMinute), limit(24 * 60 * 60 * 1000, RATE_LIMITS.aiPerDay));

  router.use((req, res, next) => {
    const cfg = currentConfig();
    // 显式关闭整个模块（MD_PAY_MODE=off）。
    if (mdPay.isOffMode(cfg)) {
      return fail(res, 503, 'payment_not_configured', '支付服务未配置 / Payment service is not configured');
    }
    // 本地模式：交给下面自己实现的路由处理。
    if (!mdPay.isProxyMode(cfg)) return next();
    return handleProxy(req, res);
  });

  // 总开关：LICENSE_SECRET 没配（或太短）→ 整个模块禁用。
  router.use((req, res, next) => {
    const cfg = currentConfig();
    if (!mdPay.isConfigured(cfg)) {
      return fail(res, 503, 'payment_not_configured', '支付服务未配置 / Payment service is not configured');
    }
    next();
  });

  /** 权益快照（对外字段与 PAYMENT.md 一致）。 */
  async function viewOf(cfg, cid) {
    const row = await store.getEntitlement(cid);
    return mdPay.entitlementView(cfg, row, cid);
  }

  /**
   * 发放权益（码支付 / 兑换码共用）。
   * 不降级：已有的终身 / 更高级订阅不会被更弱的档位覆盖。
   */
  async function grantPlan(cfg, cid, planName, scope, source) {
    const def = mdPay.PLANS[planName];
    if (!def) return null;
    const old = await store.getEntitlement(cid);
    const at = now();
    const oldExp = Number(old && old.expires_at) || 0;
    const base = oldExp > at ? oldExp : at;
    const expiresAt = def.grantDays > 0 ? base + def.grantDays * 24 * 60 * 60 * 1000 : 0;
    const grantScope = def.plan === 'single' ? mdPay.appendScope(old, scope) : '*';
    if (!mdPay.shouldOverwrite(old, { plan: def.plan, expiresAt })) {
      return mdPay.entitlementView(cfg, old, cid);
    }
    await store.saveEntitlement({
      cid,
      plan: def.plan,
      scope: grantScope,
      expiresAt,
      code: '',
      source,
      updatedAt: at,
    });
    return mdPay.entitlementView(cfg, await store.getEntitlement(cid), cid);
  }

  // ==========================================
  // POST /checkout —— 建订单（码支付，自动发货）
  // ==========================================
  router.post('/checkout', wrap(async (req, res) => {
    const cfg = currentConfig();
    const body = req.body || {};
    const planName = String(body.plan || '').trim();
    const cid = String(body.cid || '').trim().toLowerCase();
    const channel = String(body.channel || 'auto').trim();
    const scope = String(body.scope || '').trim();

    if (!mdPay.PLANS[planName]) {
      return fail(res, 400, 'bad_request', '档位无效 / Unknown plan');
    }
    if (!mdPay.isValidCid(cid)) {
      return fail(res, 400, 'bad_request', 'cid 无效 / Invalid cid');
    }
    if (!['auto', 'codepay'].includes(channel)) {
      return fail(res, 400, 'bad_request', '支付通道无效 / Unknown payment channel');
    }
    // 单次解锁必须绑定到具体句子（PAYMENT.md §2.8）。
    if (planName === 'single' && (!scope || scope === '*')) {
      return fail(res, 400, 'bad_request', '单次解锁需要指定句子 / scope is required for the single plan');
    }
    if (!mdPay.isCodepayReady(cfg)) {
      return fail(res, 503, channel === 'codepay' ? 'codepay_not_configured' : 'payment_not_configured',
        '码支付通道未配置 / Codepay channel is not configured');
    }

    // 金额尾数：并发订单靠唯一尾数区分（PAYMENT.md §2.15.4）。
    const used = await store.pendingTails();
    const maxTail = cfg.codepayAmountTail;
    let tail = 0;
    if (maxTail > 0) {
      tail = 0;
      for (let i = 1; i <= maxTail; i += 1) {
        if (!used.includes(i)) { tail = i; break; }
      }
      if (!tail) {
        return fail(res, 409, 'codepay_tail_exhausted', '并发订单过多，请稍后再试 / Too many pending orders, please retry');
      }
    }
    const amount = Math.round((mdPay.PLANS[planName].price + tail / 100) * 100) / 100;

    const orderId = mdPay.newOrderId();
    const at = now();
    await store.createOrder({
      orderId,
      cid,
      plan: planName,
      scope: planName === 'single' ? scope : '',
      amount,
      tail,
      status: 'pending',
      channel: 'codepay',
      createdAt: at,
    });

    // 回调地址：优先用 PUBLIC_BASE_URL，否则按当前请求推断。
    const baseUrl = cfg.publicBaseUrl || `${req.protocol}://${req.get('host') || 'localhost'}`;
    const notifyUrl = `${baseUrl}/api/md-pay/codepay/notify`;
    const returnUrl = `${baseUrl}/?paid=1&codepay_tx=${encodeURIComponent(orderId)}`;

    const created = await mdPay.createCodepayOrder(cfg, doRequest, {
      pid: cfg.codepayPid,
      type: cfg.codepayType,
      out_trade_no: orderId,
      notify_url: notifyUrl,
      return_url: returnUrl,
      name: `MelayuDuolingo ${planName}`,
      money: amount.toFixed(2),
      sitename: 'MelayuDuolingo',
    });

    if (created.error) {
      // 建单失败就回收订单（金额尾数随之释放）。
      await store.deleteOrder(orderId);
      return fail(res, 502, created.error, '收银台建单失败，请重试 / Failed to create the checkout, please retry');
    }

    return ok(res, {
      orderId,
      txId: orderId,
      amount,
      payUrl: created.payUrl,
      url: created.payUrl,
      channel: 'codepay',
      mode: 'redirect',
      plan: planName,
      currency: 'MYR',
      tail,
      notifyUrl,
    });
  }));

  // ==========================================
  // POST /payment_status —— 核对到账（本地模式）
  // ==========================================
  // 代理模式下这个请求会转发给上游，这里是本地实现（码支付订单）。
  router.post('/payment_status', wrap(async (req, res) => {
    const cfg = currentConfig();
    const body = req.body || {};
    const cid = String(body.cid || '').trim().toLowerCase();
    const txId = String(body.txId || '').trim();
    if (!mdPay.isValidCid(cid) || !txId) {
      return fail(res, 400, 'bad_request', '参数不完整 / Missing or invalid parameters');
    }
    const order = await store.getOrder(txId);
    if (!order || String(order.cid || '') !== cid) {
      return fail(res, 404, 'order_not_found', '订单不存在 / Order not found');
    }
    const view = await viewOf(cfg, cid);
    const paid = String(order.status || '') === 'paid';
    return ok(res, { ok: true, paid, ...view });
  }));

  // ==========================================
  // GET + POST /codepay/notify —— 码支付到账回调
  // ==========================================
  // 平台多数用 GET + 查询串通知，所以 GET / POST 都注册。
  const handleNotify = wrap(async (req, res) => {
    const cfg = currentConfig();
    const params = {};
    const collect = (source) => {
      if (!source || typeof source !== 'object') return;
      for (const key of Object.keys(source)) {
        const value = source[key];
        if (value === undefined || value === null) continue;
        params[key] = Array.isArray(value) ? String(value[0]) : String(value);
      }
    };
    collect(req.query);
    collect(req.body);

    // 1) 验签
    if (!mdPay.verifyCodepaySignature(params, cfg.codepayKey)) {
      return fail(res, 400, 'invalid_signature', '回调签名校验失败 / Invalid callback signature');
    }
    // 2) 校验商户号
    if (params.pid && String(params.pid) !== cfg.codepayPid) {
      return fail(res, 400, 'pid_mismatch', '商户号不匹配 / Merchant id mismatch');
    }
    // 平台偶尔先发一次「等待支付」，不发放权益。
    const tradeStatus = String(params.trade_status || params.status || '').toLowerCase();
    if (tradeStatus && !['trade_success', 'success', 'paid'].includes(tradeStatus)) {
      return res.type('text/plain').send('success');
    }
    // 3) 查订单
    const orderId = String(params.out_trade_no || '').trim();
    const order = orderId ? await store.getOrder(orderId) : null;
    if (!order) {
      return fail(res, 400, 'order_not_found', '订单不存在 / Order not found');
    }
    // 4) 核对金额（容差 0.001）：对不上就返回 200 但不发货，宁可漏发不串单。
    const paidAmount = Number(params.money !== undefined ? params.money : params.total_fee);
    if (!Number.isFinite(paidAmount) || Math.abs(paidAmount - Number(order.amount)) > 0.001) {
      console.warn('[md-pay] codepay 金额不匹配，订单', orderId, '期望', order.amount, '实收', params.money);
      return res.type('text/plain').send('success');
    }
    // 5) 幂等发放：只有把订单从 pending 改成 paid 的那一次才发货。
    const changed = await store.markOrderPaid(orderId, params.trade_no, now());
    if (changed) {
      await grantPlan(cfg, order.cid, order.plan, order.scope, 'codepay');
    }
    // 6) 平台约定应答纯文本 success
    return res.type('text/plain').send('success');
  });
  router.get('/codepay/notify', handleNotify);
  router.post('/codepay/notify', handleNotify);

  // ==========================================
  // POST /redeem —— 兑换码激活（幂等）
  // ==========================================
  router.post('/redeem', wrap(async (req, res) => {
    const cfg = currentConfig();
    const body = req.body || {};
    const code = String(body.code || '').trim().toUpperCase();
    const cid = String(body.cid || '').trim().toLowerCase();
    const scope = String(body.scope || '').trim();

    if (!code || !mdPay.isValidCid(cid)) {
      return fail(res, 400, 'bad_request', '参数不完整 / Missing or invalid parameters');
    }
    if (!mdPay.CODE_RE.test(code)) {
      return fail(res, 400, 'invalid_code', '兑换码不存在或格式不对 / Invalid redemption code');
    }

    const license = await store.getLicense(code);
    if (!license) {
      return fail(res, 400, 'invalid_code', '兑换码不存在或格式不对 / Invalid redemption code');
    }
    if (Number(license.revoked)) {
      return fail(res, 410, 'code_revoked', '兑换码已停用 / Code revoked');
    }
    const licenseExpires = Number(license.expires_at) || 0;
    if (licenseExpires && now() > licenseExpires) {
      return fail(res, 410, 'code_expired', '兑换码已过期 / Code expired');
    }

    const planName = mdPay.resolveCodePlan(license.plan);
    if (!planName) {
      return fail(res, 400, 'invalid_code', '兑换码不存在或格式不对 / Invalid redemption code');
    }
    // single 码必须指定目标句子。
    if (planName === 'single' && (!scope || scope === '*')) {
      return fail(res, 400, 'bad_request', '单次兑换需要指定句子 / scope is required for the single plan');
    }
    // 已被别的 cid 绑定过 → 不能重复使用。
    const bound = String(license.bound_cid || '');
    if (bound && bound !== cid) {
      return fail(res, 409, 'code_used', '兑换码已被使用 / Code already used');
    }

    const old = await store.getEntitlement(cid);
    // 同一个 cid 重复兑换同一个码 = 幂等成功。
    if (bound === cid && old && old.plan && old.plan !== 'none') {
      const view = mdPay.entitlementView(cfg, old, cid);
      return ok(res, { ...view, code, source: view.source || 'code', message: 'ok' });
    }

    const grantScope = planName === 'single' ? scope : '*';
    const claimed = await store.claimLicense(code, cid, grantScope, now());
    if (!claimed) {
      // 并发下别人先绑上了 → code_used；同 cid 则当幂等继续。
      const again = await store.getLicense(code);
      if (again && String(again.bound_cid || '') !== cid) {
        return fail(res, 409, 'code_used', '兑换码已被使用 / Code already used');
      }
    }

    const def = mdPay.PLANS[planName];
    const at = now();
    const expiresAt = def.grantDays > 0 ? at + def.grantDays * 24 * 60 * 60 * 1000 : 0;
    const finalScope = planName === 'single' ? mdPay.appendScope(old, scope) : '*';
    if (mdPay.shouldOverwrite(old, { plan: planName, expiresAt })) {
      await store.saveEntitlement({
        cid,
        plan: planName,
        scope: finalScope,
        expiresAt,
        code,
        source: 'code',
        updatedAt: at,
      });
    }
    const view = await viewOf(cfg, cid);
    return ok(res, { ...view, code, source: view.source || 'code', message: 'ok' });
  }));

  // ==========================================
  // GET /entitlement —— 查当前 cid 的权益
  // ==========================================
  router.get('/entitlement', wrap(async (req, res) => {
    const cfg = currentConfig();
    const cid = String((req.query && req.query.cid) || '').trim().toLowerCase();
    if (!mdPay.isValidCid(cid)) {
      return fail(res, 400, 'bad_request', 'cid 无效 / Invalid cid');
    }
    // 没有权益是 plan:'none'（不是 404）。
    const view = await viewOf(cfg, cid);
    return ok(res, { ok: true, ...view });
  }));

  // ==========================================
  // POST /trial —— 领 7 天全站试用（同 cid 只能一次）
  // ==========================================
  router.post('/trial', wrap(async (req, res) => {
    const cfg = currentConfig();
    const body = req.body || {};
    const cid = String(body.cid || '').trim().toLowerCase();
    if (!mdPay.isValidCid(cid)) {
      return fail(res, 400, 'bad_request', 'cid 无效 / Invalid cid');
    }
    const at = now();

    // 已经领过：只回报状态，不重复发放。
    const trial = await store.getTrial(cid);
    if (trial) {
      const expiresAt = Number(trial.expires_at) || 0;
      return ok(res, {
        granted: false,
        trialExpiresAt: expiresAt,
        trialActive: !!(expiresAt && at < expiresAt),
        days: mdPay.TRIAL_DAYS,
      });
    }

    // 已有有效付费权益的人不发试用，也不覆盖已有权益。
    const current = await store.getEntitlement(cid);
    const currentRank = current && current.plan && current.plan !== 'none' ? (mdPay.PLAN_RANK[current.plan] || 0) : 0;
    const currentExp = Number(current && current.expires_at) || 0;
    if (currentRank > 0 && (!currentExp || at < currentExp)) {
      const view = mdPay.entitlementView(cfg, current, cid);
      return ok(res, { granted: false, trialExpiresAt: 0, trialActive: false, ...view });
    }

    const expiresAt = at + mdPay.TRIAL_DAYS * 24 * 60 * 60 * 1000;
    const claimed = await store.claimTrial(cid, at, expiresAt);
    if (!claimed) {
      // 并发下别人先领了 → 只回报状态。
      const again = await store.getTrial(cid);
      const exp = Number(again && again.expires_at) || expiresAt;
      return ok(res, { granted: false, trialExpiresAt: exp, trialActive: !!(exp && at < exp), days: mdPay.TRIAL_DAYS });
    }

    // 只有在没有有效权益时才写试用权益（过期的老权益可以被试用覆盖）。
    if (!current || !current.plan || current.plan === 'none' || (currentExp && at >= currentExp)) {
      await store.saveEntitlement({
        cid,
        plan: 'trial',
        scope: '*',
        expiresAt,
        code: '',
        source: 'trial',
        updatedAt: at,
      });
    }
    const view = await viewOf(cfg, cid);
    return ok(res, { granted: true, trialExpiresAt: expiresAt, trialActive: true, days: mdPay.TRIAL_DAYS, ...view });
  }));

  // ==========================================
  // POST /pronounce —— 发音评分代理（付费墙服务端强制）
  // ==========================================
  router.post('/pronounce', wrap(async (req, res) => {
    const cfg = currentConfig();
    const body = req.body || {};
    const cid = String(body.cid || '').trim().toLowerCase();
    const sid = String(body.sid || '').trim();
    const sig = String(body.sig || '').trim();
    const at = now();

    // 没有 cid / sid 既查不了权益，也记不了免费额度。
    if (!mdPay.isValidCid(cid) || !sid) {
      return fail(res, 402, 'locked', '需要解锁才能使用该功能 / This feature requires an active entitlement');
    }

    // 服务端自己的权益记录才是真相。
    const row = await store.getEntitlement(cid);
    let freeUsedAt = 0;
    let markFree = false;
    let paid = false;

    if (row && row.plan && row.plan !== 'none') {
      const expected = mdPay.entitlementView(cfg, row, cid);
      // 前端传回来的 plan / scope / expiresAt / sig 一律不可信：
      // 只要带了就必须和服务端算出来的一致，对不上 = 伪造 → 直接判定未解锁（不回落免费额度）。
      const claimed = [];
      if (sig) claimed.push(['sig', sig, expected.sig]);
      if (body.plan !== undefined && body.plan !== null && String(body.plan)) claimed.push(['plan', String(body.plan), expected.plan]);
      if (body.scope !== undefined && body.scope !== null && String(body.scope)) claimed.push(['scope', String(body.scope), expected.scope]);
      if (body.expiresAt !== undefined && body.expiresAt !== null && String(body.expiresAt)) {
        claimed.push(['expiresAt', String(body.expiresAt), String(expected.expiresAt)]);
      }
      for (const [field, given, want] of claimed) {
        if (!mdPay.safeEqual(given, want)) {
          return fail(res, 402, 'locked', '需要解锁才能使用该功能 / This feature requires an active entitlement');
        }
      }
      if (mdPay.isEntitled(row, sid, at)) {
        paid = true;
      }
    }

    // 免费额度：同 cid 同句只免费一次（记在服务端）。
    if (!paid) {
      const used = await store.getFreeUsage(cid, sid);
      if (used) {
        return fail(res, 402, 'locked', '需要解锁才能使用该功能 / This feature requires an active entitlement');
      }
      freeUsedAt = at;
      markFree = true;
    }

    // 云端引擎没配 → 明确错误码，不崩。
    if (!cfg.azureKey || (!cfg.azureEndpoint && !cfg.azureRegion)) {
      return fail(res, 400, 'no_cloud_key', '云端发音引擎未配置 / Cloud speech engine is not configured');
    }
    const audio = String(body.audio || '');
    if (!audio) {
      return fail(res, 400, 'bad_request', '缺少音频 / Missing audio');
    }
    if (audio.length > 2000000) {
      return fail(res, 413, 'audio_too_large', '音频太长 / Audio payload too large');
    }

    const result = await mdPay.azurePronounce(cfg, doRequest, {
      audioBase64: audio,
      lang: String(body.lang || '') || 'ms-MY',
    });
    if (result.error) {
      return fail(res, result.error === 'no_cloud_key' ? 400 : 502, result.error, '云端发音识别失败 / Cloud speech recognition failed');
    }

    // 转写成功后才消耗免费额度（失败不算用掉）。
    if (markFree) {
      await store.markFreeUsage(cid, sid, freeUsedAt);
    }

    return ok(res, {
      engine: 'azure',
      text: result.text,
      confidence: result.confidence,
      words: result.words,
      paid,
      ...(freeUsedAt ? { freeUsedAt } : {}),
    });
  }));

  // ==========================================
  // 圣诞月 Phase 2 —— 本地模式明确不支持
  // ==========================================
  // 排行榜 / 邀请裂变 / 次数额度的状态**只在上游存**
  // （XmasProgress / XmasCredits / XmasReferrals / XmasRewards）。
  // 本地模式没有这些表，硬造一份就会出现「两份数据」——
  // 用户在两个后端之间切换，权益与进度就对不上了。
  // 所以本地模式明确返回 501，让站点静默降级（隐藏对应区块），而不是造一份假数据。
  ['/xmas/sync', '/xmas/leaderboard', '/xmas/referral', '/xmas/credit/use', '/xmas/state'].forEach((p) => {
    router.post(p, wrap(async (req, res) => {
      return fail(
        res,
        501,
        'xmas_not_supported',
        '本地模式不支持圣诞活动后端，请使用代理模式 / The Christmas event backend requires proxy mode',
      );
    }));
  });

  return router;
}

/** 默认路由：真实数据库 + 环境变量配置。 */
function createDefaultRouter() {
  const { query } = require('../database');
  return createMdPayRouter({ query });
}

module.exports = createDefaultRouter();
module.exports.createMdPayRouter = createMdPayRouter;
