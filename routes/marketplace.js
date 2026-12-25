/**
 * ============================================
 * Square · Second-hand Marketplace API
 * ============================================
 * - 分类 Tabs、筛选、列表/详情、发布、收藏（want）、卖家改状态、编辑
 * - 举报：本期不做
 * - 图片：每个 item 最多 4 张（后端硬限制）
 */
const express = require('express');
const { getJwtSecret } = require('../utils/jwtSecret');
const router = express.Router();
const { query } = require('../database');
const authenticateToken = require('../middleware/auth');
const { checkSanction } = require('../middleware/checkSanction');
const sensitiveWordFilter = require('../middleware/sensitiveWordFilter');
const { publishLimitError } = require('../utils/publishLimits');
const { createNotification } = require('../services/notificationService');
const { assetUrl } = require('../utils/assets');
const { thumbKeyFor, thumbUrl } = require('../utils/thumbs');
const { simpleCache } = require('../utils/simpleCache');
const { uploadBuffer, isObjectStorageConfigured } = require('../services/objectStorage');
const { prepareImageUpload, saveThumbnail } = require('../services/imageProcessing');
const { requireCurrentTerms } = require('../services/termsAcceptance');

const multer = require('multer');
const { withImageSignatureCheck } = require('../utils/imageSignature');
const path = require('path');
const fs = require('fs');
const sanitizeHtml = require('sanitize-html');
const userBlocks = require('../services/userBlocks');
const pushEvents = require('../services/pushEvents');

const MAX_IMAGES_PER_ITEM = 4;
const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8MB
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const extMap = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
// ponytail: Keep this CommonJS route self-contained until shared enums expose a CommonJS entrypoint.
// ponytail: Keep this CommonJS route self-contained; sync these values if shared enums change, until they expose a CommonJS entrypoint.
const DORM_AREAS = new Set(['LY1', 'LY2', 'LY4', 'LY5', 'LY6', 'LY7', 'LY8', 'LY9', 'D1', 'D2', 'D3', 'D4', 'D5']);
const DELIVERY_METHODS = new Set(['pickup', 'delivery']);
const MARKETPLACE_CHAT_MAX_LEN = 1200;
const MARKETPLACE_CHAT_PAGE_SIZE = 100;

function isValidDormArea(x) {
  return !!x && DORM_AREAS.has(String(x).toUpperCase());
}

function normalizeDormArea(x) {
  return String(x || '').toUpperCase();
}

function isAdmin(req) {
  return req.user && req.user.role === 'admin';
}

// 私信线程只有买卖双方能碰。管理员也不例外：读取、代发、改已读状态都会越权
// （管理员对商品本身的管理权限不受影响，见各 canEdit）。TD-52 / #213
function isThreadSeller(req, t) {
  return Number(req.user.id) === Number(t.seller_user_id);
}
function isThreadBuyer(req, t) {
  return Number(req.user.id) === Number(t.buyer_user_id);
}

function parseOptionalUser(req) {
  if (!req.headers.authorization) return null;
  try {
    const jwt = require('jsonwebtoken');
    const token = (req.headers.authorization || '').split(' ')[1];
    if (!token) return null;
    return jwt.verify(token, getJwtSecret());
  } catch (_) {
    return null;
  }
}

function toInt(v, fallback) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function cleanText(input, maxLen) {
  const raw = input == null ? '' : String(input);
  const cleaned = sanitizeHtml(raw, { allowedTags: [], allowedAttributes: {} }).trim();
  if (!maxLen) return cleaned;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function encodeChatCursor(row) {
  return Buffer.from(JSON.stringify({ createdAt: row.created_at, id: Number(row.id) })).toString('base64url');
}

function decodeChatCursor(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof value.createdAt !== 'string' || !Number.isInteger(Number(value.id)) || Number(value.id) <= 0) return null;
    return { createdAt: value.createdAt, id: Number(value.id) };
  } catch (_) {
    return null;
  }
}

function encodeThreadCursor(row) {
  return Buffer.from(JSON.stringify({ lastMessageAt: row.last_message_at, id: Number(row.id) })).toString('base64url');
}

function decodeThreadCursor(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (value.lastMessageAt !== null && typeof value.lastMessageAt !== 'string') return null;
    if (!Number.isInteger(Number(value.id)) || Number(value.id) <= 0) return null;
    return { lastMessageAt: value.lastMessageAt, id: Number(value.id) };
  } catch (_) {
    return null;
  }
}

function ensureUploadsDir(relDir) {
  const dir = path.join(process.cwd(), 'uploads', relDir);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function parseTags(tagsRaw) {
  if (tagsRaw == null || tagsRaw === '') return null;
  if (Array.isArray(tagsRaw)) {
    const arr = tagsRaw.map((s) => cleanText(s, 20)).filter(Boolean).slice(0, 10);
    return arr.length ? arr : null;
  }
  const s = String(tagsRaw).trim();
  if (!s) return null;
  // JSON array
  if (s.startsWith('[')) {
    try {
      const arr = JSON.parse(s);
      if (Array.isArray(arr)) return parseTags(arr);
    } catch (_) {
      // ignore
    }
  }
  // comma separated
  const arr = s
    .split(',')
    .map((x) => cleanText(x, 20))
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 10);
  return arr.length ? arr : null;
}

function formatUserDisplayName(u) {
  if (!u) return null;
  return u.nickname && String(u.nickname).trim() ? String(u.nickname).trim() : (u.username || null);
}

async function notifyMarketplaceMessage({ toUserId, fromUserId, threadId, itemId, itemTitle, preview, path }) {
  try {
    if (await userBlocks.hasBlocked(toUserId, fromUserId)) return;
    const extra = JSON.stringify({
      targetType: 'marketplace_thread',
      targetId: threadId,
      targetTitle: itemTitle || null,
      targetPath: path || `/about/second-hand/chat/${threadId}`,
      itemId,
      content: preview || null,
    });
    const inserted = await query(
      'INSERT INTO notifications (user_id, type, from_user_id, extra) VALUES (?, ?, ?, ?)',
      [toUserId, 'marketplace_chat', fromUserId, extra]
    );
    // 不等推送返回：发消息的人不该被 FCM 拖慢
    void pushEvents.chatMessage({ toUserId, threadId, notificationId: inserted?.insertId });
  } catch (e) {
    console.warn('[marketplace chat notify] skipped:', e && (e.code || e.message || e));
  }
}

function parsePrice(v) {
  if (v == null || v === '') return 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

const itemImagesUpload = withImageSignatureCheck(multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) return cb(new Error('仅支持 jpg / png / webp 格式'));
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) return cb(new Error('仅支持 jpg / png / webp 格式'));
    cb(null, true);
  },
}).array('images', MAX_IMAGES_PER_ITEM));

