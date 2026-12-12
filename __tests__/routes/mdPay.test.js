/**
 * md-pay 模块测试（MelayuDuolingo 支付 / 权益）
 *
 * 用注入的假 query（内存表）跑通：建单 → 回调发货 → 权益签名 → 兑换码 → 试用 → 付费墙。
 */
const express = require('express');
const supertest = require('supertest');
const { createMdPayRouter } = require('../../routes/mdPay');
const mdPay = require('../../services/mdPay');

const SECRET = 'mdpay-test-secret-0123456789-abcdefghij';
const CID = 'a'.repeat(64);
const CID2 = 'b'.repeat(64);
const CODE = 'MEL-LIFE-ABCD-EFGH-JKLM';

/** 内存版假 query：按 SQL 关键字分派，够覆盖 mdPayStore 的全部语句。 */
function createFakeQuery(seed = {}) {
  const db = {
    entitlements: new Map(seed.entitlements || []),
    licenses: new Map(seed.licenses || []),
    trials: new Map(seed.trials || []),
    orders: new Map(seed.orders || []),
    freeUsage: new Map(seed.freeUsage || []),
  };
  const query = jest.fn(async (sql, params = []) => {
    const s = String(sql);
    if (s.includes('CREATE TABLE IF NOT EXISTS')) return [];
    if (s.includes('FROM md_entitlements WHERE cid')) {
      const row = db.entitlements.get(params[0]);
      return row ? [row] : [];
    }
    if (s.includes('INSERT INTO md_entitlements')) {
      const [cid, plan, scope, expires_at, code, source, updated_at] = params;
      db.entitlements.set(cid, { cid, plan, scope, expires_at, code, source, updated_at });
      return { affectedRows: 1 };
    }
    if (s.includes('FROM md_licenses WHERE code')) {
      const row = db.licenses.get(params[0]);
      return row ? [row] : [];
    }
    if (s.includes('UPDATE md_licenses SET bound_cid')) {
      const [cid, scope, updated_at, code] = params;
      const row = db.licenses.get(code);
      if (!row || row.bound_cid) return { affectedRows: 0 };
      row.bound_cid = cid;
      row.scope = scope;
      row.used_count = (Number(row.used_count) || 0) + 1;
      row.updated_at = updated_at;
      return { affectedRows: 1 };
    }
    if (s.includes('FROM md_trials WHERE cid')) {
      const row = db.trials.get(params[0]);
      return row ? [row] : [];
    }
    if (s.includes('INSERT IGNORE INTO md_trials')) {
      const [cid, granted_at, expires_at] = params;
      if (db.trials.has(cid)) return { affectedRows: 0 };
      db.trials.set(cid, { cid, granted_at, expires_at });
      return { affectedRows: 1 };
    }
    if (s.includes('FROM md_free_usage')) {
      const used = db.freeUsage.get(`${params[0]}|${params[1]}`);
      return used ? [{ used_at: used }] : [];
    }
    if (s.includes('INSERT INTO md_free_usage')) {
      db.freeUsage.set(`${params[0]}|${params[1]}`, params[2]);
      return { affectedRows: 1 };
    }
    if (s.includes('INSERT INTO md_orders')) {
      const [order_id, cid, plan, scope, amount, tail, status, channel, created_at] = params;
      db.orders.set(order_id, {
        order_id, cid, plan, scope, amount, tail, status, channel, trade_no: '', created_at, paid_at: 0,
      });
      return { affectedRows: 1, insertId: db.orders.size };
    }
    if (s.includes('DELETE FROM md_orders')) {
      const [order_id, status] = params;
      const row = db.orders.get(order_id);
      if (row && row.status === status) {
        db.orders.delete(order_id);
        return { affectedRows: 1 };
      }
      return { affectedRows: 0 };
    }
    if (s.includes('FROM md_orders WHERE order_id')) {
      const row = db.orders.get(params[0]);
      return row ? [row] : [];
    }
    if (s.includes('UPDATE md_orders SET status')) {
      const [trade_no, paid_at, order_id] = params;
      const row = db.orders.get(order_id);
      if (!row || row.status === 'paid') return { affectedRows: 0 };
      row.status = 'paid';
      row.trade_no = trade_no;
      row.paid_at = paid_at;
      return { affectedRows: 1 };
    }
    if (s.includes('SELECT tail FROM md_orders')) {
      const [status] = params;
      return [...db.orders.values()].filter((o) => o.status === status && o.tail > 0).map((o) => ({ tail: o.tail }));
    }
    throw new Error(`未预期的 SQL：${s}`);
  });
  return { query, db };
}

