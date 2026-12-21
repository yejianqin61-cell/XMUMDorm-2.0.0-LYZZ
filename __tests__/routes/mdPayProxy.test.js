/**
 * md-pay 代理模式测试（MelayuDuolingo 支付 / 权益）
 *
 * 代理模式是默认模式：所有请求转发给上游后端（MelayuDuolingo 已上线的 Apps Script 后端），
 * **不需要在部署平台配任何环境变量**，站点那边的付费功能就不必等仓库维护者配置。
 *
 * 覆盖：
 *   - 默认开启（readConfig）、不需要 LICENSE_SECRET、不查库；
 *   - 各端点 → 上游 op 请求的映射（checkout / payment_status / redeem / entitlement / trial / pronounce / feedback）；
 *   - Dodo webhook 原样转发（上游靠 type 字段识别并自行复核）；
 *   - 上游错误 → 本仓库风格的错误包装 + 状态码映射；
 *   - 上游不可达 → 502；未知路径 → 404；码支付回调 → 501；
 *   - MD_PAY_MODE=off → 整体关闭。
 */
const express = require('express');
const http = require('http');
const supertest = require('supertest');
const { createMdPayRouter } = require('../../routes/mdPay');
const mdPay = require('../../services/mdPay');

const CID = 'a'.repeat(64);
const CID2 = 'b'.repeat(64);
const CODE = 'MEL-LIFE-ABCD-EFGH-JKLM';

const UPSTREAM = 'https://upstream.example/exec';

