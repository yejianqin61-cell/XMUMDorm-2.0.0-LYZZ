/**
 * ============================================
 * Clubs API (社团广场)
 * ============================================
 * Tabs:
 * - Recommend: mixed feed (activity/post)
 * - Activities
 * - ClubsList
 * - Posts
 *
 * MVP:
 * - Read-only lists + detail
 * - Like/view/follow endpoints can be added later
 */
const express = require('express');
const router = express.Router();
const { pool, query } = require('../database');
const sanitizeHtml = require('sanitize-html');
const authenticateToken = require('../middleware/auth');
const { checkSanction } = require('../middleware/checkSanction');
const { requireCurrentTerms } = require('../services/termsAcceptance');
const sensitiveWordFilter = require('../middleware/sensitiveWordFilter');
const { createNotification, createNotificationBatch } = require('../services/notificationService');
const { parseOptionalUser } = require('../utils/parseOptionalUser');
const { assetUrl } = require('../utils/assets');
const { uploadBuffer, isObjectStorageConfigured } = require('../services/objectStorage');
const { prepareImageUpload } = require('../services/imageProcessing');
const multer = require('multer');
const { withImageSignatureCheck } = require('../utils/imageSignature');
const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const userBlocks = require('../services/userBlocks');

const CLUB_CATEGORIES = new Set(['music', 'tech', 'culture', 'sport', 'art']);
const ACTIVITY_STATUS = new Set(['upcoming', 'ongoing', 'ended']);

function viewerIsSiteAdmin(viewer) {
  return !!(viewer && String(viewer.role || '') === 'admin');
}

function isSiteAdmin(req) {
  return req.user && req.user.role === 'admin';
}

function cleanText(input, maxLen) {
  const raw = input == null ? '' : String(input);
  const cleaned = sanitizeHtml(raw, { allowedTags: [], allowedAttributes: {} }).trim();
  if (!maxLen) return cleaned;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

function toInt(v, fallback) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

function formatExportDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function exportFileName(value) {
  return String(value || '社团活动报名成员')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || '社团活动报名成员';
}

function safeSpreadsheetText(value) {
  const text = value == null ? '' : String(value);
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function computeActivityStatus(startTime, endTime) {
  const now = Date.now();
  const s = startTime ? new Date(startTime).getTime() : NaN;
  const e = endTime ? new Date(endTime).getTime() : NaN;
  if (!Number.isFinite(s)) return 'upcoming';
  if (now < s) return 'upcoming';
  if (Number.isFinite(e) && now > e) return 'ended';
  return 'ongoing';
}

function computeActivityStatus2(row) {
  const override = row && row.status ? String(row.status) : '';
  if (override && ACTIVITY_STATUS.has(override)) return override;
  return computeActivityStatus(row?.start_time, row?.end_time);
}

/** 两个可空时间取较新者（社团最近动态） */
function latestOf(...values) {
  const times = values.filter(Boolean).map((v) => new Date(v).getTime()).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

function normalizeClubCategory(x) {
  const s = String(x || '').toLowerCase();
  return CLUB_CATEGORIES.has(s) ? s : null;
}

function normalizeActivityStatus(x) {
  const s = String(x || '').toLowerCase();
  return ACTIVITY_STATUS.has(s) ? s : null;
}

function extFromMime(mime, originalName) {
  const extMap = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
  const e = extMap[mime];
  if (e) return e;
  const byName = path.extname(originalName || '').toLowerCase();
  return byName || '.jpg';
}

function ensureUploadsDir(relDir) {
  const dir = path.join(process.cwd(), 'uploads', relDir);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 解析 JSON 图片数组（MySQL JSON：mysql2 可能返回 string | Buffer | 已解析的 Array）
 * @param {unknown} raw
 * @param {number} maxLen
 * @returns {string[]}
 */
function parseJsonImageArray(raw, maxLen) {
  if (raw == null || raw === '') return [];
  try {
    let v = raw;
    if (Buffer.isBuffer(raw)) v = JSON.parse(raw.toString('utf8'));
    else if (typeof raw === 'string') v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter(Boolean).map(String).slice(0, maxLen);
  } catch {
    return [];
  }
}

const clubLogoUpload = withImageSignatureCheck(multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const okMime = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype);
    const okExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext);
    if (!okMime || !okExt) return cb(new Error('仅支持 jpg / png / webp / gif 格式'));
    cb(null, true);
  },
}).single('logo'));

async function saveClubLogo(file, clubId) {
  if (!file || !file.buffer) return null;
  const ext = extFromMime(file.mimetype, file.originalname);
  const key = `clubs/club_${clubId}${ext}`;
  const useObjectStorage = isObjectStorageConfigured();
  const prepared = await prepareImageUpload({ key, body: file.buffer, mimetype: file.mimetype });
  if (useObjectStorage) {
    await uploadBuffer(prepared);
    return prepared.key;
  }
  ensureUploadsDir('clubs');
  const outPath = path.join(process.cwd(), 'uploads', prepared.key);
  fs.writeFileSync(outPath, prepared.body);
  return prepared.key;
}

async function saveClubPostImage(file, postId, index) {
  if (!file || !file.buffer) return null;
  const ext = extFromMime(file.mimetype, file.originalname);
  const key = `clubs/posts/cp_${postId}_${index}${ext}`;
  const useObjectStorage = isObjectStorageConfigured();
  const prepared = await prepareImageUpload({ key, body: file.buffer, mimetype: file.mimetype });
  if (useObjectStorage) {
    await uploadBuffer(prepared);
    return prepared.key;
  }
  ensureUploadsDir('clubs/posts');
  const outPath = path.join(process.cwd(), 'uploads', prepared.key);
  fs.writeFileSync(outPath, prepared.body);
  return prepared.key;
}

async function saveActivityImage(file, activityId, index) {
  if (!file || !file.buffer) return null;
  const ext = extFromMime(file.mimetype, file.originalname);
  const key = `clubs/activities/act_${activityId}_${index}${ext}`;
  const useObjectStorage = isObjectStorageConfigured();
  const prepared = await prepareImageUpload({ key, body: file.buffer, mimetype: file.mimetype });
  if (useObjectStorage) {
    await uploadBuffer(prepared);
    return prepared.key;
  }
  ensureUploadsDir('clubs/activities');
  const outPath = path.join(process.cwd(), 'uploads', prepared.key);
  fs.writeFileSync(outPath, prepared.body);
  return prepared.key;
}

function activityImageKeysFromRow(row) {
  let keys = parseJsonImageArray(row?.images, 4);
  if (!keys.length && row?.cover) keys = [String(row.cover)];
  return keys;
}

/** @returns {{ cover: string|null, images: Array<{ url: string }> }} */
function activityMediaForClient(row) {
  const keys = activityImageKeysFromRow(row);
  const urls = keys.map((k) => assetUrl(k)).filter(Boolean);
  return {
    cover: urls[0] || null,
    images: urls.map((url) => ({ url })),
  };
}

const activityImagesUpload = withImageSignatureCheck(multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const okMime = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype);
    const okExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext);
    if (!okMime || !okExt) return cb(new Error('仅支持 jpg / png / webp / gif 格式'));
    cb(null, true);
  },
}).array('images', 4));

async function getStatsForTargets(targetType, ids) {
  if (!ids.length) return new Map();
  const placeholders = ids.map(() => '?').join(',');
  const params = [targetType, ...ids];
  const likesSql = `SELECT target_id, COUNT(*) AS c FROM club_likes WHERE target_type = ? AND target_id IN (${placeholders}) GROUP BY target_id`;
  const viewsSql = `SELECT target_id, COUNT(*) AS c FROM club_views WHERE target_type = ? AND target_id IN (${placeholders}) GROUP BY target_id`;
  const [likesRows, viewsRows] = await Promise.all([query(likesSql, params), query(viewsSql, params)]);
  const likes = new Map((likesRows || []).map((r) => [Number(r.target_id), Number(r.c)]));
  const views = new Map((viewsRows || []).map((r) => [Number(r.target_id), Number(r.c)]));
  const out = new Map();
  for (const id of ids) {
    out.set(Number(id), { likes: likes.get(Number(id)) || 0, views: views.get(Number(id)) || 0 });
  }
  return out;
}

async function getActivityRegistrationMap(activityIds, viewerId = null) {
  if (!Array.isArray(activityIds) || activityIds.length === 0) {
    return { counts: new Map(), viewer: new Map() };
  }
  const placeholders = activityIds.map(() => '?').join(',');
  const countRows = await query(
    `SELECT activity_id, COUNT(*) AS c
     FROM club_activity_registrations
     WHERE status = 'registered' AND activity_id IN (${placeholders})
     GROUP BY activity_id`,
    activityIds
  );
  const counts = new Map((countRows || []).map((row) => [Number(row.activity_id), Number(row.c) || 0]));
  const viewer = new Map();
  if (viewerId) {
    const viewerRows = await query(
      `SELECT activity_id, status
       FROM club_activity_registrations
       WHERE user_id = ? AND activity_id IN (${placeholders})`,
      [viewerId, ...activityIds]
    );
    for (const row of viewerRows || []) {
      viewer.set(Number(row.activity_id), String(row.status || 'cancelled') === 'registered');
    }
  }
  return { counts, viewer };
}

async function getViewerLikedMap(userId, targetType, ids) {
  if (!userId || !ids.length) return new Map();
  const placeholders = ids.map(() => '?').join(',');
  const rows = await query(
    `SELECT target_id FROM club_likes WHERE user_id = ? AND target_type = ? AND target_id IN (${placeholders})`,
    [userId, targetType, ...ids]
  );
  return new Map((rows || []).map((r) => [Number(r.target_id), true]));
}


