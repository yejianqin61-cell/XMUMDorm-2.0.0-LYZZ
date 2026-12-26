/**
 * 治理失效两项（#217）：
 *  - TD-20：被管理员隐藏的帖子，非管理员不可直链读取详情/评论，也不可点赞/评论
 *  - TD-54：删帖/隐藏后，详情/评论/作者主页的读缓存立即失效，不再"复活"
 */
const express = require('express');
const supertest = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../database', () => ({ query: jest.fn() }));
jest.mock('../../services/termsAcceptance', () => ({ requireCurrentTerms: (_req, _res, next) => next() }));
const mockAuthenticateToken = jest.fn();
jest.mock('../../middleware/auth', () => mockAuthenticateToken);
jest.mock('../../middleware/checkSanction', () => ({ checkSanction: (_req, _res, next) => next() }));
jest.mock('../../middleware/sensitiveWordFilter', () => (_req, _res, next) => next());
jest.mock('../../middleware/upload', () => ({
  postImagesUpload: (_req, _res, next) => next(),
  treeholeImagesUpload: (_req, _res, next) => next(),
  savePostImages: jest.fn(),
}));
jest.mock('../../services/auditLog', () => ({ logAudit: jest.fn() }));
jest.mock('../../utils/simpleCache', () => ({
  simpleCache: {
    get: jest.fn(),
    set: jest.fn(),
    delete: jest.fn(),
    deleteByPrefix: jest.fn(),
    getOrSet: jest.fn(async (_k, _t, loader) => loader()),
  },
}));
jest.mock('../../services/expService', () => ({
  grantExp: jest.fn().mockResolvedValue(null),
  revokeByRef: jest.fn().mockResolvedValue(null),
  checkAndGrantPostPopularRewards: jest.fn().mockResolvedValue(undefined),
  formatAuthorLevel: jest.fn(() => ({})),
}));
jest.mock('../../utils/expResponse', () => ({ attachExp: jest.fn((p) => p) }));
jest.mock('../../utils/expEligibility', () => ({
  isPostContentEligible: jest.fn(() => false),
  isCommentEligible: jest.fn(() => false),
}));
jest.mock('../../utils/assets', () => ({ assetUrl: jest.fn((v) => (v ? `https://cdn.test/${v}` : null)) }));

const { query } = require('../../database');
const { simpleCache } = require('../../utils/simpleCache');
const postsRoutes = require('../../routes/posts');

const SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
const adminToken = jwt.sign({ id: 1, role: 'admin' }, SECRET);

function app() {
  const a = express();
  a.use(express.json());
  a.use('/api/posts', postsRoutes);
  return a;
}

function postRow(extra = {}) {
  return {
    id: 5, user_id: 7, title: null, content: '隐藏帖正文', type: 'normal',
    deleted_at: null, hidden_by_admin: 1, created_at: new Date(), updated_at: new Date(),
    author_id: 7, like_count: 0, comment_count: 0, user_liked: 0, ...extra,
  };
}