function proxyConfig(overrides = {}) {
  return {
    mode: 'proxy',
    upstreamUrl: UPSTREAM,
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

function build({ config, httpRequest, query = jest.fn() } = {}) {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use('/api/md-pay', createMdPayRouter({ query, config, httpRequest }));
  return app;
}

describe('md-pay 代理模式：默认开启、零配置可用', () => {
  it('readConfig 默认就是代理模式，且带默认上游地址', () => {
    const cfg = mdPay.readConfig({});
    expect(cfg.mode).toBe('proxy');
    expect(cfg.upstreamUrl).toBe(mdPay.DEFAULT_UPSTREAM_URL);
    expect(cfg.upstreamUrl).toMatch(/^https:\/\//);
  });

  it('MD_PAY_MODE 可以切到 local / off', () => {
    expect(mdPay.readConfig({ MD_PAY_MODE: 'local' }).mode).toBe('local');
    expect(mdPay.readConfig({ MD_PAY_MODE: 'off' }).mode).toBe('off');
    // 非法值一律回落到 proxy（宁可转发也不把模块搞挂）。
    expect(mdPay.readConfig({ MD_PAY_MODE: '乱写' }).mode).toBe('proxy');
  });

  it('代理模式不需要 LICENSE_SECRET，也不查库', async () => {
    const up = fakeUpstream({ json: { ok: true, plan: 'none', scope: '*', expiresAt: 0 } });
    const query = jest.fn();
    const app = build({ config: proxyConfig(), httpRequest: up.fn, query });

    const res = await supertest(app).get(`/api/md-pay/entitlement?cid=${CID}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(0);
    expect(res.body.data.ok).toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it('MD_PAY_MODE=off 时整体关闭', async () => {
    const up = fakeUpstream();
    const app = build({ config: proxyConfig({ mode: 'off' }), httpRequest: up.fn });
    const res = await supertest(app).get(`/api/md-pay/entitlement?cid=${CID}`);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('payment_not_configured');
    expect(up.fn).not.toHaveBeenCalled();
  });
});

describe('md-pay 代理模式：请求映射', () => {
  it('checkout → 上游 {op:"checkout"}，参数原样带上', async () => {
    const up = fakeUpstream({ json: { ok: true, txId: 'ord_1', url: 'https://checkout.example/s/1', channel: 'dodo' } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/checkout').send({ plan: 'monthly', cid: CID, scope: '*', channel: 'auto' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(0);
    expect(res.body.data.url).toBe('https://checkout.example/s/1');

    expect(up.calls).toHaveLength(1);
    expect(up.calls[0].url).toBe(UPSTREAM);
    expect(up.calls[0].method).toBe('POST');
    expect(up.calls[0].headers['Content-Type']).toMatch(/text\/plain/);
    expect(up.calls[0].json).toEqual({ op: 'checkout', plan: 'monthly', cid: CID, scope: '*', channel: 'auto' });
  });

  it('payment_status → 上游 {op:"payment_status"}', async () => {
    const up = fakeUpstream({ json: { ok: true, paid: true, plan: 'monthly' } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/payment_status').send({ cid: CID, txId: 'ord_1', channel: 'dodo' });
    expect(res.status).toBe(200);
    expect(res.body.data.paid).toBe(true);
    expect(up.calls[0].json).toEqual({ op: 'payment_status', cid: CID, txId: 'ord_1', channel: 'dodo' });
  });

  it('redeem → 上游 {op:"redeem"}', async () => {
    const up = fakeUpstream({ json: { ok: true, plan: 'lifetime', sig: 'abc' } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/redeem').send({ code: CODE, cid: CID, scope: '*' });
    expect(res.status).toBe(200);
    expect(res.body.data.plan).toBe('lifetime');
    expect(up.calls[0].json).toEqual({ op: 'redeem', code: CODE, cid: CID, scope: '*' });
  });

  it('trial → 上游 {op:"trial"}', async () => {
    const up = fakeUpstream({ json: { ok: true, granted: true, trialActive: true } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/trial').send({ cid: CID });
    expect(res.status).toBe(200);
    expect(res.body.data.granted).toBe(true);
    expect(up.calls[0].json).toEqual({ op: 'trial', cid: CID });
  });

  it('entitlement（GET）→ 上游 {op:"entitlement", cid}', async () => {
    const up = fakeUpstream({ json: { ok: true, plan: 'none' } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).get(`/api/md-pay/entitlement?cid=${CID}`);
    expect(res.status).toBe(200);
    expect(up.calls[0].json).toEqual({ op: 'entitlement', cid: CID });
  });

  it('pronounce / feedback → 上游同名 op，音频等字段原样透传', async () => {
    const up = fakeUpstream({ json: { ok: true, text: 'Ini buku saya.', words: [] } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    await supertest(app).post('/api/md-pay/pronounce').send({ cid: CID, sid: 'u1::ini', sig: 'sig', audio: 'AAAABBBB' });
    expect(up.calls[0].json.op).toBe('pronounce');
    expect(up.calls[0].json.audio).toBe('AAAABBBB');
    expect(up.calls[0].json.sid).toBe('u1::ini');

    await supertest(app).post('/api/md-pay/feedback').send({ cid: CID, sid: 'u1::ini', sentence: 'Ini buku saya.', score: 88 });
    expect(up.calls[1].json.op).toBe('feedback');
    expect(up.calls[1].json.sentence).toBe('Ini buku saya.');
  });

  it('Dodo webhook 原样转发（上游靠 type 字段识别）', async () => {
    const up = fakeUpstream({ json: { ok: true } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const payload = { type: 'payment.succeeded', data: { payment_id: 'pay_1' }, timestamp: '2026-01-01T00:00:00Z' };
    const res = await supertest(app).post('/api/md-pay/dodo/webhook').send(payload);
    expect(res.status).toBe(200);
    expect(up.calls[0].json).toEqual(payload);
    expect(up.calls[0].json.op).toBeUndefined();
  });
});

describe('md-pay 代理模式：上游异常处理', () => {
  it('上游返回 ok:false → 映射成错误码与状态码', async () => {
    const up = fakeUpstream({ json: { ok: false, error: 'invalid_code', status: 400 } });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/redeem').send({ code: CODE, cid: CID });
    expect(res.status).toBe(400);
    expect(res.body.status).toBe(-1);
    expect(res.body.code).toBe('invalid_code');
    expect(res.body.data.error).toBe('invalid_code');
  });

  it('上游不可达 → 502，不 500', async () => {
    const up = fakeUpstream({ error: 'ECONNREFUSED' });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/trial').send({ cid: CID });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('upstream_unreachable');
  });

  it('上游返回非 JSON → 502', async () => {
    const up = fakeUpstream({ text: '<html>error</html>' });
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/trial').send({ cid: CID });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('upstream_bad_response');
  });

  it('未知路径 → 404', async () => {
    const up = fakeUpstream();
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).post('/api/md-pay/whatever').send({});
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
    expect(up.fn).not.toHaveBeenCalled();
  });

  it('码支付回调在代理模式下明确不支持（501）', async () => {
    const up = fakeUpstream();
    const app = build({ config: proxyConfig(), httpRequest: up.fn });

    const res = await supertest(app).get('/api/md-pay/codepay/notify').query({ pid: '1001' });
    expect(res.status).toBe(501);
    expect(res.body.code).toBe('codepay_not_supported');
  });
});

describe('md-pay 本地模式：仍需 LICENSE_SECRET', () => {
  it('本地模式下缺 LICENSE_SECRET 仍然整体禁用', async () => {
    const query = jest.fn();
    const app = build({
      config: { mode: 'local', upstreamUrl: UPSTREAM, licenseSecret: '' },
      httpRequest: jest.fn(),
      query,
    });
    const res = await supertest(app).get(`/api/md-pay/entitlement?cid=${CID}`);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('payment_not_configured');
    expect(query).not.toHaveBeenCalled();
  });
});

describe('md-pay HTTP 工具：跟随重定向', () => {
  /**
   * 上游后端（Apps Script）的 exec 地址收到 POST 后会 302 到
   * script.googleusercontent.com/macros/echo?…，浏览器会把这个 302 当成 GET
   * 再请求一次才拿到真正的 JSON。不跟重定向就只能拿到空响应 —— 这里用本地
   * 小服务器复现这个行为，防止以后再退化。
   */
  async function withServer(handler, fn) {
    const server = http.createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    try {
      return await fn(port);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  const echo = (req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ method: req.method, body }));
    });
  };

  it('302 之后按浏览器语义改成 GET 再取结果', async () => {
    await withServer((req, res) => {
      if (req.url === '/start') {
        res.writeHead(302, { Location: '/echo' });
        res.end();
        return;
      }
      if (req.url === '/echo') { echo(req, res); return; }
      res.writeHead(404);
      res.end();
    }, async (port) => {
      const res = await mdPay.defaultHttpRequest({
        url: `http://127.0.0.1:${port}/start`,
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ op: 'entitlement' }),
      });
      expect(res.status).toBe(200);
      const json = JSON.parse(res.text);
      expect(json.method).toBe('GET');
      expect(json.body).toBe('');
    });
  });

  it('307 保留方法与请求体', async () => {
    await withServer((req, res) => {
      if (req.url === '/start') {
        res.writeHead(307, { Location: '/echo' });
        res.end();
        return;
      }
      if (req.url === '/echo') { echo(req, res); return; }
      res.writeHead(404);
      res.end();
    }, async (port) => {
      const res = await mdPay.defaultHttpRequest({
        url: `http://127.0.0.1:${port}/start`,
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ op: 'entitlement' }),
      });
      expect(res.status).toBe(200);
      const json = JSON.parse(res.text);
      expect(json.method).toBe('POST');
      expect(json.body).toContain('entitlement');
    });
  });

  it('代理模式下经由 302 的上游也能拿到 JSON', async () => {
    await withServer((req, res) => {
      if (req.url === '/exec') {
        res.writeHead(302, { Location: '/echo' });
        res.end();
        return;
      }
      if (req.url === '/echo') { echo(req, res); return; }
      res.writeHead(404);
      res.end();
    }, async (port) => {
      const cfg = { mode: 'proxy', upstreamUrl: `http://127.0.0.1:${port}/exec`, licenseSecret: '' };
      const out = await mdPay.proxyToUpstream(cfg, mdPay.defaultHttpRequest, { op: 'entitlement', payload: { cid: CID } });
      expect(out.error).toBeUndefined();
      expect(out.ok).toBe(true);
      // 上游返回的是「回显体」，不是标准响应 —— 这里只验证请求确实走到了重定向目标。
      expect(out.json.method).toBe('GET');
    });
  });
});