/** Mutation acknowledgements use a fresh database count; clients never infer it locally. */
async function getClubLikeCount(targetType, targetId) {
  const rows = await query(
    'SELECT COUNT(*) AS c FROM club_likes WHERE target_type = ? AND target_id = ?',
    [targetType, targetId]
  );
  return Number(rows?.[0]?.c || 0);
}

async function userCanManageClub(userId, clubId) {
  if (!userId || !clubId) return false;
  const rows = await query(
    'SELECT role FROM club_members WHERE club_id = ? AND user_id = ? LIMIT 1',
    [clubId, userId]
  );
  const r = rows && rows[0];
  if (!r) return false;
  return String(r.role) === 'admin';
}

async function userIsClubMember(userId, clubId) {
  if (!userId || !clubId) return false;
  const rows = await query(
    'SELECT 1 AS ok FROM club_members WHERE club_id = ? AND user_id = ? LIMIT 1',
    [clubId, userId]
  );
  return !!(rows && rows[0]);
}

/** 远程库尚未执行 037 迁移时避免整页 500 */
function isMissingClubCommentsTable(err) {
  return err && err.code === 'ER_NO_SUCH_TABLE' && String(err.sqlMessage || '').includes('club_comments');
}

/** 表存在但缺少 deleted_at（旧表结构 / 漏加列） */
function isUnknownClubCommentsDeletedAtColumn(err) {
  const msg = String(err?.sqlMessage || err?.message || '').toLowerCase();
  if (!msg.includes('deleted_at')) return false;
  return err?.code === 'ER_BAD_FIELD_ERROR' || Number(err?.errno) === 1054;
}

async function getClubCommentCount(targetType, targetId) {
  try {
    const rows = await query(
      'SELECT COUNT(*) AS c FROM club_comments WHERE target_type = ? AND target_id = ? AND deleted_at IS NULL',
      [targetType, targetId]
    );
    return rows && rows[0] ? Number(rows[0].c) : 0;
  } catch (e) {
    if (isMissingClubCommentsTable(e)) return 0;
    if (isUnknownClubCommentsDeletedAtColumn(e)) {
      const rows = await query(
        'SELECT COUNT(*) AS c FROM club_comments WHERE target_type = ? AND target_id = ?',
        [targetType, targetId]
      );
      return rows && rows[0] ? Number(rows[0].c) : 0;
    }
    throw e;
  }
}

function mapClubCommentRows(rows) {
  const all = rows || [];
  const top = all.filter((r) => r.parent_id == null);
  const replies = all.filter((r) => r.parent_id != null);
  return top.map((t) => ({
    id: t.id,
    user_id: t.user_id,
    parent_id: t.parent_id,
    content: t.content,
    created_at: t.created_at,
    author: {
      username: t.username,
      nickname: t.nickname,
      avatar: t.avatar ? assetUrl(t.avatar) : null,
    },
    replies: replies
      .filter((r) => r.parent_id === t.id)
      .map((r) => ({
        id: r.id,
        user_id: r.user_id,
        parent_id: r.parent_id,
        content: r.content,
        created_at: r.created_at,
        author: {
          username: r.username,
          nickname: r.nickname,
          avatar: r.avatar ? assetUrl(r.avatar) : null,
        },
      })),
  }));
}

async function fetchClubCommentsTree(targetType, targetId) {
  const sqlWithDeleted = `SELECT c.id, c.user_id, c.parent_id, c.content, c.created_at,
            u.username, u.nickname, u.avatar
     FROM club_comments c
     LEFT JOIN users u ON u.id = c.user_id
     WHERE c.target_type = ? AND c.target_id = ? AND c.deleted_at IS NULL
     ORDER BY c.created_at ASC`;
  const sqlNoDeletedCol = `SELECT c.id, c.user_id, c.parent_id, c.content, c.created_at,
            u.username, u.nickname, u.avatar
     FROM club_comments c
     LEFT JOIN users u ON u.id = c.user_id
     WHERE c.target_type = ? AND c.target_id = ?
     ORDER BY c.created_at ASC`;
  try {
    const rows = await query(sqlWithDeleted, [targetType, targetId]);
    return mapClubCommentRows(rows);
  } catch (e) {
    if (isMissingClubCommentsTable(e)) return [];
    if (isUnknownClubCommentsDeletedAtColumn(e)) {
      const rows = await query(sqlNoDeletedCol, [targetType, targetId]);
      return mapClubCommentRows(rows);
    }
    throw e;
  }
}

async function insertClubComment(req, res, next, targetType, targetId) {
  try {
    const userId = Number(req.user?.id);
    const { content, parent_id: parentId } = req.body || {};
    const safeContent = cleanText(content, 500);
    if (!targetId) return res.status(400).json({ status: -1, message: '参数错误' });
    if (!safeContent) return res.status(400).json({ status: -1, message: '评论内容不能为空' });
    const exists = await query(
      targetType === 'activity'
        ? 'SELECT id FROM club_activities WHERE id = ? LIMIT 1'
        : 'SELECT id FROM club_posts WHERE id = ? LIMIT 1',
      [targetId]
    );
    if (!exists || !exists[0]) {
      return res.status(404).json({ status: -1, message: targetType === 'activity' ? '活动不存在' : '内容不存在' });
    }

    let parentIdNum = null;
    if (parentId != null && parentId !== '') {
      parentIdNum = parseInt(parentId, 10);
      let parentRow;
      try {
        parentRow = await query(
          'SELECT id, parent_id FROM club_comments WHERE id = ? AND target_type = ? AND target_id = ? AND deleted_at IS NULL',
          [parentIdNum, targetType, targetId]
        );
      } catch (e) {
        if (isUnknownClubCommentsDeletedAtColumn(e)) {
          parentRow = await query(
            'SELECT id, parent_id FROM club_comments WHERE id = ? AND target_type = ? AND target_id = ?',
            [parentIdNum, targetType, targetId]
          );
        } else {
          throw e;
        }
      }
      if (!parentRow || !parentRow[0]) {
        return res.status(400).json({ status: -1, message: '回复的评论不存在' });
      }
      if (parentRow[0].parent_id != null) {
        return res.status(400).json({ status: -1, message: '仅支持二级评论，不能回复回复' });
      }
    }

    if (parentIdNum) {
      const [parent] = (await query('SELECT user_id FROM club_comments WHERE id = ?', [parentIdNum])) || [];
      if (await userBlocks.hasBlocked(parent?.user_id, userId)) return res.status(403).json(userBlocks.REJECTED);
    }

    const result = await query(
      'INSERT INTO club_comments (target_type, target_id, user_id, parent_id, content) VALUES (?, ?, ?, ?, ?)',
      [targetType, targetId, userId, parentIdNum, safeContent]
    );
    const rows = await query(
      `SELECT c.id, c.user_id, c.parent_id, c.content, c.created_at, u.username, u.nickname, u.avatar
       FROM club_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?`,
      [result.insertId]
    );
    const row = rows && rows[0];
    const data = row
      ? {
          id: row.id,
          user_id: row.user_id,
          parent_id: row.parent_id,
          content: row.content,
          created_at: row.created_at,
          author: {
            username: row.username,
            nickname: row.nickname,
            avatar: row.avatar ? assetUrl(row.avatar) : null,
          },
        }
      : { id: result.insertId, content: safeContent, created_at: new Date().toISOString() };

    // 通知社团管理员 + 被回复者
    try {
      let clubId = null;
      if (targetType === 'activity') {
        const [a] = await query('SELECT club_id FROM club_activities WHERE id = ?', [targetId]);
        clubId = a?.club_id;
      } else {
        const [p] = await query('SELECT club_id FROM club_posts WHERE id = ?', [targetId]);
        clubId = p?.club_id;
      }
      if (clubId) {
        const admins = await query('SELECT user_id FROM club_members WHERE club_id = ? AND role = ?', [clubId, 'admin']);
        const adminIds = admins.map((a) => a.user_id).filter((id) => id !== userId);
        if (adminIds.length > 0) {
          createNotificationBatch(adminIds, { type: 'club_comment', fromUserId: userId, extra: { targetType: `club_${targetType}`, targetId, targetPath: targetType === 'activity' ? `/about/club/activity/${targetId}` : `/about/club/post/${targetId}`, content: safeContent.slice(0, 80) } }).catch(() => {});
        }
        if (parentIdNum) {
          const [pc] = await query('SELECT user_id FROM club_comments WHERE id = ?', [parentIdNum]);
          if (pc && pc.user_id && pc.user_id !== userId && !adminIds.includes(pc.user_id)) {
            createNotification({ userId: pc.user_id, type: 'club_comment', fromUserId: userId, extra: { targetType: `club_${targetType}`, targetId, targetPath: targetType === 'activity' ? `/about/club/activity/${targetId}` : `/about/club/post/${targetId}`, content: safeContent.slice(0, 80) } }).catch(() => {});
          }
        }
      }
    } catch (_) {}

    res.json({ status: 0, message: 'ok', data });
  } catch (e) {
    if (isMissingClubCommentsTable(e)) {
      return res.status(503).json({
        status: -1,
        message: '数据库尚未创建 club_comments 表。请在当前库执行 migrations/037_club_comments.sql（例如：node scripts/apply-sql-file.js migrations/037_club_comments.sql，需使用与线上相同的 DATABASE_URL）',
      });
    }
    next(e);
  }
}