describe('帖子治理失效（TD-20 / TD-54）', () => {
  beforeEach(() => {
    query.mockReset();
    Object.values(simpleCache).forEach((f) => f.mockClear && f.mockClear());
    simpleCache.get.mockReturnValue(undefined);
    mockAuthenticateToken.mockImplementation((req, _res, next) => {
      req.user = { id: 9, role: 'student' };
      next();
    });
  });

  describe('GET /api/posts/:id（隐藏帖）', () => {
    it('非管理员 → 404，且响应里没有正文', async () => {
      query.mockResolvedValue([postRow()]);
      const res = await supertest(app()).get('/api/posts/5');
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain('隐藏帖正文');
      expect(simpleCache.set).not.toHaveBeenCalled();
    });

    it('管理员 → 200，仍可看到（供后台复核）', async () => {
      query.mockResolvedValue([postRow()]);
      const res = await supertest(app()).get('/api/posts/5').set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.content).toBe('隐藏帖正文');
    });

    it('未隐藏 → 200', async () => {
      query.mockResolvedValue([postRow({ hidden_by_admin: 0 })]);
      const res = await supertest(app()).get('/api/posts/5');
      expect(res.status).toBe(200);
    });
  });

  describe('GET /api/posts/:id/comments', () => {
    it('帖子被隐藏，非管理员 → 404，不读评论也不读缓存', async () => {
      query.mockResolvedValueOnce([{ hidden_by_admin: 1 }]);
      const res = await supertest(app()).get('/api/posts/5/comments');
      expect(res.status).toBe(404);
      expect(query).toHaveBeenCalledTimes(1);
      expect(simpleCache.get).not.toHaveBeenCalled();
    });

    it('帖子已删除 → 404', async () => {
      query.mockResolvedValueOnce([]);
      const res = await supertest(app()).get('/api/posts/5/comments');
      expect(res.status).toBe(404);
    });

    it('帖子正常 → 200', async () => {
      query.mockResolvedValueOnce([{ hidden_by_admin: 0 }]).mockResolvedValueOnce([]);
      const res = await supertest(app()).get('/api/posts/5/comments');
      expect(res.status).toBe(200);
    });
  });

  describe('POST /api/posts/:id/like 与 /comments', () => {
    it('点赞隐藏帖，非管理员 → 404，且不写 post_likes', async () => {
      query.mockResolvedValueOnce([{ id: 5, user_id: 7, hidden_by_admin: 1 }]);
      const res = await supertest(app()).post('/api/posts/5/like');
      expect(res.status).toBe(404);
      expect(query).toHaveBeenCalledTimes(1);
    });

    it('评论隐藏帖，非管理员 → 404，且不写 comments', async () => {
      query.mockResolvedValueOnce([{ id: 5, hidden_by_admin: 1 }]);
      const res = await supertest(app()).post('/api/posts/5/comments').send({ content: 'hi' });
      expect(res.status).toBe(404);
      expect(query).toHaveBeenCalledTimes(1);
    });
  });

  describe('缓存失效（删帖 / 隐藏）', () => {
    it('作者删帖后，清详情、评论、作者主页缓存', async () => {
      mockAuthenticateToken.mockImplementation((req, _res, next) => {
        req.user = { id: 7, role: 'student' };
        next();
      });
      query.mockResolvedValueOnce([{ id: 5, user_id: 7 }]).mockResolvedValue({});
      const res = await supertest(app()).delete('/api/posts/5');
      expect(res.status).toBe(200);
      expect(simpleCache.deleteByPrefix).toHaveBeenCalledWith('post_detail_v2:5:');
      expect(simpleCache.deleteByPrefix).toHaveBeenCalledWith('user_profile_v8:7:');
      expect(simpleCache.delete).toHaveBeenCalledWith('post_comments_v1:5');
    });

    it('管理员隐藏后，清详情、评论、作者主页缓存', async () => {
      mockAuthenticateToken.mockImplementation((req, _res, next) => {
        req.user = { id: 1, role: 'admin' };
        next();
      });
      query.mockResolvedValueOnce([{ id: 5, user_id: 7 }]).mockResolvedValue({});
      const res = await supertest(app()).patch('/api/posts/5/hide');
      expect(res.status).toBe(200);
      expect(simpleCache.deleteByPrefix).toHaveBeenCalledWith('post_detail_v2:5:');
      expect(simpleCache.deleteByPrefix).toHaveBeenCalledWith('user_profile_v8:7:');
    });

    it('他人删帖 → 403，不清缓存', async () => {
      query.mockResolvedValueOnce([{ id: 5, user_id: 7 }]);
      const res = await supertest(app()).delete('/api/posts/5');
      expect(res.status).toBe(403);
      expect(simpleCache.deleteByPrefix).not.toHaveBeenCalled();
    });
  });
});

describe('SimpleCache.deleteByPrefix', () => {
  it('只删前缀匹配的键', () => {
    const { SimpleCache } = jest.requireActual('../../utils/simpleCache');
    const c = new SimpleCache();
    c.set('post_detail_v2:5:u:0', 1, 1000);
    c.set('post_detail_v2:5:u:9', 1, 1000);
    c.set('post_detail_v2:55:u:0', 1, 1000);
    c.deleteByPrefix('post_detail_v2:5:');
    expect(c.get('post_detail_v2:5:u:0')).toBeUndefined();
    expect(c.get('post_detail_v2:5:u:9')).toBeUndefined();
    expect(c.get('post_detail_v2:55:u:0')).toBe(1);
  });
});