describe('md-pay 限流（#264）', () => {
  const express = require('express');
  const supertest = require('supertest');
  const { createMdPayRouter } = require('../../routes/mdPay');

  function limitedApp() {
    let upstreamCalls = 0;
    const app = express();
    app.use(express.json());
    app.use('/api/md-pay', createMdPayRouter({
      query: async () => [],
      config: { mode: 'proxy', upstreamUrl: 'https://upstream.test/exec' },
      httpRequest: async () => { upstreamCalls += 1; return { status: 200, json: { ok: true }, body: '{"ok":true}' }; },
    }));
    return { app, calls: () => upstreamCalls };
  }

  it('trial 超过每小时上限 → 429，换 cid 也不行，且不再打上游', async () => {
    const { app, calls } = limitedApp();
    for (let i = 0; i < 20; i += 1) {
      const res = await supertest(app).post('/api/md-pay/trial').send({ cid: String(i).padStart(64, 'a') });
      expect(res.status).not.toBe(429);
    }
    const before = calls();
    const res = await supertest(app).post('/api/md-pay/trial').send({ cid: 'f'.repeat(64) });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('rate_limited');
    expect(calls()).toBe(before);
  });

  it('只限列出的接口：entitlement 不受影响', async () => {
    const { app } = limitedApp();
    for (let i = 0; i < 40; i += 1) {
      const res = await supertest(app).get(`/api/md-pay/entitlement?cid=${'a'.repeat(64)}`);
      expect(res.status).not.toBe(429);
    }
  });
});