async function deleteClubComment(req, res, next, targetType) {
  try {
    const targetId = toInt(req.params.id, 0);
    const commentId = toInt(req.params.commentId, 0);
    if (!targetId || !commentId) return res.status(400).json({ status: -1, message: '参数错误' });
    let rows;
    try {
      rows = await query(
        'SELECT id, user_id FROM club_comments WHERE id = ? AND target_type = ? AND target_id = ? AND deleted_at IS NULL',
        [commentId, targetType, targetId]
      );
    } catch (e) {
      if (isUnknownClubCommentsDeletedAtColumn(e)) {
        rows = await query(
          'SELECT id, user_id FROM club_comments WHERE id = ? AND target_type = ? AND target_id = ?',
          [commentId, targetType, targetId]
        );
      } else {
        throw e;
      }
    }
    if (!rows || !rows[0]) return res.status(404).json({ status: -1, message: '评论不存在或已删除' });
    if (rows[0].user_id !== req.user.id && !isSiteAdmin(req)) {
      return res.status(403).json({ status: -1, message: '只能删除自己的评论' });
    }
    try {
      await query('UPDATE club_comments SET deleted_at = CURRENT_TIMESTAMP WHERE id = ?', [commentId]);
    } catch (e) {
      if (isUnknownClubCommentsDeletedAtColumn(e)) {
        await query('DELETE FROM club_comments WHERE id = ?', [commentId]);
      } else {
        throw e;
      }
    }
    res.json({ status: 0, message: '删除成功' });
  } catch (e) {
    if (isMissingClubCommentsTable(e)) {
      return res.status(503).json({
        status: -1,
        message: '数据库尚未创建 club_comments 表，请先在当前库执行 migrations/037_club_comments.sql',
      });
    }
    next(e);
  }
}

// =========================
// Tabs meta (optional)
// GET /api/clubs/tabs
// =========================
router.get('/tabs', async (req, res) => {
  res.json({
    status: 0,
    data: [
      { slug: 'recommend', name_zh: '推荐', name_en: 'Recommend' },
      { slug: 'activities', name_zh: '活动', name_en: 'Activities' },
      { slug: 'clubs', name_zh: '社团大全', name_en: 'Clubs' },
      { slug: 'posts', name_zh: '日常', name_en: 'Posts' },
    ],
  });
});

// =========================
// User search by email (site admin)
// GET /api/clubs/users/search?email=
// =========================
router.get('/users/search', authenticateToken, async (req, res, next) => {
  try {
    if (!isSiteAdmin(req)) return res.status(403).json({ status: -1, message: '无权限' });
    const email = cleanText(req.query.email, 120);
    if (!email) return res.json({ status: 0, data: { list: [] } });
    const rows = await query(
      'SELECT id, email, username, nickname, avatar, role FROM users WHERE email LIKE ? ORDER BY id DESC LIMIT 20',
      [`%${email}%`]
    );
    res.json({
      status: 0,
      data: {
        list: (rows || []).map((u) => ({
          id: u.id,
          email: u.email,
          username: u.username,
          nickname: u.nickname,
          avatar: u.avatar ? assetUrl(u.avatar) : null,
          role: u.role,
        })),
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// User search by email (club admin)
// GET /api/clubs/:id/users/search?email=
// =========================
router.get('/:id/users/search', authenticateToken, async (req, res, next) => {
  try {
    const clubId = toInt(req.params.id, 0);
    if (!clubId) return res.status(400).json({ status: -1, message: '参数错误' });
    const userId = Number(req.user?.id);
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });

    const email = cleanText(req.query.email, 120);
    if (!email) return res.json({ status: 0, data: { list: [] } });
    const rows = await query(
      'SELECT id, email, username, nickname, avatar, role FROM users WHERE email LIKE ? ORDER BY id DESC LIMIT 20',
      [`%${email}%`]
    );
    res.json({
      status: 0,
      data: {
        list: (rows || []).map((u) => ({
          id: u.id,
          email: u.email,
          username: u.username,
          nickname: u.nickname,
          avatar: u.avatar ? assetUrl(u.avatar) : null,
          role: u.role,
        })),
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// Create club (site admin)
// POST /api/clubs  (multipart/form-data)
// fields: name, category, description, ig, xhs, signupLink, contactText, adminEmail(optional)
// file: logo
// =========================
router.post('/', authenticateToken, (req, res, next) => {
  clubLogoUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '上传失败' });
    next();
  });
}, async (req, res, next) => {
  try {
    if (!isSiteAdmin(req)) return res.status(403).json({ status: -1, message: '无权限' });
    const name = cleanText(req.body?.name, 120);
    const category = normalizeClubCategory(req.body?.category);
    const description = cleanText(req.body?.description, 2000);
    const contactText = cleanText(req.body?.contactText, 255);
    const signupLink = cleanText(req.body?.signupLink, 500);
    const ig = cleanText(req.body?.ig, 80);
    const xhs = cleanText(req.body?.xhs, 120);
    const adminEmail = cleanText(req.body?.adminEmail, 120);

    if (!name) return res.status(400).json({ status: -1, message: '社团名字不能为空' });
    if (!category) return res.status(400).json({ status: -1, message: '社团分类不能为空' });

    const r = await query(
      'INSERT INTO clubs (name, category, avatar, description, contact_text, signup_link, ig, xhs) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)',
      [name, category, description || null, contactText || null, signupLink || null, ig || null, xhs || null]
    );
    const clubId = r.insertId;

    // upload logo if provided
    if (req.file) {
      const key = await saveClubLogo(req.file, clubId);
      if (key) await query('UPDATE clubs SET avatar = ? WHERE id = ?', [key, clubId]);
    }

    // assign admin: provided email (if exists) + creator (req.user.id)
    const adminIds = new Set([Number(req.user.id)]);
    if (adminEmail) {
      const urows = await query('SELECT id FROM users WHERE email = ? LIMIT 1', [adminEmail]);
      if (urows && urows[0]) adminIds.add(Number(urows[0].id));
    }
    for (const uid of adminIds) {
      await query(
        'INSERT INTO club_members (club_id, user_id, role) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE role = VALUES(role)',
        [clubId, uid, 'admin']
      );
    }

    res.status(201).json({ status: 0, data: { id: clubId } });
  } catch (e) {
    next(e);
  }
});

// =========================
// Update activity status (club admin or site admin)
// PATCH /api/clubs/activities/:id/status { status }
// 必须注册在 PATCH /:id 之前，避免被误匹配
// =========================
router.patch('/activities/:id/status', authenticateToken, async (req, res, next) => {
  try {
    const activityId = toInt(req.params.id, 0);
    const status = normalizeActivityStatus(req.body?.status);
    if (!activityId || !status) return res.status(400).json({ status: -1, message: '参数错误' });

    const rows = await query('SELECT id, club_id FROM club_activities WHERE id = ? LIMIT 1', [activityId]);
    const a = rows && rows[0];
    if (!a) return res.status(404).json({ status: -1, message: '活动不存在' });

    const clubId = Number(a.club_id);
    const userId = Number(req.user?.id);
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });

    await query('UPDATE club_activities SET status = ? WHERE id = ?', [status, activityId]);
    res.json({ status: 0, message: 'ok' });
  } catch (e) {
    next(e);
  }
});

// =========================
// Update club (club admin or site admin)
// PATCH /api/clubs/:id (multipart/form-data)
// =========================
router.patch('/:id', authenticateToken, (req, res, next) => {
  clubLogoUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '上传失败' });
    next();
  });
}, async (req, res, next) => {
  try {
    const clubId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id);
    if (!clubId) return res.status(400).json({ status: -1, message: '参数错误' });
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });

    const name = cleanText(req.body?.name, 120);
    const category = normalizeClubCategory(req.body?.category);
    const description = cleanText(req.body?.description, 2000);
    const contactText = cleanText(req.body?.contactText, 255);
    const signupLink = cleanText(req.body?.signupLink, 500);
    const ig = cleanText(req.body?.ig, 80);
    const xhs = cleanText(req.body?.xhs, 120);

    const fields = [];
    const params = [];
    if (name) { fields.push('name = ?'); params.push(name); }
    if (category) { fields.push('category = ?'); params.push(category); }
    if (description != null) { fields.push('description = ?'); params.push(description || null); }
    if (contactText != null) { fields.push('contact_text = ?'); params.push(contactText || null); }
    if (signupLink != null) { fields.push('signup_link = ?'); params.push(signupLink || null); }
    if (ig != null) { fields.push('ig = ?'); params.push(ig || null); }
    if (xhs != null) { fields.push('xhs = ?'); params.push(xhs || null); }

    if (req.file) {
      const key = await saveClubLogo(req.file, clubId);
      if (key) {
        fields.push('avatar = ?');
        params.push(key);
      }
    }

    if (!fields.length) return res.json({ status: 0, message: 'ok' });
    params.push(clubId);
    await query(`UPDATE clubs SET ${fields.join(', ')} WHERE id = ?`, params);
    res.json({ status: 0, message: 'ok' });
  } catch (e) {
    next(e);
  }
});

// =========================
// Add member/admin by email (club admin or site admin)
// POST /api/clubs/:id/members { email, role }
// =========================
router.post('/:id/members', authenticateToken, async (req, res, next) => {
  try {
    const clubId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id);
    if (!clubId) return res.status(400).json({ status: -1, message: '参数错误' });
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });

    const email = cleanText(req.body?.email, 120);
    const role = String(req.body?.role || 'member').toLowerCase() === 'admin' ? 'admin' : 'member';
    if (!email) return res.status(400).json({ status: -1, message: '邮箱不能为空' });

    const urows = await query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
    if (!urows || !urows[0]) return res.status(404).json({ status: -1, message: '未找到该用户' });
    const targetUserId = Number(urows[0].id);

    await query(
      'INSERT INTO club_members (club_id, user_id, role) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE role = VALUES(role)',
      [clubId, targetUserId, role]
    );

    res.json({ status: 0, message: '已添加' });
  } catch (e) {
    next(e);
  }
});

