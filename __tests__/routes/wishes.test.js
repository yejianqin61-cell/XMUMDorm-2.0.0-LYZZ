const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
jest.mock('../../database', () => ({ query: jest.fn() }));
jest.mock('../../services/objectStorage', () => ({ isObjectStorageConfigured: () => true, uploadBuffer: jest.fn(async () => undefined) }));
jest.mock('../../services/auditLog', () => ({ logAudit: jest.fn(async () => undefined) }));
const { query } = require('../../database');
const { uploadBuffer } = require('../../services/objectStorage');

const secret = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
let nextUser = 100;
const token = (role = 'student', id = nextUser += 1) => jwt.sign({ id, role }, secret, { expiresIn: 60 });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const app = express();
app.use(express.json());
app.use('/api/wishes', require('../../routes/wishes'));
app.use('/api/admin', require('../../routes/admin'));

let inserted;
beforeEach(() => {
  inserted = null;
  uploadBuffer.mockClear();
  query.mockReset().mockImplementation(async (sql, params) => {
    if (sql.includes('INSERT INTO wishes')) { inserted = params; return { insertId: 5 }; }
    if (sql.includes('UPDATE wishes')) return { affectedRows: params[2] === 5 ? 1 : 0 };
    if (sql.includes('COUNT(*) AS total FROM wishes')) return [{ total: 1 }];
    if (sql.includes('FROM wishes w LEFT JOIN')) return [{ id: 5, kind: 'bug', content: 'x', images: '["wishes/a.webp"]', status: 'open' }];
    // adminAuth 以库里的角色为准：1 号是管理员，其他人不是
    return [{ status: 'active', role: params?.[0] === 1 ? 'admin' : 'student' }];
  });
});
const post = () => request(app).post('/api/wishes').auth(token(), { type: 'bearer' });

describe('POST /api/wishes', () => {
  it('stores text only', async () => {
    const res = await post().field('kind', 'idea').field('content', '  想要夜间模式定时  ').field('client', 'android 35 · app 1.0');
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ id: 5 });
    expect(inserted.slice(1)).toEqual(['idea', '想要夜间模式定时', null, 'android 35 · app 1.0']);
  });

  it('stores screenshots under unguessable names', async () => {
    const res = await post().field('kind', 'bug').field('content', '按钮点不动').attach('images', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(uploadBuffer).toHaveBeenCalledTimes(1);
    expect(JSON.parse(inserted[3])[0]).toMatch(/^wishes\/[0-9a-f-]{36}\.\w+$/);
  });

  it('needs login, a valid kind and text', async () => {
    expect((await request(app).post('/api/wishes').field('kind', 'bug').field('content', 'x')).status).toBe(401);
    expect((await post().field('kind', 'spam').field('content', 'x')).status).toBe(400);
    expect((await post().field('kind', 'bug').field('content', '   ')).status).toBe(400);
    expect((await post().field('kind', 'bug').field('content', 'a'.repeat(2001))).status).toBe(400);
    expect(inserted).toBeNull();
  });

  it('rejects files that are not images', async () => {
    const res = await post().field('kind', 'bug').field('content', 'x').attach('images', Buffer.from('hi'), { filename: 'a.txt', contentType: 'text/plain' });
    expect(res.status).toBe(400);
  });

  it('says so when the table is not there yet, and hides other database errors', async () => {
    query.mockImplementation(async (sql) => {
      if (sql.includes('INSERT INTO wishes')) throw Object.assign(new Error('secret table detail'), { code: 'ER_NO_SUCH_TABLE' });
      return [{ status: 'active' }];
    });
    expect((await post().field('kind', 'bug').field('content', 'x')).status).toBe(503);
    query.mockImplementation(async (sql) => {
      if (sql.includes('INSERT INTO wishes')) throw new Error('secret table detail');
      return [{ status: 'active' }];
    });
    const res = await post().field('kind', 'bug').field('content', 'x');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});

describe('admin wishes', () => {
  it('lists for admins only, with image URLs', async () => {
    expect((await request(app).get('/api/admin/wishes').auth(token('student'), { type: 'bearer' })).status).toBe(403);
    const res = await request(app).get('/api/admin/wishes?status=open&kind=bug').auth(token('admin', 1), { type: 'bearer' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ total: 1, hasMore: false });
    expect(res.body.data.list[0].images[0]).toContain('wishes/a.webp');
    const [, params] = query.mock.calls.find(([sql]) => sql.includes('COUNT(*) AS total FROM wishes'));
    expect(params).toEqual(['open', 'bug']);
  });

  it('marks done, reopens, and reports a missing one', async () => {
    const patch = (id, status) => request(app).patch(`/api/admin/wishes/${id}`).auth(token('admin', 1), { type: 'bearer' }).send({ status });
    expect((await patch(5, 'done')).status).toBe(200);
    expect((await patch(5, 'open')).status).toBe(200);
    expect((await patch(9, 'done')).status).toBe(404);
    expect((await patch(5, 'gone')).status).toBe(400);
  });
});