// ============================================
// 分类 Tabs（公开读）
// ============================================
router.get('/categories', async (req, res) => {
  try {
    const ttlMs = Number(process.env.CACHE_MARKETPLACE_CATEGORIES_TTL_MS || 60 * 60 * 1000);
    const rows = await simpleCache.getOrSet('marketplace:categories:v1', ttlMs, async () => {
      return await query(
        `SELECT id, slug, name_zh, name_en, sort_order
         FROM marketplace_categories
         WHERE is_enabled = 1
         ORDER BY sort_order ASC, id ASC`
      );
    });
    res.status(200).json({ status: 0, message: 'ok', data: rows || [] });
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ status: -1, message: '数据库缺少 marketplace 表，请先执行 migrations/026_marketplace.sql' });
    }
    console.error('marketplace categories error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 列表（公开读 + 可选登录态）
// ============================================
router.get('/items', async (req, res) => {
  try {
    const page = clamp(toInt(req.query.page, 1), 1, 2000);
    const pageSize = clamp(toInt(req.query.pageSize, 20), 1, 50);
    const offset = (page - 1) * pageSize;

    const category = cleanText(req.query.category, 40) || 'all';
    const status = cleanText(req.query.status, 20) || 'all';
    const q = cleanText(req.query.q, 80);
    const priceMinRaw = req.query.priceMin;
    const priceMaxRaw = req.query.priceMax;
    const priceMin = priceMinRaw == null || priceMinRaw === '' ? null : parsePrice(priceMinRaw);
    const priceMax = priceMaxRaw == null || priceMaxRaw === '' ? null : parsePrice(priceMaxRaw);
    if (!(priceMinRaw == null || priceMinRaw === '') && priceMin === null) {
      return res.status(400).json({ status: -1, message: 'priceMin 不合法' });
    }
    if (!(priceMaxRaw == null || priceMaxRaw === '') && priceMax === null) {
      return res.status(400).json({ status: -1, message: 'priceMax 不合法' });
    }

    const where = ['i.deleted_at IS NULL'];
    const params = [];

    if (category && category !== 'all') {
      where.push('c.slug = ?');
      params.push(category);
    }
    if (status && status !== 'all') {
      if (!['on_sale', 'sold'].includes(status)) {
        return res.status(400).json({ status: -1, message: 'status 不合法' });
      }
      where.push('i.status = ?');
      params.push(status);
    }
    if (q) {
      // 简单关键词：标题/描述匹配；tags_json 用 LIKE 兜底（JSON_SEARCH 兼容性不稳定）
      where.push('(i.title LIKE ? OR i.description LIKE ? OR i.tags_json LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (priceMin != null) {
      where.push('i.price >= ?');
      params.push(priceMin);
    }
    if (priceMax != null) {
      where.push('i.price <= ?');
      params.push(priceMax);
    }

    const excluded = userBlocks.excludeSql('i.seller_user_id', await userBlocks.blockedIds(userBlocks.viewerIdFrom(req)));
    if (excluded.params.length) {
      where.push(excluded.sql.replace(/^ AND /, ''));
      params.push(...excluded.params);
    }

    const sql = `
      SELECT
        i.id,
        i.title,
        i.description,
        i.price,
        i.status,
        i.delivery_method,
        i.dorm_area,
        i.tags_json,
        i.wants_count,
        i.views_count,
        i.created_at,
        c.slug AS category,
        c.name_zh AS category_name_zh,
        c.name_en AS category_name_en,
        COALESCE(NULLIF(u.nickname, ''), u.username) AS sellerName,
        u.avatar AS sellerAvatar,
        img.file_path AS cover_path
      FROM marketplace_items i
      JOIN marketplace_categories c ON c.id = i.category_id
      JOIN users u ON u.id = i.seller_user_id
      LEFT JOIN (
        SELECT ii.item_id, ii.file_path
        FROM marketplace_item_images ii
        JOIN (
          SELECT item_id, MIN(sort_order) AS min_sort
          FROM marketplace_item_images
          GROUP BY item_id
        ) x ON x.item_id = ii.item_id AND x.min_sort = ii.sort_order
      ) img ON img.item_id = i.id
      WHERE ${where.join(' AND ')}
      ORDER BY i.created_at DESC, i.id DESC
      LIMIT ${pageSize + 1} OFFSET ${offset}`;
    const rows = await query(sql, params);

    const list = (rows || []).slice(0, pageSize).map((r) => {
      let tags = null;
      if (r.tags_json) {
        try {
          const arr = typeof r.tags_json === 'string' ? JSON.parse(r.tags_json) : r.tags_json;
          tags = Array.isArray(arr) ? arr : null;
        } catch (_) {
          tags = null;
        }
      }
      return {
        id: r.id,
        title: r.title,
        description: r.description || '',
        price: Number(r.price),
        status: r.status,
        delivery_method: r.delivery_method || 'pickup',
        dorm_area: r.dorm_area || null,
        wants_count: r.wants_count,
        views_count: r.views_count != null ? Number(r.views_count) : 0,
        tags: tags || [],
        category: r.category,
        sellerName: r.sellerName,
        sellerAvatar: assetUrl(r.sellerAvatar),
        cover: assetUrl(r.cover_path),
        cover_thumb: thumbUrl(r.cover_path),
        created_at: r.created_at,
      };
    });

    res.status(200).json({
      status: 0,
      message: 'ok',
      data: {
        list,
        hasMore: (rows || []).length > pageSize,
        page,
        pageSize,
      },
    });
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ status: -1, message: '数据库缺少 marketplace 表，请先执行 migrations/026_marketplace.sql' });
    }
    console.error('marketplace list error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 我的发布（登录，只读归属列表）
// GET /api/marketplace/me/items?page=1&pageSize=20
// ============================================
router.get('/me/items', authenticateToken, async (req, res) => {
  try {
    const page = clamp(toInt(req.query.page, 1), 1, 2000);
    const pageSize = clamp(toInt(req.query.pageSize, 20), 1, 50);
    const offset = (page - 1) * pageSize;
    const rows = await query(
      `SELECT
         i.id, i.title, i.description, i.price, i.status,
         i.delivery_method, i.dorm_area, i.tags_json, i.wants_count,
         i.views_count, i.created_at,
         c.slug AS category,
         COALESCE(NULLIF(u.nickname, ''), u.username) AS sellerName,
         u.avatar AS sellerAvatar,
         img.file_path AS cover_path
       FROM marketplace_items i
       JOIN marketplace_categories c ON c.id = i.category_id
       JOIN users u ON u.id = i.seller_user_id
       LEFT JOIN (
         SELECT ii.item_id, ii.file_path
         FROM marketplace_item_images ii
         JOIN (
           SELECT item_id, MIN(sort_order) AS min_sort
           FROM marketplace_item_images
           GROUP BY item_id
         ) x ON x.item_id = ii.item_id AND x.min_sort = ii.sort_order
       ) img ON img.item_id = i.id
       WHERE i.seller_user_id = ? AND i.deleted_at IS NULL
       ORDER BY i.created_at DESC, i.id DESC
       LIMIT ${pageSize + 1} OFFSET ${offset}`,
      [req.user.id]
    );

    const list = (rows || []).slice(0, pageSize).map((row) => {
      let tags = [];
      if (row.tags_json) {
        try {
          const parsed = typeof row.tags_json === 'string' ? JSON.parse(row.tags_json) : row.tags_json;
          tags = Array.isArray(parsed) ? parsed : [];
        } catch (_) {
          tags = [];
        }
      }
      return {
        id: row.id,
        title: row.title,
        description: row.description || '',
        price: Number(row.price),
        status: row.status,
        delivery_method: row.delivery_method || 'pickup',
        dorm_area: row.dorm_area || null,
        tags,
        category: row.category,
        sellerName: row.sellerName,
        sellerAvatar: assetUrl(row.sellerAvatar),
        cover: assetUrl(row.cover_path),
        cover_thumb: thumbUrl(row.cover_path),
        wants_count: Number(row.wants_count) || 0,
        views_count: Number(row.views_count) || 0,
        created_at: row.created_at,
      };
    });

    res.status(200).json({
      status: 0,
      message: 'ok',
      data: { list, hasMore: (rows || []).length > pageSize, page, pageSize },
    });
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ status: -1, message: '数据库缺少 marketplace 表，请先执行 migrations/026_marketplace.sql' });
    }
    console.error('marketplace my items error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// 迁移 089 之前部署也要能用：缺表时按「没有数据」处理
async function ifTable(run, fallback) {
  try {
    return await run();
  } catch (e) {
    if (e && e.code === 'ER_NO_SUCH_TABLE') return fallback;
    throw e;
  }
}

// 详情附带的点赞与卖家摘要（#176）。任何一项取不到都不让详情失败。
async function itemSocial(item, viewer) {
  const social = { likesCount: null, liked: false, seller: {} };
  try {
    const likes = await ifTable(() => query(
      'SELECT COUNT(*) AS c, COALESCE(SUM(user_id = ?), 0) AS mine FROM marketplace_item_likes WHERE item_id = ?',
      [viewer?.id || 0, item.id]
    ), null);
    if (likes?.[0]) {
      social.likesCount = Number(likes[0].c);
      social.liked = Number(likes[0].mine) > 0;
    }
    const seller = await query(
      `SELECT u.avatar, u.created_at,
              (SELECT COUNT(*) FROM marketplace_items x WHERE x.seller_user_id = u.id AND x.status = 'on_sale' AND x.deleted_at IS NULL) AS onSale,
              (SELECT COUNT(*) FROM marketplace_items x WHERE x.seller_user_id = u.id AND x.status = 'sold' AND x.deleted_at IS NULL) AS sold
         FROM users u WHERE u.id = ?`,
      [item.seller_user_id]
    );
    if (seller?.[0]?.onSale !== undefined) {
      social.seller = {
        avatar: seller[0].avatar ? assetUrl(seller[0].avatar) : null,
        joined_at: seller[0].created_at || null,
        on_sale_count: Number(seller[0].onSale),
        sold_count: Number(seller[0].sold),
      };
    }
  } catch (e) {
    console.error('marketplace detail social error:', e);
  }
  return social;
}

// ============================================
// 留言与点赞（#176）
// ============================================
const COMMENT_MAX = 500;
const itemGone = (res) => res.status(404).json({ status: -1, message: '商品不存在或已删除' });
const notReady = (res) => res.status(503).json({ status: -1, message: '留言功能暂未开放' });

async function findItem(id) {
  const rows = await query('SELECT id, seller_user_id, title FROM marketplace_items WHERE id = ? AND deleted_at IS NULL LIMIT 1', [id]);
  return rows?.[0] || null;
}

router.get('/items/:id/comments', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });
    const item = await findItem(id);
    const viewer = parseOptionalUser(req);
    const hidden = await userBlocks.blockedIds(viewer?.id);
    if (!item || hidden.includes(Number(item.seller_user_id))) return itemGone(res);
    const excluded = userBlocks.excludeSql('c.user_id', hidden);
    const rows = await ifTable(() => query(
      `SELECT c.id, c.user_id, c.content, c.created_at, COALESCE(NULLIF(u.nickname, ''), u.username) AS name, u.avatar
         FROM marketplace_item_comments c
         JOIN users u ON u.id = c.user_id
        WHERE c.item_id = ? AND c.deleted_at IS NULL${excluded.sql}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT 50`,
      [id, ...excluded.params]
    ), []);
    const list = (rows || []).map((row) => ({
      id: row.id,
      content: row.content,
      created_at: row.created_at,
      author: { id: row.user_id, name: row.name, avatar: row.avatar ? assetUrl(row.avatar) : null },
      is_seller: Number(row.user_id) === Number(item.seller_user_id),
      can_delete: !!(viewer && (Number(viewer.id) === Number(row.user_id) || viewer.role === 'admin')),
    })).reverse();
    res.status(200).json({ status: 0, message: 'ok', data: { list } });
  } catch (e) {
    console.error('marketplace comments error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

router.post('/items/:id/comments', authenticateToken, requireCurrentTerms, checkSanction, sensitiveWordFilter, async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });
    const content = sanitizeHtml(String(req.body?.content || ''), { allowedTags: [], allowedAttributes: {} }).trim();
    if (!content || content.length > COMMENT_MAX) return res.status(400).json({ status: -1, message: `留言需为 1–${COMMENT_MAX} 字` });
    const item = await findItem(id);
    if (!item) return itemGone(res);
    if (await userBlocks.blockedEitherWay(req.user.id, item.seller_user_id)) return res.status(403).json(userBlocks.REJECTED);
    const result = await query('INSERT INTO marketplace_item_comments (item_id, user_id, content) VALUES (?, ?, ?)', [id, req.user.id, content]);
    createNotification({
      userId: item.seller_user_id, type: 'marketplace_comment', fromUserId: req.user.id,
      extra: { targetType: 'marketplace_item', targetId: id, targetTitle: item.title, targetPath: `/about/second-hand/item/${id}` },
    }).catch(() => {});
    res.status(201).json({ status: 0, message: 'ok', data: { id: result.insertId } });
  } catch (e) {
    if (e && e.code === 'ER_NO_SUCH_TABLE') return notReady(res);
    console.error('marketplace comment create error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

router.delete('/comments/:commentId', authenticateToken, async (req, res) => {
  try {
    const commentId = toInt(req.params.commentId, 0);
    if (!commentId) return res.status(400).json({ status: -1, message: 'id 不合法' });
    const rows = await query('SELECT id, user_id FROM marketplace_item_comments WHERE id = ? AND deleted_at IS NULL LIMIT 1', [commentId]);
    if (!rows?.[0]) return res.status(404).json({ status: -1, message: '留言不存在或已删除' });
    if (Number(rows[0].user_id) !== Number(req.user.id) && !isAdmin(req)) return res.status(403).json({ status: -1, message: '无权限删除' });
    await query('UPDATE marketplace_item_comments SET deleted_at = NOW() WHERE id = ?', [commentId]);
    res.status(200).json({ status: 0, message: 'ok' });
  } catch (e) {
    if (e && e.code === 'ER_NO_SUCH_TABLE') return notReady(res);
    console.error('marketplace comment delete error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

router.post('/items/:id/like', authenticateToken, async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });
    const item = await findItem(id);
    if (!item) return itemGone(res);
    if (await userBlocks.hasBlocked(item.seller_user_id, req.user.id)) return res.status(403).json(userBlocks.REJECTED);
    const removed = await query('DELETE FROM marketplace_item_likes WHERE user_id = ? AND item_id = ?', [req.user.id, id]);
    const liked = !removed?.affectedRows;
    if (liked) await query('INSERT IGNORE INTO marketplace_item_likes (user_id, item_id) VALUES (?, ?)', [req.user.id, id]);
    const count = await query('SELECT COUNT(*) AS c FROM marketplace_item_likes WHERE item_id = ?', [id]);
    res.status(200).json({ status: 0, message: 'ok', data: { liked, likes_count: Number(count?.[0]?.c || 0) } });
  } catch (e) {
    if (e && e.code === 'ER_NO_SUCH_TABLE') return notReady(res);
    console.error('marketplace like error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 详情（公开读 + 可选登录态）
// ============================================
router.get('/items/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });

    const viewer = parseOptionalUser(req);

    const rows = await query(
      `SELECT
         i.*,
         c.slug AS category,
         c.name_zh AS category_name_zh,
         c.name_en AS category_name_en,
         COALESCE(NULLIF(u.nickname, ''), u.username) AS sellerName
       FROM marketplace_items i
       JOIN marketplace_categories c ON c.id = i.category_id
       JOIN users u ON u.id = i.seller_user_id
       WHERE i.id = ? AND i.deleted_at IS NULL
       LIMIT 1`,
      [id]
    );
    if (rows?.[0] && (await userBlocks.blockedIds(viewer?.id)).includes(Number(rows[0].seller_user_id))) {
      return res.status(404).json({ status: -1, message: '商品不存在或已删除' });
    }
    const item = rows && rows[0];
    if (!item) return res.status(404).json({ status: -1, message: '商品不存在或已删除' });

    const imgRows = await query(
      `SELECT id, file_path, sort_order
       FROM marketplace_item_images
       WHERE item_id = ?
       ORDER BY sort_order ASC, id ASC`,
      [id]
    );

    // 浏览量自增（不阻塞主返回也可；这里简单 await）
    await query('UPDATE marketplace_items SET views_count = views_count + 1 WHERE id = ?', [id]);

    const canEdit = !!(viewer && (Number(viewer.id) === Number(item.seller_user_id) || viewer.role === 'admin'));
    let viewerWant = false;
    if (viewer) {
      const w = await query('SELECT 1 FROM marketplace_item_wants WHERE user_id = ? AND item_id = ? LIMIT 1', [viewer.id, id]);
      viewerWant = !!(w && w[0]);
    }

    let tags = null;
    if (item.tags_json) {
      try {
        const arr = typeof item.tags_json === 'string' ? JSON.parse(item.tags_json) : item.tags_json;
        tags = Array.isArray(arr) ? arr : null;
      } catch (_) {
        tags = null;
      }
    }

    const social = await itemSocial(item, viewer);

    res.status(200).json({
      status: 0,
      message: 'ok',
      data: {
        id: item.id,
        title: item.title,
        description: item.description,
        price: Number(item.price),
        status: item.status,
        delivery_method: item.delivery_method || 'pickup',
        dorm_area: item.dorm_area || null,
        tags: tags || [],
        wants_count: item.wants_count,
        views_count: item.views_count + 1, // 已自增
        images: (imgRows || []).map((x) => ({ url: assetUrl(x.file_path), sort_order: x.sort_order })),
        category: item.category,
        likes_count: social.likesCount,
        sellerInfo: { id: item.seller_user_id, name: item.sellerName, ...social.seller },
        viewer: {
          want: viewerWant,
          liked: social.liked,
          canEdit,
        },
        actions: {
          want: !!viewer,
          markSold: canEdit,
        },
        created_at: item.created_at,
        updated_at: item.updated_at,
      },
    });
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ status: -1, message: '数据库缺少 marketplace 表，请先执行 migrations/026_marketplace.sql' });
    }
    console.error('marketplace detail error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 发布（登录，multipart/form-data）
// ============================================
router.post('/items', authenticateToken, requireCurrentTerms, checkSanction, (req, res, next) => {
  itemImagesUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '图片上传失败' });
    next();
  });
}, sensitiveWordFilter, async (req, res) => {
  try {
    const title = cleanText(req.body.title, 120);
    const description = cleanText(req.body.description, 3000);
    const category = cleanText(req.body.category, 40);
    const price = parsePrice(req.body.price);
    const tags = parseTags(req.body.tags);
    const deliveryMethod = cleanText(req.body.delivery_method, 20) || '';
    const dormAreaRaw = cleanText(req.body.dorm_area, 10) || '';
    const dormArea = normalizeDormArea(dormAreaRaw);

    if (!title) return res.status(400).json({ status: -1, message: '标题不能为空' });
    if (!description) return res.status(400).json({ status: -1, message: '描述不能为空' });
    if (!category) return res.status(400).json({ status: -1, message: '请选择分类' });
    if (price == null) return res.status(400).json({ status: -1, message: '价格不合法' });
    const limit = publishLimitError({ title, amount: price });
    if (limit) return res.status(400).json({ status: -1, message: limit });
    if (!DELIVERY_METHODS.has(deliveryMethod)) return res.status(400).json({ status: -1, message: '配送方式不合法' });
    if (!isValidDormArea(dormArea)) return res.status(400).json({ status: -1, message: '宿舍区域不合法' });

    const catRows = await query('SELECT id FROM marketplace_categories WHERE slug = ? AND is_enabled = 1 LIMIT 1', [category]);
    const cat = catRows && catRows[0];
    if (!cat) return res.status(400).json({ status: -1, message: '分类不存在' });

    // 本地/切环境时常见：JWT token 里的用户 id 在当前库不存在 → 外键失败
    const userRows = await query('SELECT id FROM users WHERE id = ? LIMIT 1', [req.user.id]);
    if (!userRows || !userRows[0]) {
      return res.status(401).json({ status: -1, message: '当前登录已失效（用户不存在），请退出后重新登录/注册' });
    }

    const files = req.files || [];
    if (files.length > MAX_IMAGES_PER_ITEM) {
      return res.status(400).json({ status: -1, message: `图片最多 ${MAX_IMAGES_PER_ITEM} 张` });
    }

    const tagsJson = tags && tags.length ? JSON.stringify(tags) : null;
    const ins = await query(
      `INSERT INTO marketplace_items (category_id, seller_user_id, title, description, price, status, tags_json, delivery_method, dorm_area)
       VALUES (?, ?, ?, ?, ?, 'on_sale', ?, ?, ?)`,
      [cat.id, req.user.id, title, description, price, tagsJson, deliveryMethod, dormArea]
    );
    const itemId = ins && ins.insertId;

    const useObjectStorage = isObjectStorageConfigured();
    if (!useObjectStorage) ensureUploadsDir('marketplace/items');

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const ext = extMap[f.mimetype] || '.jpg';
      const key = `marketplace/items/item_${itemId}_${i + 1}${ext}`;
      const prepared = await prepareImageUpload({ key, body: f.buffer, mimetype: f.mimetype });
      if (useObjectStorage) {
        await uploadBuffer(prepared);
      } else {
        const filePath = path.join(process.cwd(), 'uploads', prepared.key);
        fs.writeFileSync(filePath, prepared.body);
      }
      await saveThumbnail(thumbKeyFor(prepared.key), f.buffer, { useObjectStorage });
      await query(
        'INSERT INTO marketplace_item_images (item_id, file_path, sort_order) VALUES (?, ?, ?)',
        [itemId, prepared.key, i]
      );
    }

    res.status(201).json({ status: 0, message: 'ok', data: { id: itemId } });
  } catch (e) {
    console.error('marketplace create error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 编辑（登录，卖家本人或 admin）
// ============================================
router.patch('/items/:id', authenticateToken, async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });

    const rows = await query('SELECT id, seller_user_id, status FROM marketplace_items WHERE id = ? AND deleted_at IS NULL LIMIT 1', [id]);
    const item = rows && rows[0];
    if (!item) return res.status(404).json({ status: -1, message: '商品不存在或已删除' });

    const canEdit = Number(item.seller_user_id) === Number(req.user.id) || isAdmin(req);
    if (!canEdit) return res.status(403).json({ status: -1, message: '无权限' });

    const title = req.body.title != null ? cleanText(req.body.title, 120) : null;
    const description = req.body.description != null ? cleanText(req.body.description, 3000) : null;
    const category = req.body.category != null ? cleanText(req.body.category, 40) : null;
    const price = req.body.price != null ? parsePrice(req.body.price) : null;
    const tags = req.body.tags != null ? parseTags(req.body.tags) : null;
    const deliveryMethod = req.body.delivery_method != null ? cleanText(req.body.delivery_method, 20) : null;
    const dormAreaRaw = req.body.dorm_area != null ? cleanText(req.body.dorm_area, 10) : null;
    const dormArea = dormAreaRaw != null ? normalizeDormArea(dormAreaRaw) : null;

    if (price === null && req.body.price != null) return res.status(400).json({ status: -1, message: '价格不合法' });
    if (title !== null && !title) return res.status(400).json({ status: -1, message: '标题不能为空' });
    const limit = publishLimitError({ title, amount: price });
    if (limit) return res.status(400).json({ status: -1, message: limit });
    if (description !== null && !description) return res.status(400).json({ status: -1, message: '描述不能为空' });
    if (deliveryMethod !== null && !DELIVERY_METHODS.has(deliveryMethod)) return res.status(400).json({ status: -1, message: '配送方式不合法' });
    if (dormArea !== null && !isValidDormArea(dormArea)) return res.status(400).json({ status: -1, message: '宿舍区域不合法' });

    let categoryId = null;
    if (category !== null) {
      if (!category) return res.status(400).json({ status: -1, message: '分类不能为空' });
      const catRows = await query('SELECT id FROM marketplace_categories WHERE slug = ? AND is_enabled = 1 LIMIT 1', [category]);
      const cat = catRows && catRows[0];
      if (!cat) return res.status(400).json({ status: -1, message: '分类不存在' });
      categoryId = cat.id;
    }

    const sets = [];
    const params = [];
    if (title !== null) { sets.push('title = ?'); params.push(title); }
    if (description !== null) { sets.push('description = ?'); params.push(description); }
    if (price !== null) { sets.push('price = ?'); params.push(price); }
    if (categoryId !== null) { sets.push('category_id = ?'); params.push(categoryId); }
    if (tags !== null) { sets.push('tags_json = ?'); params.push(tags && tags.length ? JSON.stringify(tags) : null); }
    if (deliveryMethod !== null) { sets.push('delivery_method = ?'); params.push(deliveryMethod); }
    if (dormArea !== null) { sets.push('dorm_area = ?'); params.push(dormArea); }

    if (!sets.length) return res.status(200).json({ status: 0, message: 'ok', data: { updated: false } });

    await query(`UPDATE marketplace_items SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
    res.status(200).json({ status: 0, message: 'ok', data: { updated: true } });
  } catch (e) {
    console.error('marketplace update error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 状态流转（登录，卖家本人或 admin）
// ============================================
router.post('/items/:id/status', authenticateToken, async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });
    const nextStatus = cleanText(req.body.status, 20);
    if (!['on_sale', 'sold'].includes(nextStatus)) return res.status(400).json({ status: -1, message: 'status 不合法' });

    const rows = await query('SELECT id, seller_user_id, status FROM marketplace_items WHERE id = ? AND deleted_at IS NULL LIMIT 1', [id]);
    const item = rows && rows[0];
    if (!item) return res.status(404).json({ status: -1, message: '商品不存在或已删除' });

    const canEdit = Number(item.seller_user_id) === Number(req.user.id) || isAdmin(req);
    if (!canEdit) return res.status(403).json({ status: -1, message: '无权限' });

    const cur = item.status;
    if (cur === nextStatus) return res.status(200).json({ status: 0, message: 'ok', data: { status: cur } });

    const allowed = new Set();
    if (cur === 'on_sale') {
      allowed.add('sold');
    } else if (cur === 'sold') {
      // sold -> on_sale：仅 admin 允许
      if (isAdmin(req)) allowed.add('on_sale');
    }
    if (!allowed.has(nextStatus)) return res.status(400).json({ status: -1, message: `不允许从 ${cur} 变更为 ${nextStatus}` });

    await query('UPDATE marketplace_items SET status = ? WHERE id = ?', [nextStatus, id]);
    res.status(200).json({ status: 0, message: 'ok', data: { status: nextStatus } });
  } catch (e) {
    console.error('marketplace status error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// Want（收藏）（登录，toggle）
// ============================================
router.post('/items/:id/want', authenticateToken, async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });

    const existRows = await query('SELECT id, seller_user_id FROM marketplace_items WHERE id = ? AND deleted_at IS NULL LIMIT 1', [id]);
    if (!existRows || !existRows[0]) return res.status(404).json({ status: -1, message: '商品不存在或已删除' });

    if (await userBlocks.hasBlocked(existRows[0].seller_user_id, req.user.id)) return res.status(403).json(userBlocks.REJECTED);
    const w = await query('SELECT 1 FROM marketplace_item_wants WHERE user_id = ? AND item_id = ? LIMIT 1', [req.user.id, id]);
    const exists = !!(w && w[0]);
    if (exists) {
      await query('DELETE FROM marketplace_item_wants WHERE user_id = ? AND item_id = ?', [req.user.id, id]);
      await query('UPDATE marketplace_items SET wants_count = GREATEST(0, wants_count - 1) WHERE id = ?', [id]);
    } else {
      await query('INSERT INTO marketplace_item_wants (user_id, item_id) VALUES (?, ?)', [req.user.id, id]);
      await query('UPDATE marketplace_items SET wants_count = wants_count + 1 WHERE id = ?', [id]);
      // 通知卖家
      const itemRow = await query('SELECT seller_user_id, title FROM marketplace_items WHERE id = ? LIMIT 1', [id]);
      if (itemRow && itemRow[0] && itemRow[0].seller_user_id !== req.user.id) {
        createNotification({
          userId: itemRow[0].seller_user_id, type: 'marketplace_want', fromUserId: req.user.id,
          extra: { targetType: 'marketplace_item', targetId: id, targetTitle: itemRow[0].title, targetPath: `/about/second-hand/item/${id}` },
        }).catch(() => {});
      }
    }
    const cntRows = await query('SELECT wants_count FROM marketplace_items WHERE id = ? LIMIT 1', [id]);
    const wantsCount = cntRows && cntRows[0] ? cntRows[0].wants_count : 0;
    res.status(200).json({ status: 0, message: 'ok', data: { want: !exists, wants_count: wantsCount } });
  } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY') {
      // 并发插入：按已收藏处理
      return res.status(200).json({ status: 0, message: 'ok', data: { want: true } });
    }
    console.error('marketplace want error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 删除（登录，卖家本人或 admin，逻辑删除）
// ============================================
router.delete('/items/:id', authenticateToken, async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: 'id 不合法' });

    const rows = await query(
      'SELECT id, seller_user_id FROM marketplace_items WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [id]
    );
    const item = rows && rows[0];
    if (!item) return res.status(404).json({ status: -1, message: '商品不存在或已删除' });

    const canEdit = Number(item.seller_user_id) === Number(req.user.id) || isAdmin(req);
    if (!canEdit) return res.status(403).json({ status: -1, message: '无权限' });

    await query('UPDATE marketplace_items SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    res.status(200).json({ status: 0, message: 'ok', data: { id } });
  } catch (e) {
    console.error('marketplace delete error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 我的收藏（Want 列表）（登录）
// ============================================
router.get('/me/wants', authenticateToken, async (req, res) => {
  try {
    const page = clamp(toInt(req.query.page, 1), 1, 2000);
    const pageSize = clamp(toInt(req.query.pageSize, 30), 1, 50);
    const offset = (page - 1) * pageSize;

    const excluded = userBlocks.excludeSql('i.seller_user_id', await userBlocks.blockedIds(req.user.id));
    const sql = `
      SELECT
        i.id,
        i.title,
        i.description,
        i.price,
        i.status,
        i.delivery_method,
        i.dorm_area,
        i.created_at,
        w.created_at AS wanted_at,
        img.file_path AS cover_path
      FROM marketplace_item_wants w
      JOIN marketplace_items i ON i.id = w.item_id
      LEFT JOIN (
        SELECT ii.item_id, ii.file_path
        FROM marketplace_item_images ii
        JOIN (
          SELECT item_id, MIN(sort_order) AS min_sort
          FROM marketplace_item_images
          GROUP BY item_id
        ) x ON x.item_id = ii.item_id AND x.min_sort = ii.sort_order
      ) img ON img.item_id = i.id
      WHERE w.user_id = ? AND i.deleted_at IS NULL${excluded.sql}
      ORDER BY w.created_at DESC, i.id DESC
      LIMIT ${pageSize + 1} OFFSET ${offset}`;
    const rows = await query(sql, [req.user.id, ...excluded.params]);

    const list = (rows || []).slice(0, pageSize).map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description || '',
      price: Number(r.price),
      status: r.status,
      delivery_method: r.delivery_method || 'pickup',
      dorm_area: r.dorm_area || null,
      cover: assetUrl(r.cover_path),
      cover_thumb: thumbUrl(r.cover_path),
      created_at: r.created_at,
      wanted_at: r.wanted_at,
    }));

    res.status(200).json({
      status: 0,
      message: 'ok',
      data: {
        list,
        hasMore: (rows || []).length > pageSize,
        page,
        pageSize,
      },
    });
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ status: -1, message: '数据库缺少 marketplace 表，请先执行 migrations/026_marketplace.sql' });
    }
    console.error('marketplace me wants error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// Marketplace Chat（登录）
// - buyer: send message in item detail
// - seller: list buyers / open a thread
// ============================================

// 获取当前用户与该商品的线程（若不存在则返回 null）
router.get('/items/:id/chat/thread', authenticateToken, async (req, res) => {
  try {
    const itemId = toInt(req.params.id, 0);
    if (!itemId) return res.status(400).json({ status: -1, message: 'id 不合法' });
    const rows = await query(
      'SELECT id, seller_user_id, buyer_user_id, last_message_at, seller_last_read_at, buyer_last_read_at FROM marketplace_chat_threads WHERE item_id = ? AND buyer_user_id = ? LIMIT 1',
      [itemId, req.user.id]
    );
    let t = rows && rows[0];
    if (t && (await userBlocks.blockedEitherWay(req.user.id, t.seller_user_id))) t = null;
    res.status(200).json({ status: 0, message: 'ok', data: t || null });
  } catch (e) {
    console.error('marketplace chat thread get error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// 买家：在商品详情页发送私聊（自动创建线程）
router.post('/items/:id/chat/messages', authenticateToken, async (req, res) => {
  try {
    const itemId = toInt(req.params.id, 0);
    if (!itemId) return res.status(400).json({ status: -1, message: 'id 不合法' });
    const content = cleanText(req.body && req.body.content, MARKETPLACE_CHAT_MAX_LEN);
    if (!content) return res.status(400).json({ status: -1, message: '内容不能为空' });

    const itemRows = await query('SELECT id, title, seller_user_id FROM marketplace_items WHERE id = ? AND deleted_at IS NULL LIMIT 1', [itemId]);
    const it = itemRows && itemRows[0];
    if (!it) return res.status(404).json({ status: -1, message: '商品不存在或已删除' });
    if (Number(it.seller_user_id) === Number(req.user.id)) {
      return res.status(400).json({ status: -1, message: '卖家不能以买家身份发起对话' });
    }

    if (await userBlocks.blockedEitherWay(req.user.id, it.seller_user_id)) return res.status(403).json(userBlocks.REJECTED);

    // get or create thread
    let threadId = null;
    const thRows = await query(
      'SELECT id FROM marketplace_chat_threads WHERE item_id = ? AND buyer_user_id = ? LIMIT 1',
      [itemId, req.user.id]
    );
    if (thRows && thRows[0]) {
      threadId = thRows[0].id;
    } else {
      const ins = await query(
        'INSERT INTO marketplace_chat_threads (item_id, seller_user_id, buyer_user_id, last_message_at, buyer_last_read_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
        [itemId, it.seller_user_id, req.user.id]
      );
      threadId = ins && ins.insertId;
    }

    const insMsg = await query(
      'INSERT INTO marketplace_chat_messages (thread_id, sender_user_id, content) VALUES (?, ?, ?)',
      [threadId, req.user.id, content]
    );
    await query('UPDATE marketplace_chat_threads SET last_message_at = CURRENT_TIMESTAMP WHERE id = ?', [threadId]);

    await notifyMarketplaceMessage({
      toUserId: it.seller_user_id,
      fromUserId: req.user.id,
      threadId,
      itemId,
      itemTitle: it.title,
      preview: content.slice(0, 120),
      path: `/about/second-hand/chat/${threadId}`,
    });

    res.status(201).json({ status: 0, message: 'ok', data: { thread_id: threadId, id: insMsg && insMsg.insertId } });
  } catch (e) {
    console.error('marketplace chat buyer send error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// 卖家：列出某商品的所有买家询问线程
router.get('/items/:id/chat/threads', authenticateToken, async (req, res) => {
  try {
    const itemId = toInt(req.params.id, 0);
    if (!itemId) return res.status(400).json({ status: -1, message: 'id 不合法' });

    const itemRows = await query('SELECT id, title, seller_user_id FROM marketplace_items WHERE id = ? AND deleted_at IS NULL LIMIT 1', [itemId]);
    const it = itemRows && itemRows[0];
    if (!it) return res.status(404).json({ status: -1, message: '商品不存在或已删除' });
    const isSeller = Number(it.seller_user_id) === Number(req.user.id);
    if (!isSeller) return res.status(403).json({ status: -1, message: '无权限' });

    const excluded = userBlocks.excludeSql('t.buyer_user_id', await userBlocks.blockedEitherIds(req.user.id));
    const rows = await query(
      `SELECT
        t.id, t.buyer_user_id, t.last_message_at, t.seller_last_read_at,
        u.username, u.nickname, u.avatar,
        (SELECT m.content FROM marketplace_chat_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_content,
        (
          SELECT COUNT(*)
          FROM marketplace_chat_messages m2
          WHERE m2.thread_id = t.id
            AND m2.sender_user_id = t.buyer_user_id
            AND (t.seller_last_read_at IS NULL OR m2.created_at > t.seller_last_read_at)
        ) AS unread_count
       FROM marketplace_chat_threads t
       LEFT JOIN users u ON u.id = t.buyer_user_id
       WHERE t.item_id = ?${excluded.sql}
       ORDER BY t.last_message_at DESC, t.id DESC
       LIMIT 200`,
      [itemId, ...excluded.params]
    );

    const list = (rows || []).map((r) => ({
      thread_id: r.id,
      buyer: {
        id: r.buyer_user_id,
        name: formatUserDisplayName({ nickname: r.nickname, username: r.username }) || 'Buyer',
        avatar: assetUrl(r.avatar),
      },
      last_message_at: r.last_message_at,
      last_content: r.last_content || null,
      unread_count: Number(r.unread_count || 0),
      seller_last_read_at: r.seller_last_read_at || null,
    }));

    res.status(200).json({ status: 0, message: 'ok', data: { item: { id: it.id, title: it.title }, list } });
  } catch (e) {
    console.error('marketplace chat threads list error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// ============================================
// 我的全部私信会话（买家 + 卖家两侧合并）
// GET /api/marketplace/chat/threads?limit=
// ------------------------------------------------------------
// 为什么需要它（P2B-02）：原有的线程列表是**per-item 且仅卖家**（上面那条），
// 于是"买家/卖家都看不到自己所有的会话"——买家只能重新点开商品才能找到旧会话。
// migrations/029 已经把两侧索引建好了（seller_user_id / buyer_user_id + last_message_at），
// 所以这里只是一条查询，**不需要迁移**。
// ============================================
router.get('/chat/threads', authenticateToken, async (req, res) => {
  try {
    const userId = Number(req.user.id);
    const limitNum = clamp(toInt(req.query.limit, 50), 1, 100);
    const cursor = req.query.cursor == null ? null : decodeThreadCursor(req.query.cursor);
    if (req.query.cursor != null && !cursor) return res.status(400).json({ status: -1, message: 'cursor 不合法' });
    const cursorSql = cursor
      ? cursor.lastMessageAt === null
        ? ' AND t.last_message_at IS NULL AND t.id < ?'
        : ' AND (t.last_message_at < ? OR (t.last_message_at = ? AND t.id < ?) OR t.last_message_at IS NULL)'
      : '';
    const params = cursor
      ? cursor.lastMessageAt === null
        ? [userId, userId, userId, userId, cursor.id]
        : [userId, userId, userId, userId, cursor.lastMessageAt, cursor.lastMessageAt, cursor.id]
      : [userId, userId, userId, userId];

    // 任一方屏蔽，会话从双方列表里隐藏（解除后恢复）
    const hidden = await userBlocks.blockedEitherIds(userId);
    const notSeller = userBlocks.excludeSql('t.seller_user_id', hidden);
    const notBuyer = userBlocks.excludeSql('t.buyer_user_id', hidden);
    params.push(...notSeller.params, ...notBuyer.params);

    const rows = await query(
      `SELECT t.id, t.item_id, t.seller_user_id, t.buyer_user_id, t.last_message_at,
              t.seller_last_read_at, t.buyer_last_read_at,
              i.title AS item_title, i.deleted_at AS item_deleted_at,
              sb.username AS seller_username, sb.nickname AS seller_nickname, sb.avatar AS seller_avatar,
              bb.username AS buyer_username, bb.nickname AS buyer_nickname, bb.avatar AS buyer_avatar,
              (SELECT m.content FROM marketplace_chat_messages m
                WHERE m.thread_id = t.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_content,
              (SELECT COUNT(*) FROM marketplace_chat_messages m3
                WHERE m3.thread_id = t.id
                  AND (
                    (t.seller_user_id = ? AND m3.sender_user_id = t.buyer_user_id
                      AND (t.seller_last_read_at IS NULL OR m3.created_at > t.seller_last_read_at))
                    OR
                    (t.buyer_user_id = ? AND m3.sender_user_id = t.seller_user_id
                      AND (t.buyer_last_read_at IS NULL OR m3.created_at > t.buyer_last_read_at))
                  )) AS unread_count
         FROM marketplace_chat_threads t
         JOIN marketplace_items i ON i.id = t.item_id
         LEFT JOIN users sb ON sb.id = t.seller_user_id
         LEFT JOIN users bb ON bb.id = t.buyer_user_id
        WHERE (t.seller_user_id = ? OR t.buyer_user_id = ?)${cursorSql}${notSeller.sql}${notBuyer.sql}
        ORDER BY t.last_message_at DESC, t.id DESC
        LIMIT ${limitNum + 1}`,
      params
    );

    const pageRows = rows || [];
    const hasMore = pageRows.length > limitNum;
    const visibleRows = pageRows.slice(0, limitNum);
    const list = visibleRows.map((r) => {
      const iAmSeller = Number(r.seller_user_id) === userId;
      const peer = iAmSeller
        ? { id: r.buyer_user_id, username: r.buyer_username, nickname: r.buyer_nickname, avatar: r.buyer_avatar }
        : { id: r.seller_user_id, username: r.seller_username, nickname: r.seller_nickname, avatar: r.seller_avatar };
      return {
        thread_id: r.id,
        item: { id: r.item_id, title: r.item_title || null, available: !r.item_deleted_at },
        role: iAmSeller ? 'seller' : 'buyer',
        peer: {
          id: peer.id,
          name: formatUserDisplayName(peer),
          avatar: peer.avatar ? assetUrl(peer.avatar) : null,
        },
        last_message_at: r.last_message_at || null,
        last_content: r.last_content || null,
        unread_count: Number(r.unread_count || 0),
      };
    });

    res.status(200).json({
      status: 0,
      message: 'ok',
      data: { list, hasMore, nextCursor: hasMore ? encodeThreadCursor(pageRows[limitNum - 1]) : null },
    });
  } catch (e) {
    console.error('marketplace my chat threads error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// 获取某线程消息（买家或卖家可访问）
router.get('/chat/threads/:threadId/messages', authenticateToken, async (req, res) => {
  try {
    const threadId = toInt(req.params.threadId, 0);
    if (!threadId) return res.status(400).json({ status: -1, message: 'threadId 不合法' });
    const cursor = req.query.cursor == null ? null : decodeChatCursor(req.query.cursor);
    if (req.query.cursor != null && !cursor) return res.status(400).json({ status: -1, message: 'cursor 不合法' });
    // since_id：只要比它新的消息（轮询用），与历史游标二选一
    const sinceId = req.query.since_id == null ? null : Number(req.query.since_id);
    if (sinceId !== null && (cursor || !/^\d+$/.test(String(req.query.since_id)) || !Number.isSafeInteger(sinceId))) {
      return res.status(400).json({ status: -1, message: 'since_id 不合法' });
    }

    const thRows = await query(
      `SELECT t.id, t.item_id, t.seller_user_id, t.buyer_user_id, t.seller_last_read_at, t.buyer_last_read_at,
        i.title AS item_title, i.price AS item_price, i.status AS item_status, i.deleted_at AS item_deleted_at,
        (SELECT ii.file_path FROM marketplace_item_images ii
          WHERE ii.item_id = i.id ORDER BY ii.sort_order ASC, ii.id ASC LIMIT 1) AS item_cover_path,
        su.username AS seller_username, su.nickname AS seller_nickname, su.avatar AS seller_avatar,
        bu.username AS buyer_username, bu.nickname AS buyer_nickname, bu.avatar AS buyer_avatar
       FROM marketplace_chat_threads t
       JOIN marketplace_items i ON i.id = t.item_id
       LEFT JOIN users su ON su.id = t.seller_user_id
       LEFT JOIN users bu ON bu.id = t.buyer_user_id
       WHERE t.id = ? LIMIT 1`,
      [threadId]
    );
    const t = thRows && thRows[0];
    if (!t) return res.status(404).json({ status: -1, message: '对话不存在' });
    if (await userBlocks.blockedEitherWay(t.seller_user_id, t.buyer_user_id)) return res.status(404).json({ status: -1, message: '对话不存在' });
    const isParticipant = isThreadSeller(req, t) || isThreadBuyer(req, t);
    if (!isParticipant) return res.status(403).json({ status: -1, message: '无权限' });

    const messageParams = [threadId];
    const cursorWhere = cursor
      ? ' AND (m.created_at < ? OR (m.created_at = ? AND m.id < ?))'
      : sinceId !== null
        ? ' AND m.id > ?'
        : '';
    if (cursor) messageParams.push(cursor.createdAt, cursor.createdAt, cursor.id);
    else if (sinceId !== null) messageParams.push(sinceId);
    const rows = await query(
      `SELECT m.id, m.thread_id, m.sender_user_id, m.content, m.created_at,
        u.username, u.nickname, u.avatar
       FROM marketplace_chat_messages m
       LEFT JOIN users u ON u.id = m.sender_user_id
       WHERE m.thread_id = ?${cursorWhere}
       ORDER BY ${sinceId !== null ? 'm.id ASC' : 'm.created_at DESC, m.id DESC'}
       LIMIT ${MARKETPLACE_CHAT_PAGE_SIZE + 1}`,
      messageParams
    );
    const pageRows = rows || [];
    const hasMore = pageRows.length > MARKETPLACE_CHAT_PAGE_SIZE;
    const visibleRows = pageRows.slice(0, MARKETPLACE_CHAT_PAGE_SIZE);
    if (sinceId === null) visibleRows.reverse();
    const list = visibleRows.map((r) => ({
      id: r.id,
      sender_user_id: r.sender_user_id,
      sender: {
        id: r.sender_user_id,
        name: formatUserDisplayName({ nickname: r.nickname, username: r.username }) || 'User',
        avatar: assetUrl(r.avatar),
      },
      content: r.content,
      created_at: r.created_at,
    }));

    // 聊天页顶部要显示"在和谁聊、聊的是哪件商品"，以及对方读到哪里（显示"已读"）
    const viewerIsSeller = Number(req.user.id) === Number(t.seller_user_id);
    const viewerIsBuyer = Number(req.user.id) === Number(t.buyer_user_id);
    const peerSide = viewerIsSeller ? 'buyer' : 'seller';
    const peerId = peerSide === 'buyer' ? t.buyer_user_id : t.seller_user_id;
    const peerUser = {
      nickname: t[`${peerSide}_nickname`],
      username: t[`${peerSide}_username`],
    };
    const peerAvatar = t[`${peerSide}_avatar`];

    res.status(200).json({
      status: 0,
      message: 'ok',
      data: {
        thread: {
          id: t.id,
          item_id: t.item_id,
          item_title: t.item_title,
          seller_user_id: t.seller_user_id,
          buyer_user_id: t.buyer_user_id,
          seller_last_read_at: t.seller_last_read_at,
          buyer_last_read_at: t.buyer_last_read_at,
          role: viewerIsSeller ? 'seller' : viewerIsBuyer ? 'buyer' : null,
          peer: {
            id: peerId,
            name: formatUserDisplayName(peerUser) || (peerSide === 'buyer' ? 'Buyer' : 'Seller'),
            avatar: peerAvatar ? assetUrl(peerAvatar) : null,
          },
          peer_last_read_at: (peerSide === 'buyer' ? t.buyer_last_read_at : t.seller_last_read_at) || null,
          item: {
            id: t.item_id,
            title: t.item_title || null,
            price: t.item_price == null ? null : Number(t.item_price),
            status: t.item_status || null,
            cover: t.item_cover_path ? assetUrl(t.item_cover_path) : null,
            available: !t.item_deleted_at,
          },
        },
        list,
        hasMore,
        nextCursor: hasMore && sinceId === null ? encodeChatCursor(pageRows[MARKETPLACE_CHAT_PAGE_SIZE - 1]) : null,
      },
    });
  } catch (e) {
    console.error('marketplace chat messages get error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// 发送消息（买家或卖家）
router.post('/chat/threads/:threadId/messages', authenticateToken, async (req, res) => {
  try {
    const threadId = toInt(req.params.threadId, 0);
    if (!threadId) return res.status(400).json({ status: -1, message: 'threadId 不合法' });
    const content = cleanText(req.body && req.body.content, MARKETPLACE_CHAT_MAX_LEN);
    if (!content) return res.status(400).json({ status: -1, message: '内容不能为空' });

    const thRows = await query(
      `SELECT t.id, t.item_id, t.seller_user_id, t.buyer_user_id, i.title AS item_title
       FROM marketplace_chat_threads t
       JOIN marketplace_items i ON i.id = t.item_id
       WHERE t.id = ? LIMIT 1`,
      [threadId]
    );
    const t = thRows && thRows[0];
    if (!t) return res.status(404).json({ status: -1, message: '对话不存在' });
    if (await userBlocks.blockedEitherWay(t.seller_user_id, t.buyer_user_id)) return res.status(403).json(userBlocks.REJECTED);
    const isSeller = isThreadSeller(req, t);
    const isBuyer = isThreadBuyer(req, t);
    if (!isSeller && !isBuyer) return res.status(403).json({ status: -1, message: '无权限' });

    const ins = await query('INSERT INTO marketplace_chat_messages (thread_id, sender_user_id, content) VALUES (?, ?, ?)', [threadId, req.user.id, content]);
    await query('UPDATE marketplace_chat_threads SET last_message_at = CURRENT_TIMESTAMP WHERE id = ?', [threadId]);

    // 通知对方
    const toUserId = isSeller ? t.buyer_user_id : t.seller_user_id;
    await notifyMarketplaceMessage({
      toUserId,
      fromUserId: req.user.id,
      threadId,
      itemId: t.item_id,
      itemTitle: t.item_title,
      preview: content.slice(0, 120),
      path: `/about/second-hand/chat/${threadId}`,
    });

    res.status(201).json({ status: 0, message: 'ok', data: { id: ins && ins.insertId } });
  } catch (e) {
    console.error('marketplace chat send error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

// 标记线程已读（更新当前角色 last_read_at）
router.post('/chat/threads/:threadId/read', authenticateToken, async (req, res) => {
  try {
    const threadId = toInt(req.params.threadId, 0);
    if (!threadId) return res.status(400).json({ status: -1, message: 'threadId 不合法' });
    const thRows = await query('SELECT id, seller_user_id, buyer_user_id FROM marketplace_chat_threads WHERE id = ? LIMIT 1', [threadId]);
    const t = thRows && thRows[0];
    if (!t) return res.status(404).json({ status: -1, message: '对话不存在' });
    if (await userBlocks.blockedEitherWay(t.seller_user_id, t.buyer_user_id)) return res.status(403).json(userBlocks.REJECTED);
    const isSeller = isThreadSeller(req, t);
    const isBuyer = isThreadBuyer(req, t);
    if (!isSeller && !isBuyer) return res.status(403).json({ status: -1, message: '无权限' });
    if (isSeller) {
      await query('UPDATE marketplace_chat_threads SET seller_last_read_at = CURRENT_TIMESTAMP WHERE id = ?', [threadId]);
    } else {
      await query('UPDATE marketplace_chat_threads SET buyer_last_read_at = CURRENT_TIMESTAMP WHERE id = ?', [threadId]);
    }
    // 信箱联动：读了这个对话，信箱里这条对话的私信通知也算读了（只动自己的通知）。
    // 尽力而为：失败不影响已读边界，信箱里点一下仍可手动消掉。
    let notificationsRead = 0;
    try {
      const r = await query(
        `UPDATE notifications SET is_read = 1
          WHERE user_id = ? AND type = 'marketplace_chat' AND is_read = 0
            AND JSON_EXTRACT(extra, '$.targetId') = ?`,
        [req.user.id, threadId]
      );
      notificationsRead = Number((r && r.affectedRows) || 0);
    } catch (err) {
      console.warn('[marketplace chat read] notifications not updated:', err && (err.code || err.message || err));
    }
    res.status(200).json({ status: 0, message: 'ok', data: { thread_id: threadId, notifications_read: notificationsRead } });
  } catch (e) {
    console.error('marketplace chat read error:', e);
    res.status(500).json({ status: -1, message: '服务器错误，请稍后重试' });
  }
});

module.exports = router;

