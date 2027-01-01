/** 大流量防护：认真实 IP、封禁名单、静态文件限流，且不连累同一节点的其他人。 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { createIpBlock, createStaticLimiter } = require('../../middleware/trafficGuard');

const EDGE = '152.233.12.242';
const BAD = '203.0.113.9';
const GOOD = '198.51.100.7';

function makeApp({ blocked = '', limit = 2 } = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../../server.js'), 'utf8');
  const app = express();
  app.set('trust proxy', Number(source.match(/app\.set\('trust proxy', (\d+)\)/)[1]));
  app.use(createIpBlock(blocked));
  app.use(createStaticLimiter(limit));
  app.use((req, res) => res.json({ ip: req.ip }));
  return app;
}
const get = (app, url, forwarded) => {
  const r = request(app).get(url);
  return forwarded ? r.set('X-Forwarded-For', forwarded) : r;
};

describe('trafficGuard', () => {
  it('取到的是用户 IP，不是 Railway 节点，前面伪造的也不认', async () => {
    const app = makeApp({ limit: 100 });
    expect((await get(app, '/', `${GOOD}, ${EDGE}`)).body.ip).toBe(GOOD);
    expect((await get(app, '/', `${BAD}, ${GOOD}, ${EDGE}`)).body.ip).toBe(GOOD);
  });

  it('封禁名单里的 IP 全部 403，别人不受影响', async () => {
    const app = makeApp({ blocked: ` 192.0.2.1, ${BAD} ` });
    expect((await get(app, '/api/posts', `${BAD}, ${EDGE}`)).status).toBe(403);
    expect((await get(app, '/a.png', `${BAD}, ${EDGE}`)).status).toBe(403);
    expect((await get(app, '/api/posts', `${GOOD}, ${EDGE}`)).status).toBe(200);
  });

  it('名单为空或没有转发头时照常放行', async () => {
    expect((await get(makeApp(), '/api/posts')).status).toBe(200);
    expect((await get(makeApp({ blocked: ',' }), '/api/posts')).status).toBe(200);
  });

  it('静态文件超量回 429，同一节点的其他人不受影响', async () => {
    const app = makeApp();
    const hit = (ip) => get(app, '/products/default.png', `${ip}, ${EDGE}`);
    expect((await hit(BAD)).status).toBe(200);
    expect((await hit(BAD)).status).toBe(200);
    expect((await hit(BAD)).status).toBe(429);
    expect((await hit(GOOD)).status).toBe(200);
  });

  it('接口和健康检查不占静态文件的额度', async () => {
    const app = makeApp({ limit: 1 });
    for (const url of ['/health', '/health', '/api/posts', '/api/posts']) {
      expect((await get(app, url, `${GOOD}, ${EDGE}`)).status).toBe(200);
    }
    expect((await get(app, '/a.png', `${GOOD}, ${EDGE}`)).status).toBe(200);
  });
});