function testConfig(overrides = {}) {
  return {
    // 本地实现（默认测试目标）；代理模式见 proxyConfig()。
    mode: 'local',
    upstreamUrl: 'https://upstream.example/exec',
    licenseSecret: SECRET,
    codepayPid: '1001',
    codepayKey: 'codepay-key',
    codepayGateway: 'https://pay.example.com',
    codepayType: 'wxpay',
    codepayAmountTail: 5,
    azureKey: 'azure-key',
    azureEndpoint: 'https://az.example.com',
    azureRegion: 'westus',
    publicBaseUrl: 'https://api.example.com',
    ...overrides,
  };
}

/** 代理模式配置：不需要 LICENSE_SECRET。 */
function proxyConfig(overrides = {}) {
  return {
    mode: 'proxy',
    upstreamUrl: 'https://upstream.example/exec',
    licenseSecret: '',
    ...overrides,
  };
}

/** 假的上游请求器：记录每次调用，按需返回成功 / 错误 / 不可达。 */
function fakeUpstream({ json = { ok: true, plan: 'none' }, status = 200, text = null, error = null } = {}) {
  const calls = [];
  const fn = jest.fn(async ({ url, method, headers, body }) => {
    let parsed = null;
    try { parsed = body ? JSON.parse(body) : null; } catch (e) { parsed = null; }
    calls.push({ url, method, headers, body, json: parsed });
    if (error) return { status: 0, text: '', error };
    return { status, text: text === null ? JSON.stringify(json) : text };
  });
  return { fn, calls };
}

function build({ query, config, httpRequest } = {}) {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use('/api/md-pay', createMdPayRouter({ query, config, httpRequest }));
  return app;
}

/** 假的平台请求：码支付 submit.php 返回收银台地址，Azure 返回识别结果。 */
function fakeHttpRequest() {
  return jest.fn(async ({ url }) => {
    if (String(url).includes('submit.php')) {
      return { status: 200, text: '<script>window.location="https://pay.example.com/cashier/abc"</script>' };
    }
    return {
      status: 200,
      text: JSON.stringify({ NBest: [{ Display: 'Ini buku saya.', Confidence: 0.92, Words: [{ Word: 'buku', Confidence: 0.8 }] }] }),
    };
  });
}

describe('md-pay：未配置时整体禁用', () => {
  it('所有端点都返回 payment_not_configured，且不查库、不 500', async () => {
    const { query } = createFakeQuery();
    const app = build({ query, config: testConfig({ licenseSecret: '' }) });

    const calls = [
      supertest(app).post('/api/md-pay/checkout').send({ plan: 'monthly', cid: CID }),
      supertest(app).post('/api/md-pay/redeem').send({ code: CODE, cid: CID }),
      supertest(app).get(`/api/md-pay/entitlement?cid=${CID}`),
      supertest(app).post('/api/md-pay/trial').send({ cid: CID }),
      supertest(app).post('/api/md-pay/pronounce').send({ cid: CID, sid: 'u1::ini buku saya' }),
      supertest(app).get('/api/md-pay/codepay/notify').query({ pid: '1001' }),
    ];
    for (const call of calls) {
      const res = await call;
      expect(res.status).toBe(503);
      expect(res.body.status).toBe(-1);
      expect(res.body.code).toBe('payment_not_configured');
    }
    expect(query).not.toHaveBeenCalled();
  });

  it('LICENSE_SECRET 太短也视为未配置', async () => {
    const { query } = createFakeQuery();
    const app = build({ query, config: testConfig({ licenseSecret: 'too-short' }) });
    const res = await supertest(app).get(`/api/md-pay/entitlement?cid=${CID}`);
    expect(res.body.code).toBe('payment_not_configured');
  });
});