// =========================
// Remove member (club admin or site admin)
// DELETE /api/clubs/:id/members/:userId
// =========================
router.delete('/:id/members/:userId', authenticateToken, async (req, res, next) => {
  try {
    const clubId = toInt(req.params.id, 0);
    const targetUserId = toInt(req.params.userId, 0);
    const requesterId = Number(req.user?.id);
    if (!clubId || !targetUserId || !requesterId) {
      return res.status(400).json({ status: -1, message: '参数错误' });
    }
    const canManage = isSiteAdmin(req) || (await userCanManageClub(requesterId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });

    const members = await query(
      'SELECT user_id, role FROM club_members WHERE club_id = ? AND user_id = ? LIMIT 1',
      [clubId, targetUserId]
    );
    const member = members && members[0];
    if (!member) return res.status(404).json({ status: -1, message: '成员不存在' });

    if (String(member.role) === 'admin') {
      const adminRows = await query(
        "SELECT COUNT(*) AS c FROM club_members WHERE club_id = ? AND role = 'admin'",
        [clubId]
      );
      if (Number(adminRows?.[0]?.c || 0) <= 1) {
        return res.status(400).json({ status: -1, message: '不能移除最后一个社团管理员' });
      }
    }

    await query('DELETE FROM club_members WHERE club_id = ? AND user_id = ? LIMIT 1', [clubId, targetUserId]);
    return res.json({ status: 0, data: { userId: targetUserId, removed: true } });
  } catch (e) {
    next(e);
  }
});

// =========================
// Create activity (club admin or site admin)
// POST /api/clubs/:id/activities
// JSON body 或 multipart/form-data（字段 + 最多 4 张 images）
// =========================
router.post('/:id/activities', authenticateToken, requireCurrentTerms, checkSanction, (req, res, next) => {
  const ct = String(req.headers['content-type'] || '');
  if (ct.toLowerCase().includes('multipart/form-data')) {
    return activityImagesUpload(req, res, (err) => {
      if (err) return res.status(400).json({ status: -1, message: err.message || '上传失败' });
      next();
    });
  }
  next();
}, sensitiveWordFilter, async (req, res, next) => {
  try {
    const clubId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id);
    if (!clubId) return res.status(400).json({ status: -1, message: '参数错误' });
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });

    const title = cleanText(req.body?.title, 160);
    const summary = cleanText(req.body?.summary, 255);
    const location = cleanText(req.body?.location, 160);
    const signupLink = cleanText(req.body?.signupLink, 500);
    const tag = normalizeClubCategory(req.body?.tag);
    const startTime = req.body?.time ? new Date(String(req.body.time)) : null;
    const endTime = req.body?.endTime ? new Date(String(req.body.endTime)) : null;
    const status = normalizeActivityStatus(req.body?.status);

    if (!title) return res.status(400).json({ status: -1, message: '标题不能为空' });
    const st = startTime && !Number.isNaN(startTime.getTime()) ? startTime : null;
    const et = endTime && !Number.isNaN(endTime.getTime()) ? endTime : null;

    const r = await query(
      `
      INSERT INTO club_activities
        (club_id, title, tag, summary, cover, start_time, end_time, location, signup_link, status)
      VALUES
        (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
      `,
      [clubId, title, tag || null, summary || null, st, et, location || null, signupLink || null, status || null]
    );
    const activityId = r.insertId;

    const files = Array.isArray(req.files) ? req.files : [];
    const paths = [];
    for (let i = 0; i < Math.min(4, files.length); i += 1) {
      const key = await saveActivityImage(files[i], activityId, i);
      if (key) paths.push(key);
    }
    if (paths.length) {
      try {
        await query('UPDATE club_activities SET images = ?, cover = ? WHERE id = ?', [
          JSON.stringify(paths),
          paths[0],
          activityId,
        ]);
      } catch (_) {
        await query('UPDATE club_activities SET cover = ? WHERE id = ?', [paths[0], activityId]);
      }
    }

    res.status(201).json({ status: 0, data: { id: activityId } });
  } catch (e) {
    next(e);
  }
});

// =========================
// Create club post (club admin or site admin)
// POST /api/clubs/:id/posts — JSON 或 multipart（最多 4 张 images）
// =========================
router.post('/:id/posts', authenticateToken, requireCurrentTerms, checkSanction, (req, res, next) => {
  const ct = String(req.headers['content-type'] || '');
  if (ct.toLowerCase().includes('multipart/form-data')) {
    return activityImagesUpload(req, res, (err) => {
      if (err) return res.status(400).json({ status: -1, message: err.message || '上传失败' });
      next();
    });
  }
  next();
}, sensitiveWordFilter, async (req, res, next) => {
  try {
    const clubId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id);
    if (!clubId) return res.status(400).json({ status: -1, message: '参数错误' });
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });

    const title = cleanText(req.body?.title, 160);
    const content = cleanText(req.body?.content, 8000);
    if (!content) return res.status(400).json({ status: -1, message: '内容不能为空' });

    const r = await query(
      'INSERT INTO club_posts (club_id, title, content, images) VALUES (?, ?, ?, NULL)',
      [clubId, title || null, content]
    );
    const postId = r.insertId;

    const files = Array.isArray(req.files) ? req.files : [];
    const paths = [];
    for (let i = 0; i < Math.min(4, files.length); i += 1) {
      const key = await saveClubPostImage(files[i], postId, i);
      if (key) paths.push(key);
    }
    if (paths.length) {
      await query('UPDATE club_posts SET images = ? WHERE id = ?', [JSON.stringify(paths), postId]);
    }

    res.status(201).json({ status: 0, data: { id: postId } });
  } catch (e) {
    next(e);
  }
});

// 浏览去重窗口（进程内；多实例下各记一次，可接受）
const VIEW_WINDOW_MS = 10 * 60 * 1000;
const VIEW_KEYS_MAX = 10000;
const viewSeen = new Map(); // key -> 过期时间

function recentlyViewed(key) {
  return (viewSeen.get(key) || 0) > Date.now();
}

function markViewed(key) {
  if (viewSeen.size >= VIEW_KEYS_MAX) {
    const now = Date.now();
    for (const [k, exp] of viewSeen) if (exp <= now) viewSeen.delete(k);
    // 仍然满（被刷）就整体清掉：宁可多记几次，也不让内存无限长
    if (viewSeen.size >= VIEW_KEYS_MAX) viewSeen.clear();
  }
  viewSeen.set(key, Date.now() + VIEW_WINDOW_MS);
}

// =========================
// Track view
// POST /api/clubs/views { targetType: 'activity'|'post', targetId }
// =========================
router.post('/views', async (req, res, next) => {
  try {
    const targetType = String(req.body?.targetType || '').toLowerCase();
    const targetId = toInt(req.body?.targetId, 0);
    if (!['activity', 'post'].includes(targetType)) return res.status(400).json({ status: -1, message: '参数错误' });
    if (!targetId) return res.status(400).json({ status: -1, message: '参数错误' });
    const u = parseOptionalUser(req);
    const viewerId = u?.id ? Number(u.id) : null;
    // 同一人（或同一 IP 的游客）对同一目标，窗口期内只记一次
    const viewKey = `${targetType}:${targetId}:${viewerId ? `u${viewerId}` : `ip${req.ip}`}`;
    if (recentlyViewed(viewKey)) return res.json({ status: 0, message: 'ok' });
    const target = await query(
      targetType === 'activity'
        ? 'SELECT id FROM club_activities WHERE id = ? LIMIT 1'
        : 'SELECT id FROM club_posts WHERE id = ? LIMIT 1',
      [targetId]
    );
    if (!target || target.length === 0) return res.status(404).json({ status: -1, message: '内容不存在' });
    await query(
      'INSERT INTO club_views (target_type, target_id, viewer_user_id) VALUES (?, ?, ?)',
      [targetType, targetId, viewerId]
    );
    markViewed(viewKey);
    return res.json({ status: 0, message: 'ok' });
  } catch (e) {
    next(e);
  }
});

// =========================
// Toggle like
// POST /api/clubs/likes/toggle { targetType, targetId }
// =========================
router.post('/likes/toggle', authenticateToken, async (req, res, next) => {
  try {
    const userId = Number(req.user?.id);
    const targetType = String(req.body?.targetType || '').toLowerCase();
    const targetId = toInt(req.body?.targetId, 0);
    if (!['activity', 'post'].includes(targetType)) return res.status(400).json({ status: -1, message: '参数错误' });
    if (!targetId) return res.status(400).json({ status: -1, message: '参数错误' });

    const rows = await query(
      'SELECT 1 AS ok FROM club_likes WHERE user_id = ? AND target_type = ? AND target_id = ? LIMIT 1',
      [userId, targetType, targetId]
    );
    const liked = !!(rows && rows[0]);
    if (liked) {
      await query('DELETE FROM club_likes WHERE user_id = ? AND target_type = ? AND target_id = ? LIMIT 1', [userId, targetType, targetId]);
      const count = await getClubLikeCount(targetType, targetId);
      return res.json({ status: 0, data: { targetType, targetId, liked: false, count } });
    }
    await query('INSERT INTO club_likes (user_id, target_type, target_id) VALUES (?, ?, ?)', [userId, targetType, targetId]);
    const count = await getClubLikeCount(targetType, targetId);
    // 通知社团管理员
    try {
      let clubId = null;
      if (targetType === 'activity') {
        const [a] = await query('SELECT club_id FROM club_activities WHERE id = ?', [targetId]);
        clubId = a?.club_id;
      } else if (targetType === 'post') {
        const [p] = await query('SELECT club_id FROM club_posts WHERE id = ?', [targetId]);
        clubId = p?.club_id;
      }
      if (clubId) {
        const admins = await query('SELECT user_id FROM club_members WHERE club_id = ? AND role = ?', [clubId, 'admin']);
        const adminIds = admins.map((a) => a.user_id).filter((id) => id !== userId);
        if (adminIds.length > 0) {
          createNotificationBatch(adminIds, { type: 'club_like', fromUserId: userId, extra: { targetType: `club_${targetType}`, targetId, targetPath: targetType === 'activity' ? `/about/club/activity/${targetId}` : `/about/club/post/${targetId}` } }).catch(() => {});
        }
      }
    } catch (_) {}
    return res.json({ status: 0, data: { targetType, targetId, liked: true, count } });
  } catch (e) {
    next(e);
  }
});