describe('md-pay：权益签名（付费墙服务端强制）', () => {
  const expiresAt = 1900000000000;
  const seeded = () => createFakeQuery({
    entitlements: [[CID, {
      cid: CID, plan: 'monthly', scope: '*', expires_at: expiresAt, code: 'MEL-MON-ABCD-EFGH-JKLM', source: 'code', updated_at: 1,
    }]],
  });

  it('服务端算出的 sig 能通过校验', async () => {
    const { query } = seeded();
    const app = build({ query, config: testConfig(), httpRequest: fakeHttpRequest() });

    const ent = await supertest(app).get(`/api/md-pay/entitlement?cid=${CID}`);
    expect(ent.status).toBe(200);
    expect(ent.body.data.plan).toBe('monthly');
    expect(ent.body.data.sig).toBe(mdPay.signPayload(SECRET, 'monthly', '*', expiresAt, CID));

    const res = await supertest(app).post('/api/md-pay/pronounce').send({
      cid: CID, sid: 'u1::ini buku saya', sig: ent.body.data.sig, audio: 'AAAA',
    });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(0);
    expect(res.body.data.paid).toBe(true);
    expect(res.body.data.text).toBe('Ini buku saya.');
  });

  it('篡改 plan / expiresAt / scope / sig 一律判定未解锁（不回落免费额度）', async () => {
    const { query, db } = seeded();
    const app = build({ query, config: testConfig(), httpRequest: fakeHttpRequest() });
    const goodSig = mdPay.signPayload(SECRET, 'monthly', '*', expiresAt, CID);

    const tampered = [
      { cid: CID, sid: 'u1::x', sig: 'deadbeef'.repeat(8), audio: 'AAAA' },
      { cid: CID, sid: 'u1::x', sig: goodSig, plan: 'lifetime', audio: 'AAAA' },
      { cid: CID, sid: 'u1::x', sig: goodSig, expiresAt: 0, audio: 'AAAA' },
      { cid: CID, sid: 'u1::x', sig: goodSig, scope: 'u9::tong', audio: 'AAAA' },
    ];
    for (const body of tampered) {
      const res = await supertest(app).post('/api/md-pay/pronounce').send(body);
      expect(res.status).toBe(402);
      expect(res.body.code).toBe('locked');
    }
    // 免费额度也没被消耗
    expect(db.freeUsage.size).toBe(0);
  });

  it('没有权益的 cid 第一次评分走免费额度，第二次锁定', async () => {
    const { query, db } = createFakeQuery();
    const app = build({ query, config: testConfig(), httpRequest: fakeHttpRequest() });
    const first = await supertest(app).post('/api/md-pay/pronounce').send({ cid: CID2, sid: 'u1::x', audio: 'AAAA' });
    expect(first.status).toBe(200);
    expect(first.body.data.paid).toBe(false);
    expect(db.freeUsage.get(`${CID2}|u1::x`)).toBeGreaterThan(0);

    const second = await supertest(app).post('/api/md-pay/pronounce').send({ cid: CID2, sid: 'u1::x', audio: 'AAAA' });
    expect(second.status).toBe(402);
    expect(second.body.code).toBe('locked');
  });
});

describe('md-pay：兑换码', () => {
  const seedLicense = () => createFakeQuery({
    licenses: [[CODE, {
      code: CODE, plan: 'LIFE', scope: '', grant_days: 0, expires_at: 0,
      bound_cid: '', used_count: 0, revoked: 0, note: '', created_at: 1, updated_at: 1,
    }]],
  });

  it('正常兑换成功并写入权益', async () => {
    const { query, db } = seedLicense();
    const app = build({ query, config: testConfig() });
    const res = await supertest(app).post('/api/md-pay/redeem').send({ code: CODE, cid: CID });

    expect(res.status).toBe(200);
    expect(res.body.data.plan).toBe('lifetime');
    expect(res.body.data.source).toBe('code');
    expect(res.body.data.scope).toBe('*');
    expect(res.body.data.sig).toBe(mdPay.signPayload(SECRET, 'lifetime', '*', 0, CID));
    expect(db.entitlements.get(CID).plan).toBe('lifetime');
    expect(db.licenses.get(CODE).bound_cid).toBe(CID);
  });

  it('同一个 cid 重复兑换同一个码 = 幂等成功', async () => {
    const { query, db } = seedLicense();
    const app = build({ query, config: testConfig() });
    const first = await supertest(app).post('/api/md-pay/redeem').send({ code: CODE, cid: CID });
    const second = await supertest(app).post('/api/md-pay/redeem').send({ code: CODE, cid: CID });

    expect(second.status).toBe(200);
    expect(second.body.data.plan).toBe('lifetime');
    expect(second.body.data.sig).toBe(first.body.data.sig);
    expect(db.licenses.get(CODE).used_count).toBe(1);
  });

  it('错误码被拒：不存在 / 格式不对 / 已被别人绑定', async () => {
    const { query, db } = seedLicense();
    db.licenses.get(CODE).bound_cid = CID2;
    const app = build({ query, config: testConfig() });

    const missing = await supertest(app).post('/api/md-pay/redeem').send({ code: 'MEL-LIFE-ZZZZ-ZZZZ-ZZZZ', cid: CID });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('invalid_code');

    const malformed = await supertest(app).post('/api/md-pay/redeem').send({ code: 'NOT-A-CODE', cid: CID });
    expect(malformed.status).toBe(400);
    expect(malformed.body.code).toBe('invalid_code');

    const used = await supertest(app).post('/api/md-pay/redeem').send({ code: CODE, cid: CID });
    expect(used.status).toBe(409);
    expect(used.body.code).toBe('code_used');
  });
});

describe('md-pay：7 天试用', () => {
  it('同 cid 只能领一次', async () => {
    const { query, db } = createFakeQuery();
    const app = build({ query, config: testConfig() });

    const first = await supertest(app).post('/api/md-pay/trial').send({ cid: CID });
    expect(first.status).toBe(200);
    expect(first.body.data.granted).toBe(true);
    expect(first.body.data.trialActive).toBe(true);
    expect(first.body.data.days).toBe(7);
    expect(first.body.data.plan).toBe('trial');
    expect(db.trials.has(CID)).toBe(true);

    const second = await supertest(app).post('/api/md-pay/trial').send({ cid: CID });
    expect(second.status).toBe(200);
    expect(second.body.data.granted).toBe(false);
    expect(second.body.data.trialActive).toBe(true);
    expect(second.body.data.trialExpiresAt).toBe(first.body.data.trialExpiresAt);
  });
});

describe('md-pay：码支付回调（自动发货）', () => {
  async function createOrder(app, query) {
    const res = await supertest(app).post('/api/md-pay/checkout').send({ plan: 'monthly', cid: CID });
    expect(res.status).toBe(200);
    expect(res.body.data.channel).toBe('codepay');
    return res.body.data;
  }

  function notifyParams(order, cfg, overrides = {}) {
    const params = {
      pid: cfg.codepayPid,
      type: cfg.codepayType,
      out_trade_no: order.orderId,
      trade_no: '2026112712345678',
      trade_status: 'trade_success',
      money: order.amount.toFixed(2),
      ...overrides,
    };
    return { ...params, sign: mdPay.signCodepay(params, cfg.codepayKey) };
  }

  it('签名错误 → 不发货', async () => {
    const cfg = testConfig();
    const { query, db } = createFakeQuery();
    const app = build({ query, config: cfg, httpRequest: fakeHttpRequest() });
    const order = await createOrder(app, query);

    const params = notifyParams(order, cfg);
    const res = await supertest(app).get('/api/md-pay/codepay/notify').query({ ...params, sign: 'bad-sign' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('invalid_signature');
    expect(db.entitlements.size).toBe(0);
    expect(db.orders.get(order.orderId).status).toBe('pending');
  });

  it('金额对不上 → 返回 200 但不发货', async () => {
    const cfg = testConfig();
    const { query, db } = createFakeQuery();
    const app = build({ query, config: cfg, httpRequest: fakeHttpRequest() });
    const order = await createOrder(app, query);

    const params = notifyParams(order, cfg, { money: (order.amount + 5).toFixed(2) });
    const res = await supertest(app).get('/api/md-pay/codepay/notify').query(params);
    expect(res.status).toBe(200);
    expect(res.text).toBe('success');
    expect(db.entitlements.size).toBe(0);
  });

  it('签名与金额都对 → 发货且幂等（同一 tradeNo 回调两次只发一次）', async () => {
    const cfg = testConfig();
    const { query, db } = createFakeQuery();
    const app = build({ query, config: cfg, httpRequest: fakeHttpRequest() });
    const order = await createOrder(app, query);
    const params = notifyParams(order, cfg);

    const first = await supertest(app).post('/api/md-pay/codepay/notify').type('form').send(params);
    expect(first.status).toBe(200);
    expect(first.text).toBe('success');
    expect(first.headers['content-type']).toMatch(/text\/plain/);

    const entitlement = db.entitlements.get(CID);
    expect(entitlement.plan).toBe('monthly');
    expect(entitlement.source).toBe('codepay');
    const expiresAt = Number(entitlement.expires_at);
    expect(expiresAt).toBeGreaterThan(Date.now());

    const second = await supertest(app).post('/api/md-pay/codepay/notify').type('form').send(params);
    expect(second.status).toBe(200);
    expect(second.text).toBe('success');
    expect(Number(db.entitlements.get(CID).expires_at)).toBe(expiresAt);
  });

  it('GET 与 POST 都能收到回调', async () => {
    const cfg = testConfig();
    const { query, db } = createFakeQuery();
    const app = build({ query, config: cfg, httpRequest: fakeHttpRequest() });

    const order = await createOrder(app, query);
    const params = notifyParams(order, cfg);
    const getRes = await supertest(app).get('/api/md-pay/codepay/notify').query(params);
    expect(getRes.status).toBe(200);
    expect(getRes.text).toBe('success');
    expect(db.entitlements.get(CID).plan).toBe('monthly');

    const secondOrder = await createOrder(app, query);
    const postParams = notifyParams(secondOrder, cfg);
    const postRes = await supertest(app).post('/api/md-pay/codepay/notify').type('form').send(postParams);
    expect(postRes.status).toBe(200);
    expect(postRes.text).toBe('success');
  });

  it('并发订单用不同金额尾数区分', async () => {
    const cfg = testConfig();
    const { query } = createFakeQuery();
    const app = build({ query, config: cfg, httpRequest: fakeHttpRequest() });
    const first = await createOrder(app, query);
    const second = await createOrder(app, query);
    expect(first.amount).not.toBe(second.amount);
    expect(first.tail).not.toBe(second.tail);
  });
});