// =========================
// Toggle follow club
// POST /api/clubs/:id/follow
// =========================
router.post('/:id/follow', authenticateToken, async (req, res, next) => {
  try {
    const clubId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id);
    if (!clubId) return res.status(400).json({ status: -1, message: '参数错误' });
    const clubs = await query('SELECT id FROM clubs WHERE id = ? LIMIT 1', [clubId]);
    if (!clubs || !clubs[0]) return res.status(404).json({ status: -1, message: '社团不存在' });

    const rows = await query('SELECT 1 AS ok FROM club_follows WHERE user_id = ? AND club_id = ? LIMIT 1', [userId, clubId]);
    const following = !!(rows && rows[0]);
    if (following) {
      await query('DELETE FROM club_follows WHERE user_id = ? AND club_id = ? LIMIT 1', [userId, clubId]);
      const followerRows = await query('SELECT COUNT(*) AS c FROM club_follows WHERE club_id = ?', [clubId]);
      const followers = Number(followerRows?.[0]?.c || 0);
      return res.json({ status: 0, data: { clubId, following: false, followers } });
    }
    await query('INSERT INTO club_follows (user_id, club_id) VALUES (?, ?)', [userId, clubId]);
    const followerRows = await query('SELECT COUNT(*) AS c FROM club_follows WHERE club_id = ?', [clubId]);
    const followers = Number(followerRows?.[0]?.c || 0);
    // 通知社团管理员
    try {
      const admins = await query('SELECT user_id FROM club_members WHERE club_id = ? AND role = ?', [clubId, 'admin']);
      const adminIds = admins.map((a) => a.user_id).filter((id) => id !== userId);
      if (adminIds.length > 0) {
        createNotificationBatch(adminIds, { type: 'club_follow', fromUserId: userId, extra: { targetType: 'club', targetId: clubId, targetPath: `/about/club/${clubId}` } }).catch(() => {});
      }
    } catch (_) {}
    return res.json({ status: 0, data: { clubId, following: true, followers } });
  } catch (e) {
    next(e);
  }
});

// =========================
// My clubs (memberships)
// GET /api/clubs/me/clubs
// =========================
router.get('/me/clubs', authenticateToken, async (req, res, next) => {
  try {
    const userId = Number(req.user?.id);
    const isSiteAdmin = req.user?.role === 'admin';
    const rows = await query(
      isSiteAdmin
        ? `SELECT c.*, 'admin' AS member_role,
                  (SELECT COUNT(*) FROM club_follows f2 WHERE f2.club_id = c.id) AS followers
           FROM clubs c
           ORDER BY c.id DESC
           LIMIT 200`
        : `SELECT c.*, m.role AS member_role,
                  (SELECT COUNT(*) FROM club_follows f2 WHERE f2.club_id = c.id) AS followers
           FROM club_members m
           JOIN clubs c ON c.id = m.club_id
           WHERE m.user_id = ?
           ORDER BY (m.role='admin') DESC, m.created_at DESC, c.id DESC
           LIMIT 200`,
      isSiteAdmin ? [] : [userId]
    );

    // include=followed：App 社团首页要把「只关注、没加入」的也排出来；单独一个字段，list 的含义不变
    let followed;
    if (req.query.include === 'followed') {
      const followedRows = await query(
        `SELECT c.id, c.name, c.avatar
           FROM club_follows f
           JOIN clubs c ON c.id = f.club_id
          WHERE f.user_id = ?
          ORDER BY c.id DESC
          LIMIT 100`,
        [userId]
      );
      followed = (followedRows || []).map((r) => ({ id: r.id, name: r.name, avatar: r.avatar ? assetUrl(r.avatar) : null }));
    }

    res.json({
      status: 0,
      data: {
        list: (rows || []).map((r) => ({
          id: r.id,
          name: r.name,
          avatar: r.avatar ? assetUrl(r.avatar) : null,
          description: r.description || '',
          followers: Number(r.followers || 0),
          role: r.member_role,
        })),
        ...(followed ? { followed } : {}),
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// Recommend feed (mixed)
// GET /api/clubs/feed?page=&pageSize=
// =========================
router.get('/feed', async (req, res, next) => {
  try {
    const viewer = parseOptionalUser(req);
    const viewerId = viewer?.id ? Number(viewer.id) : null;
    const page = Math.max(1, toInt(req.query.page, 1));
    const pageSize = Math.min(30, Math.max(5, toInt(req.query.pageSize, 10)));
    const offset = (page - 1) * pageSize;
    // clubId 可选：社团主页的动态流只看本社团；不传则看全站动态。
    const rawClubId = req.query.clubId;
    const clubId = rawClubId === undefined || rawClubId === '' ? null : toInt(rawClubId, 0);
    if (clubId !== null && clubId <= 0) {
      return res.status(400).json({ status: -1, message: '无效社团ID' });
    }
    const clubFilter = (alias) => (clubId === null ? '' : `WHERE ${alias}.club_id = ?`);
    const clubParams = clubId === null ? [] : [clubId];
    // 每类各取 offset+pageSize 条前缀，合并后再切页：保证跨页顺序稳定，
    // 不会像「两类各取一页再拼」那样在第 2 页漏掉或重复条目。
    const prefixLimit = offset + pageSize;

    const [actRows, postRows] = await Promise.all([
      query(
        `
      SELECT a.*, c.name AS club_name, c.category AS club_category, c.avatar AS club_avatar
      FROM club_activities a
      JOIN clubs c ON c.id = a.club_id
      ${clubFilter('a')}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ${prefixLimit};
      `,
        clubParams
      ),
      query(
        `
      SELECT p.id, p.title,
             SUBSTRING(COALESCE(p.content, ''), 1, 800) AS content,
             p.images, p.created_at, p.club_id, c.name AS club_name, c.category AS club_category, c.avatar AS club_avatar
      FROM club_posts p
      JOIN clubs c ON c.id = p.club_id
      ${clubFilter('p')}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ${prefixLimit};
      `,
        clubParams
      ),
    ]);

    const merged = [
      ...(actRows || []).map((row) => ({ type: 'activity', row })),
      ...(postRows || []).map((row) => ({ type: 'post', row })),
    ].sort((left, right) => {
      const byTime = new Date(right.row.created_at).getTime() - new Date(left.row.created_at).getTime();
      if (byTime !== 0) return byTime;
      // 同一时刻用类型和 id 兜底，保证同一页在两次请求里顺序一致。
      if (left.type !== right.type) return left.type === 'activity' ? -1 : 1;
      return Number(right.row.id) - Number(left.row.id);
    });
    const pageRows = merged.slice(offset, offset + pageSize);
    const actIds = pageRows.filter((entry) => entry.type === 'activity').map((entry) => Number(entry.row.id));
    const postIds = pageRows.filter((entry) => entry.type === 'post').map((entry) => Number(entry.row.id));
    // 分类型 IN 可走 (target_type,target_id) / 主键；大 OR 在部分 MySQL 版本上计划较差，故四路并行
    const [actStats, postStats, actLiked, postLiked] = await Promise.all([
      getStatsForTargets('activity', actIds),
      getStatsForTargets('post', postIds),
      getViewerLikedMap(viewerId, 'activity', actIds),
      getViewerLikedMap(viewerId, 'post', postIds),
    ]);

    const items = pageRows.map(({ type, row }) => {
      if (type === 'activity') {
        const media = activityMediaForClient(row);
        return {
          type: 'activity',
          id: row.id,
          cover: media.cover,
          images: media.images,
          title: row.title,
          summary: row.summary || '',
          clubId: row.club_id,
          clubName: row.club_name,
          clubCategory: row.club_category || null,
          clubAvatar: row.club_avatar ? assetUrl(row.club_avatar) : null,
          time: row.start_time || null,
          location: row.location || null,
          tag: row.tag || null,
          status: computeActivityStatus2(row),
          createdAt: row.created_at,
          stats: actStats.get(Number(row.id)) || { likes: 0, views: 0 },
          viewer: { liked: !!actLiked.get(Number(row.id)) },
        };
      }
      return {
        type: 'post',
        id: row.id,
        cover: (() => {
          const keys = parseJsonImageArray(row.images, 4);
          const first = keys[0];
          return first ? assetUrl(String(first)) : null;
        })(),
        title: row.title || cleanText(row.content, 40),
        summary: cleanText(row.content, 90),
        images: parseJsonImageArray(row.images, 4).map((k) => assetUrl(String(k))).filter(Boolean),
        clubAvatar: row.club_avatar ? assetUrl(row.club_avatar) : null,
        clubId: row.club_id,
        clubName: row.club_name,
        clubCategory: row.club_category || null,
        createdAt: row.created_at,
        stats: postStats.get(Number(row.id)) || { likes: 0, views: 0 },
        viewer: { liked: !!postLiked.get(Number(row.id)) },
      };
    });

    res.json({ status: 0, data: { list: items, page, pageSize, hasMore: merged.length > offset + pageSize } });
  } catch (e) {
    next(e);
  }
});

// =========================
// Activities list
// GET /api/clubs/activities?page=&pageSize=
// =========================
router.get('/activities', async (req, res, next) => {
  try {
    const viewer = parseOptionalUser(req);
    const viewerId = viewer?.id ? Number(viewer.id) : null;
    const page = Math.max(1, toInt(req.query.page, 1));
    const pageSize = Math.min(50, Math.max(5, toInt(req.query.pageSize, 20)));
    const offset = (page - 1) * pageSize;

    const rows = await query(
      `
      SELECT a.*, c.name AS club_name
      FROM club_activities a
      JOIN clubs c ON c.id = a.club_id
      ORDER BY
        CASE WHEN a.start_time IS NULL THEN 1 ELSE 0 END ASC,
        a.start_time DESC,
        a.created_at DESC
      LIMIT ${pageSize + 1} OFFSET ${offset};
      `
    );

    const hasMore = (rows || []).length > pageSize;
    const pageRows = (rows || []).slice(0, pageSize);
    const ids = pageRows.map((r) => Number(r.id));
    const stats = await getStatsForTargets('activity', ids);
    const liked = await getViewerLikedMap(viewerId, 'activity', ids);

    res.json({
      status: 0,
      data: {
        list: pageRows.map((r) => {
          const media = activityMediaForClient(r);
          return {
            id: r.id,
            title: r.title,
            tag: r.tag || null,
            cover: media.cover,
            images: media.images,
            time: r.start_time,
            endTime: r.end_time,
            location: r.location,
            clubId: r.club_id,
            clubName: r.club_name,
            status: computeActivityStatus2(r),
            signupLink: r.signup_link,
            stats: stats.get(Number(r.id)) || { likes: 0, views: 0 },
            viewer: { liked: !!liked.get(Number(r.id)) },
          };
        }),
        page,
        pageSize,
        hasMore,
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// Clubs list
// GET /api/clubs/list?page=&pageSize=&q=&category=
// =========================
router.get('/list', async (req, res, next) => {
  try {
    const viewer = parseOptionalUser(req);
    const viewerId = viewer?.id ? Number(viewer.id) : null;
    const page = Math.max(1, toInt(req.query.page, 1));
    const pageSize = Math.min(50, Math.max(5, toInt(req.query.pageSize, 30)));
    const offset = (page - 1) * pageSize;
    const q = cleanText(req.query.q, 60);
    const rawCategory = cleanText(req.query.category, 20).toLowerCase();
    const category = rawCategory ? normalizeClubCategory(rawCategory) : null;
    if (rawCategory && !category) {
      return res.status(400).json({ status: -1, message: '社团分类无效' });
    }

    const where = [];
    const params = [];
    if (q) {
      where.push('(c.name LIKE ? OR c.description LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    if (category) {
      where.push('c.category = ?');
      params.push(category);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const rows = await query(
      `
      SELECT c.*,
        (SELECT COUNT(*) FROM club_follows f WHERE f.club_id = c.id) AS followers,
        (SELECT MAX(a.created_at) FROM club_activities a WHERE a.club_id = c.id) AS last_activity_created_at,
        (SELECT MAX(p.created_at) FROM club_posts p WHERE p.club_id = c.id) AS last_post_created_at
      FROM clubs c
      ${whereSql}
      ORDER BY followers DESC, c.id DESC
      LIMIT ${pageSize + 1} OFFSET ${offset};
      `,
      params
    );
    const hasMore = (rows || []).length > pageSize;
    const pageRows = (rows || []).slice(0, pageSize);
    const ids = pageRows.map((r) => Number(r.id));
    const followingMap = viewerId && ids.length > 0
      ? new Map(
          (await query(
            `SELECT club_id FROM club_follows WHERE user_id = ? AND club_id IN (${ids.map(() => '?').join(',')})`,
            [viewerId, ...ids]
          )).map((r) => [Number(r.club_id), true])
        )
      : new Map();

    res.json({
      status: 0,
      data: {
        list: pageRows.map((r) => ({
          id: r.id,
          name: r.name,
          category: r.category || null,
          avatar: r.avatar ? assetUrl(r.avatar) : null,
          description: r.description || '',
          followers: Number(r.followers || 0),
          lastActiveAt: latestOf(r.last_activity_created_at, r.last_post_created_at),
          viewer: { following: !!followingMap.get(Number(r.id)) },
        })),
        page,
        pageSize,
        hasMore,
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// Posts list
// GET /api/clubs/posts?page=&pageSize=
// =========================
router.get('/posts', async (req, res, next) => {
  try {
    const viewer = parseOptionalUser(req);
    const viewerId = viewer?.id ? Number(viewer.id) : null;
    const page = Math.max(1, toInt(req.query.page, 1));
    const pageSize = Math.min(30, Math.max(5, toInt(req.query.pageSize, 10)));
    const offset = (page - 1) * pageSize;

    const rows = await query(
      `
      SELECT p.id, p.club_id, p.title, p.content, p.images, p.created_at, c.name AS club_name
      FROM club_posts p
      JOIN clubs c ON c.id = p.club_id
      ORDER BY p.created_at DESC
      LIMIT ${pageSize + 1} OFFSET ${offset};
      `
    );
    const hasMore = (rows || []).length > pageSize;
    const pageRows = (rows || []).slice(0, pageSize);
    const ids = pageRows.map((r) => Number(r.id));
    const stats = await getStatsForTargets('post', ids);
    const liked = await getViewerLikedMap(viewerId, 'post', ids);

    res.json({
      status: 0,
      data: {
        list: pageRows.map((r) => {
          const imageKeys = parseJsonImageArray(r.images, 4);
          const images = imageKeys.map((k) => assetUrl(String(k))).filter(Boolean);
          return {
            id: r.id,
            clubId: r.club_id,
            clubName: r.club_name,
            content: r.content,
            title: r.title || '',
            images,
            createdAt: r.created_at,
            stats: stats.get(Number(r.id)) || { likes: 0, views: 0 },
            viewer: { liked: !!liked.get(Number(r.id)) },
          };
        }),
        page,
        pageSize,
        hasMore,
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// Activity detail
// GET /api/clubs/activity/:id
// =========================
router.get('/activity/:id', async (req, res, next) => {
  try {
    const viewer = parseOptionalUser(req);
    const viewerId = viewer?.id ? Number(viewer.id) : null;
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: '参数错误' });
    const rows = await query(
      `
      SELECT a.*, c.name AS club_name
      FROM club_activities a
      JOIN clubs c ON c.id = a.club_id
      WHERE a.id = ?
      LIMIT 1;
      `,
      [id]
    );
    const a = rows && rows[0];
    if (!a) return res.status(404).json({ status: -1, message: '活动不存在' });
    const [stats, liked, commentCount, registration] = await Promise.all([
      getStatsForTargets('activity', [id]),
      getViewerLikedMap(viewerId, 'activity', [id]),
      getClubCommentCount('activity', id),
      getActivityRegistrationMap([id], viewerId),
    ]);
    const media = activityMediaForClient(a);
    let canManage = false;
    if (viewerId) {
      try {
        canManage = viewerIsSiteAdmin(viewer) || (await userCanManageClub(viewerId, Number(a.club_id)));
      } catch {
        canManage = viewerIsSiteAdmin(viewer);
      }
    }
    res.json({
      status: 0,
      data: {
        id: a.id,
        title: a.title,
        tag: a.tag || null,
        summary: a.summary || '',
        cover: media.cover,
        images: media.images,
        time: a.start_time,
        endTime: a.end_time,
        location: a.location,
        clubId: a.club_id,
        clubName: a.club_name,
        status: computeActivityStatus2(a),
        signupLink: a.signup_link,
        registration: {
          count: registration.counts.get(id) || 0,
          registered: !!registration.viewer.get(id),
          deadline: a.end_time || null,
        },
        stats: { ...(stats.get(id) || { likes: 0, views: 0 }), comments: commentCount },
        viewer: { liked: !!liked.get(id), canManage },
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// Activity registration
// POST /api/clubs/activities/:id/register
// DELETE /api/clubs/activities/:id/register
// GET /api/clubs/activities/:id/registration-status
// =========================
// GET /api/clubs/activities/:id/registrations/export
// The workbook is produced in memory for this response only. No export file or
// export history is saved to disk or the database.
router.get('/activities/:id/registrations/export', authenticateToken, async (req, res, next) => {
  try {
    const activityId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id || 0);
    if (!activityId || !userId) return res.status(400).json({ status: -1, message: '参数错误' });

    const activityRows = await query(
      `SELECT a.id, a.club_id, a.title, a.start_time, a.end_time, a.location, c.name AS club_name
       FROM club_activities a
       JOIN clubs c ON c.id = a.club_id
       WHERE a.id = ?
       LIMIT 1`,
      [activityId]
    );
    const activity = activityRows?.[0];
    if (!activity) return res.status(404).json({ status: -1, message: '活动不存在' });

    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, Number(activity.club_id)));
    if (!canManage) return res.status(403).json({ status: -1, message: '仅社团管理员可导出报名名单' });

    const registrations = await query(
      `SELECT u.student_id, u.username, u.nickname, u.email, r.created_at
       FROM club_activity_registrations r
       JOIN users u ON u.id = r.user_id
       WHERE r.activity_id = ? AND r.status = 'registered'
       ORDER BY r.created_at ASC, r.id ASC`,
      [activityId]
    );

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'XMUMDorm';
    workbook.created = new Date();
    const worksheet = workbook.addWorksheet('报名成员');
    worksheet.columns = [
      { header: '序号', key: 'number', width: 8 },
      { header: '学号', key: 'studentId', width: 18 },
      { header: '姓名/昵称', key: 'name', width: 20 },
      { header: '用户名', key: 'username', width: 20 },
      { header: '邮箱', key: 'email', width: 30 },
      { header: '报名时间', key: 'registeredAt', width: 21 },
    ];
    worksheet.mergeCells('A1:F1');
    worksheet.getCell('A1').value = safeSpreadsheetText(`${activity.club_name} · ${activity.title} 报名成员名单`);
    worksheet.getCell('A1').font = { bold: true, size: 14 };
    worksheet.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
    worksheet.getRow(1).height = 24;
    worksheet.mergeCells('A2:F2');
    worksheet.getCell('A2').value = safeSpreadsheetText(`活动时间：${formatExportDateTime(activity.start_time)}${activity.end_time ? ` 至 ${formatExportDateTime(activity.end_time)}` : ''}${activity.location ? `    地点：${activity.location}` : ''}`);
    worksheet.getCell('A2').alignment = { vertical: 'middle' };
    worksheet.getCell('A2').font = { color: { argb: 'FF666666' } };
    worksheet.addRow([]);
    const headerRow = worksheet.addRow(['序号', '学号', '姓名/昵称', '用户名', '邮箱', '报名时间']);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };

    (registrations || []).forEach((registration, index) => {
      const row = worksheet.addRow([
        index + 1,
        safeSpreadsheetText(registration.student_id),
        safeSpreadsheetText(registration.nickname || registration.username),
        safeSpreadsheetText(registration.username),
        safeSpreadsheetText(registration.email),
        formatExportDateTime(registration.created_at),
      ]);
      row.alignment = { vertical: 'middle' };
    });
    worksheet.views = [{ state: 'frozen', ySplit: 4 }];
    worksheet.autoFilter = { from: 'A4', to: 'F4' };

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = `${exportFileName(activity.title)}-报名成员名单.xlsx`;
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      'Content-Length': String(buffer.length),
      'Cache-Control': 'no-store, max-age=0',
      Pragma: 'no-cache',
      Expires: '0',
    });
    return res.send(Buffer.from(buffer));
  } catch (e) {
    return next(e);
  }
});

router.get('/activities/:id/registration-status', authenticateToken, async (req, res, next) => {
  try {
    const activityId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id || 0);
    if (!activityId) return res.status(400).json({ status: -1, message: '参数错误' });
    const actRows = await query(
      'SELECT id, end_time FROM club_activities WHERE id = ? LIMIT 1',
      [activityId]
    );
    if (!actRows || actRows.length === 0) {
      return res.status(404).json({ status: -1, message: '活动不存在' });
    }
    const registration = await getActivityRegistrationMap([activityId], userId);
    // 迁移 090 之前没有这张表：不给 reminding 字段，客户端就不显示开关
    let reminding;
    try {
      const rows = await query(
        'SELECT 1 AS ok FROM club_activity_reminders WHERE user_id = ? AND activity_id = ? LIMIT 1',
        [userId, activityId]
      );
      reminding = !!rows?.[0];
    } catch (error) {
      if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
    }
    return res.json({
      status: 0,
      data: {
        activityId,
        registered: !!registration.viewer.get(activityId),
        count: registration.counts.get(activityId) || 0,
        deadline: actRows[0].end_time || null,
        ...(reminding === undefined ? {} : { reminding }),
      },
    });
  } catch (e) {
    return next(e);
  }
});

// 「提醒我」：报名截止前 24 小时推送一次（#225），默认关闭
router.put('/activities/:id/reminder', authenticateToken, async (req, res, next) => {
  try {
    const activityId = toInt(req.params.id, 0);
    if (!activityId) return res.status(400).json({ status: -1, message: '参数错误' });
    const rows = await query('SELECT id, end_time FROM club_activities WHERE id = ? LIMIT 1', [activityId]);
    if (!rows?.[0]) return res.status(404).json({ status: -1, message: '活动不存在' });
    const deadline = rows[0].end_time ? new Date(rows[0].end_time).getTime() : NaN;
    if (!(deadline - Date.now() > 24 * 60 * 60 * 1000)) {
      return res.status(400).json({ status: -1, message: '距报名截止不足 24 小时，无法设置提醒' });
    }
    await query(
      `INSERT INTO club_activity_reminders (user_id, activity_id) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE activity_id = VALUES(activity_id)`,
      [req.user.id, activityId]
    );
    return res.json({ status: 0, data: { reminding: true } });
  } catch (e) {
    return next(e);
  }
});

router.delete('/activities/:id/reminder', authenticateToken, async (req, res, next) => {
  try {
    const activityId = toInt(req.params.id, 0);
    if (!activityId) return res.status(400).json({ status: -1, message: '参数错误' });
    await query('DELETE FROM club_activity_reminders WHERE user_id = ? AND activity_id = ?', [req.user.id, activityId]);
    return res.json({ status: 0, data: { reminding: false } });
  } catch (e) {
    return next(e);
  }
});

router.post('/activities/:id/register', authenticateToken, checkSanction, async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const activityId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id || 0);
    if (!activityId || !userId) {
      conn.release();
      return res.status(400).json({ status: -1, message: '参数错误' });
    }

    await conn.beginTransaction();
    const [actRows] = await Promise.all([
      conn.execute(
        `SELECT a.id, a.club_id, a.title, a.end_time, c.name AS club_name
         FROM club_activities a
         JOIN clubs c ON c.id = a.club_id
         WHERE a.id = ?
         LIMIT 1`,
        [activityId]
      ),
    ]);
    const activity = actRows[0]?.[0];
    if (!activity) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ status: -1, message: '活动不存在' });
    }
    if (computeActivityStatus2(activity) === 'ended') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ status: -1, message: '活动已结束，无法报名' });
    }

    const [selfRows] = await conn.execute(
      'SELECT role FROM club_members WHERE club_id = ? AND user_id = ? LIMIT 1',
      [Number(activity.club_id), userId]
    );
    const selfRole = String(selfRows?.[0]?.role || '');
    if (selfRole === 'admin' || isSiteAdmin(req)) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ status: -1, message: '活动管理员无需重复报名' });
    }

    await conn.execute(
      `INSERT INTO club_activity_registrations (activity_id, user_id, status, cancelled_at)
       VALUES (?, ?, 'registered', NULL)
       ON DUPLICATE KEY UPDATE
         status = VALUES(status),
         cancelled_at = NULL,
         updated_at = CURRENT_TIMESTAMP`,
      [activityId, userId]
    );

    const [countRows] = await conn.execute(
      `SELECT COUNT(*) AS c
       FROM club_activity_registrations
       WHERE activity_id = ? AND status = 'registered'`,
      [activityId]
    );

    await conn.commit();
    conn.release();

    await createNotification({
      userId,
      type: 'activity_register_success',
      extra: {
        targetType: 'club_activity',
        targetId: activityId,
        targetTitle: activity.title || '',
        targetPath: `/about/club/activity/${activityId}`,
        clubId: Number(activity.club_id),
        clubName: activity.club_name || '',
      },
    });

    return res.json({
      status: 0,
      message: '报名成功',
      data: {
        activityId,
        registered: true,
        count: Number(countRows?.[0]?.c) || 0,
        deadline: activity.end_time || null,
      },
    });
  } catch (e) {
    try { await conn.rollback(); } catch {}
    conn.release();
    return next(e);
  }
});

router.delete('/activities/:id/register', authenticateToken, async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const activityId = toInt(req.params.id, 0);
    const userId = Number(req.user?.id || 0);
    if (!activityId || !userId) {
      conn.release();
      return res.status(400).json({ status: -1, message: '参数错误' });
    }

    await conn.beginTransaction();
    const [actRows] = await conn.execute(
      'SELECT id, end_time FROM club_activities WHERE id = ? LIMIT 1',
      [activityId]
    );
    const activity = actRows?.[0];
    if (!activity) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ status: -1, message: '活动不存在' });
    }

    const [regRows] = await conn.execute(
      `SELECT id, status
       FROM club_activity_registrations
       WHERE activity_id = ? AND user_id = ?
       LIMIT 1`,
      [activityId, userId]
    );
    const registration = regRows?.[0];
    if (!registration || String(registration.status || '') !== 'registered') {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ status: -1, message: '当前未报名，无需取消' });
    }

    await conn.execute(
      `UPDATE club_activity_registrations
       SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [registration.id]
    );

    const [countRows] = await conn.execute(
      `SELECT COUNT(*) AS c
       FROM club_activity_registrations
       WHERE activity_id = ? AND status = 'registered'`,
      [activityId]
    );

    await conn.commit();
    conn.release();

    return res.json({
      status: 0,
      message: '已取消报名',
      data: {
        activityId,
        registered: false,
        count: Number(countRows?.[0]?.c) || 0,
        deadline: activity.end_time || null,
      },
    });
  } catch (e) {
    try { await conn.rollback(); } catch {}
    conn.release();
    return next(e);
  }
});

// =========================
// Delete activity（社团管理员 / 站管理员）
// DELETE /api/clubs/activity/:id
// =========================
router.delete('/activity/:id', authenticateToken, async (req, res, next) => {
  try {
    const userId = Number(req.user?.id);
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: '参数错误' });
    const rows = await query('SELECT id, club_id FROM club_activities WHERE id = ? LIMIT 1', [id]);
    const row = rows && rows[0];
    if (!row) return res.status(404).json({ status: -1, message: '内容不存在' });
    const clubId = Number(row.club_id);
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });
    try {
      await query('DELETE FROM club_comments WHERE target_type = ? AND target_id = ? AND parent_id IS NOT NULL', [
        'activity',
        id,
      ]);
      await query('DELETE FROM club_comments WHERE target_type = ? AND target_id = ?', ['activity', id]);
    } catch (e) {
      if (!isMissingClubCommentsTable(e)) throw e;
    }
    await query('DELETE FROM club_likes WHERE target_type = ? AND target_id = ?', ['activity', id]);
    await query('DELETE FROM club_views WHERE target_type = ? AND target_id = ?', ['activity', id]);
    await query('DELETE FROM club_activities WHERE id = ? LIMIT 1', [id]);
    return res.json({ status: 0, message: 'ok' });
  } catch (e) {
    return next(e);
  }
});

// =========================
// Activity comments（一级 + 二级）
// GET/POST /api/clubs/activity/:id/comments
// DELETE /api/clubs/activity/:id/comments/:commentId
// =========================
router.get('/activity/:id/comments', async (req, res, next) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: '参数错误' });
    const list = userBlocks.filterComments(await fetchClubCommentsTree('activity', id), await userBlocks.blockedIds(userBlocks.viewerIdFrom(req)));
    res.json({ status: 0, data: list });
  } catch (e) {
    next(e);
  }
});

router.post('/activity/:id/comments', authenticateToken, checkSanction, sensitiveWordFilter, async (req, res, next) => {
  const id = toInt(req.params.id, 0);
  return insertClubComment(req, res, next, 'activity', id);
});

router.delete('/activity/:id/comments/:commentId', authenticateToken, async (req, res, next) =>
  deleteClubComment(req, res, next, 'activity')
);

// =========================
// Post detail
// GET /api/clubs/post/:id
// =========================
router.get('/post/:id', async (req, res, next) => {
  try {
    const viewer = parseOptionalUser(req);
    const viewerId = viewer?.id ? Number(viewer.id) : null;
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: '参数错误' });
    const rows = await query(
      `
      SELECT p.*, c.name AS club_name
      FROM club_posts p
      JOIN clubs c ON c.id = p.club_id
      WHERE p.id = ?
      LIMIT 1;
      `,
      [id]
    );
    const p = rows && rows[0];
    if (!p) return res.status(404).json({ status: -1, message: '内容不存在' });
    const stats = await getStatsForTargets('post', [id]);
    const liked = await getViewerLikedMap(viewerId, 'post', [id]);
    const commentCount = await getClubCommentCount('post', id);
    const imageKeys = parseJsonImageArray(p.images, 4);
    const images = imageKeys.map((k) => assetUrl(String(k))).filter(Boolean);
    let canManage = false;
    if (viewerId) {
      try {
        canManage = viewerIsSiteAdmin(viewer) || (await userCanManageClub(viewerId, Number(p.club_id)));
      } catch {
        canManage = viewerIsSiteAdmin(viewer);
      }
    }
    res.json({
      status: 0,
      data: {
        id: p.id,
        clubId: p.club_id,
        clubName: p.club_name,
        title: p.title || '',
        content: p.content,
        images,
        createdAt: p.created_at,
        stats: { ...(stats.get(id) || { likes: 0, views: 0 }), comments: commentCount },
        viewer: { liked: !!liked.get(id), canManage },
      },
    });
  } catch (e) {
    next(e);
  }
});

// =========================
// Delete club post（社团管理员 / 站管理员）
// DELETE /api/clubs/post/:id
// =========================
router.delete('/post/:id', authenticateToken, async (req, res, next) => {
  try {
    const userId = Number(req.user?.id);
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: '参数错误' });
    const rows = await query('SELECT id, club_id FROM club_posts WHERE id = ? LIMIT 1', [id]);
    const row = rows && rows[0];
    if (!row) return res.status(404).json({ status: -1, message: '内容不存在' });
    const clubId = Number(row.club_id);
    const canManage = isSiteAdmin(req) || (await userCanManageClub(userId, clubId));
    if (!canManage) return res.status(403).json({ status: -1, message: '无权限' });
    try {
      await query('DELETE FROM club_comments WHERE target_type = ? AND target_id = ? AND parent_id IS NOT NULL', [
        'post',
        id,
      ]);
      await query('DELETE FROM club_comments WHERE target_type = ? AND target_id = ?', ['post', id]);
    } catch (e) {
      if (!isMissingClubCommentsTable(e)) throw e;
    }
    await query('DELETE FROM club_likes WHERE target_type = ? AND target_id = ?', ['post', id]);
    await query('DELETE FROM club_views WHERE target_type = ? AND target_id = ?', ['post', id]);
    await query('DELETE FROM club_posts WHERE id = ? LIMIT 1', [id]);
    return res.json({ status: 0, message: 'ok' });
  } catch (e) {
    return next(e);
  }
});

// =========================
// Club post comments（一级 + 二级）
// GET/POST /api/clubs/post/:id/comments
// DELETE /api/clubs/post/:id/comments/:commentId
// =========================
router.get('/post/:id/comments', async (req, res, next) => {
  try {
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: '参数错误' });
    const list = userBlocks.filterComments(await fetchClubCommentsTree('post', id), await userBlocks.blockedIds(userBlocks.viewerIdFrom(req)));
    res.json({ status: 0, data: list });
  } catch (e) {
    next(e);
  }
});

router.post('/post/:id/comments', authenticateToken, checkSanction, sensitiveWordFilter, async (req, res, next) => {
  const id = toInt(req.params.id, 0);
  return insertClubComment(req, res, next, 'post', id);
});

router.delete('/post/:id/comments/:commentId', authenticateToken, async (req, res, next) =>
  deleteClubComment(req, res, next, 'post')
);

// =========================
// Club profile
// GET /api/clubs/:id
// =========================
router.get('/:id', async (req, res, next) => {
  try {
    const viewer = parseOptionalUser(req);
    const viewerId = viewer?.id ? Number(viewer.id) : null;
    const id = toInt(req.params.id, 0);
    if (!id) return res.status(400).json({ status: -1, message: '参数错误' });

    const clubs = await query('SELECT * FROM clubs WHERE id = ? LIMIT 1', [id]);
    const c = clubs && clubs[0];
    if (!c) return res.status(404).json({ status: -1, message: '社团不存在' });

    const activitiesSql = `
      SELECT a.*
      FROM club_activities a
      WHERE a.club_id = ?
      ORDER BY a.start_time DESC, a.created_at DESC
      LIMIT 20`;
    const postsSql = `
      SELECT p.*
      FROM club_posts p
      WHERE p.club_id = ?
      ORDER BY p.created_at DESC
      LIMIT 20`;
    const membersSql = `
      SELECT m.user_id, m.role, u.email, u.username, u.nickname, u.avatar
      FROM club_members m
      JOIN users u ON u.id = m.user_id
      WHERE m.club_id = ?
      ORDER BY (m.role='admin') DESC, m.created_at ASC
      LIMIT 200`;

    const [
      activities,
      posts,
      followersRows,
      followingRows,
      mrows,
      selfMemberRows,
    ] = await Promise.all([
      query(activitiesSql, [id]),
      query(postsSql, [id]),
      query('SELECT COUNT(*) AS c FROM club_follows WHERE club_id = ?', [id]),
      viewerId ? query('SELECT 1 AS ok FROM club_follows WHERE user_id = ? AND club_id = ? LIMIT 1', [viewerId, id]) : Promise.resolve([]),
      query(membersSql, [id]),
      viewerId ? query('SELECT role FROM club_members WHERE club_id = ? AND user_id = ? LIMIT 1', [id, viewerId]) : Promise.resolve([]),
    ]);

    const actIds = (activities || []).map((r) => Number(r.id));
    const postIds = (posts || []).map((r) => Number(r.id));
    const [actStats, postStats, actRegistrations] = await Promise.all([
      getStatsForTargets('activity', actIds),
      getStatsForTargets('post', postIds),
      getActivityRegistrationMap(actIds, viewerId),
    ]);

    const followers = followersRows && followersRows[0] ? Number(followersRows[0].c) : 0;
    const following = !!(followingRows && followingRows[0]);
    const selfRow = selfMemberRows && selfMemberRows[0];
    const isMember = viewerId ? !!selfRow : false;
    const canManage = viewerId ? String(selfRow?.role || '') === 'admin' : false;

    const members = (mrows || []).map((m) => ({
      id: m.user_id,
      role: m.role,
      email: m.email,
      username: m.username,
      nickname: m.nickname,
      avatar: m.avatar ? assetUrl(m.avatar) : null,
    }));

    res.json({
      status: 0,
      data: {
        id: c.id,
        basicInfo: {
          id: c.id,
          name: c.name,
          avatar: c.avatar ? assetUrl(c.avatar) : null,
          category: c.category || null,
          description: c.description || '',
          followers,
          viewer: { following, canManage, isMember },
        },
        joinInfo: {
          contactText: c.contact_text || '',
          signupLink: c.signup_link || '',
          ig: c.ig || '',
          xhs: c.xhs || '',
        },
        members,
        activities: (activities || []).map((a) => {
          const media = activityMediaForClient(a);
          return {
            id: a.id,
            title: a.title,
            tag: a.tag || null,
            cover: media.cover,
            images: media.images,
            time: a.start_time,
            endTime: a.end_time,
            location: a.location,
            clubId: a.club_id,
            status: computeActivityStatus2(a),
            signupLink: a.signup_link,
            registration: {
              count: actRegistrations.counts.get(Number(a.id)) || 0,
              registered: !!actRegistrations.viewer.get(Number(a.id)),
              deadline: a.end_time || null,
            },
            stats: actStats.get(Number(a.id)) || { likes: 0, views: 0 },
          };
        }),
        posts: (posts || []).map((p) => {
          const imageKeys = parseJsonImageArray(p.images, 4);
          const images = imageKeys.map((k) => assetUrl(String(k))).filter(Boolean);
          return {
            id: p.id,
            clubId: p.club_id,
            content: p.content,
            images,
            createdAt: p.created_at,
            stats: postStats.get(Number(p.id)) || { likes: 0, views: 0 },
          };
        }),
      },
    });
  } catch (e) {
    next(e);
  }
});

module.exports = router;

