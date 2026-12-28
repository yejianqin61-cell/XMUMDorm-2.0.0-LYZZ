/**
 * ============================================
 * V3.0 广场系统路由（热搜 + 校园此刻）
 * ============================================
 */
const express = require('express');
const { getJwtSecret } = require('../utils/jwtSecret');
const router = express.Router();
const path = require('path');
const jwt = require('jsonwebtoken');
const { query, pool } = require('../database');
const { createCampusInteractions, replyInteractionError } = require('../services/campusInteractions');
const { campusLikeStats } = require('../services/campusLikeStats');
const { checkSanction, checkCampusSanction } = require('../middleware/checkSanction');
const { rejectLegacyCampusImages } = require('../scripts/stage2-local/http-boundary.cjs');
const sensitiveWordFilter = require('../middleware/sensitiveWordFilter');
const { requireCurrentTerms } = require('../services/termsAcceptance');
const { createNotification } = require('../services/notificationService');
const authenticateToken = require('../middleware/auth');
const { bannerImageUpload, postImagesUpload } = require('../middleware/upload');
const { logAudit } = require('../services/auditLog');
const { assetUrl } = require('../utils/assets');
const { uploadBuffer } = require('../services/objectStorage');
const { prepareImageUpload } = require('../services/imageProcessing');
const { simpleCache } = require('../utils/simpleCache');
const sanitizeHtml = require('sanitize-html');
const { grantExp, revokeByRef, checkAndGrantPostPopularRewards } = require('../services/expService');
const { attachExp } = require('../utils/expResponse');
const { isPostContentEligible, isCommentEligible } = require('../utils/expEligibility');
const { validateAdvertisementTarget } = require('../services/advertisementTarget');
const { getSquareHomeSummary } = require('../services/squareHomeService');
const userBlocks = require('../services/userBlocks');
const {
  getSquarePersonalizedSummary,
  getSquareRecommendations,
} = require('../services/squareRecommendationService');

const BANNER_LINK_TYPES = ['none', 'product', 'shop', 'post', 'url', 'region'];

function cleanText(input) {
  const raw = input == null ? '' : String(input);
  return sanitizeHtml(raw, { allowedTags: [], allowedAttributes: {} }).trim();
}

function isAdmin(req) {
  return req.user && req.user.role === 'admin';
}

function parseOptionalUser(req) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return null;
  try {
    return jwt.verify(token, getJwtSecret());
  } catch (_) {
    return null;
  }
}

function mapCommentAuthor(r) {
  return {
    id: r.user_id,
    username: r.username,
    nickname: r.nickname,
    name: r.nickname || r.username || '匿名',
    avatar: assetUrl(r.avatar),
  };
}

const campusInteractions = createCampusInteractions({ pool, cleanText, mapAuthor: mapCommentAuthor });

function nestCommentRows(rows) {
  const top = (rows || []).filter((r) => r.parent_id == null);
  const replies = (rows || []).filter((r) => r.parent_id != null);
  return top.map((t) => ({
    id: t.id,
    post_id: t.post_id,
    user_id: t.user_id,
    parent_id: t.parent_id,
    content: t.content,
    created_at: t.created_at,
    author: mapCommentAuthor(t),
    replies: replies
      .filter((r) => r.parent_id === t.id)
      .map((r) => ({
        id: r.id,
        post_id: r.post_id,
        user_id: r.user_id,
        parent_id: r.parent_id,
        content: r.content,
        created_at: r.created_at,
        author: mapCommentAuthor(r),
      })),
  }));
}

function invalidateSquareBannerCache() {
  simpleCache.delete('square:banners:v1');
}

async function saveSquareBannerImage(file, bannerId) {
  const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)
    ? (ext === '.jpeg' ? '.jpg' : ext)
    : '.jpg';
  const prepared = await prepareImageUpload({ key: `square/banners/banner_${bannerId}${safeExt}`, body: file.buffer, mimetype: file.mimetype });
  await uploadBuffer(prepared);
  return prepared.key;
}

async function saveTrendingPostImage(file, postId, index) {
  const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)
    ? (ext === '.jpeg' ? '.jpg' : ext)
    : '.jpg';
  const prepared = await prepareImageUpload({ key: `square/trending/posts/post_${postId}_${index}${safeExt}`, body: file.buffer, mimetype: file.mimetype });
  await uploadBuffer(prepared);
  return prepared.key;
}

async function saveCampusPostImage(file, postId, index) {
  const ext = path.extname(file.originalname || '').toLowerCase() || '.jpg';
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)
    ? (ext === '.jpeg' ? '.jpg' : ext)
    : '.jpg';
  const prepared = await prepareImageUpload({ key: `square/campus/posts/post_${postId}_${index}${safeExt}`, body: file.buffer, mimetype: file.mimetype });
  await uploadBuffer(prepared);
  return prepared.key;
}

function parseBannerBody(body) {
  const raw = body || {};
  const type = raw.type === 'ad' ? 'ad' : 'content';
  const title = cleanText(raw.title);
  const subtitle = raw.subtitle != null && String(raw.subtitle).trim() !== ''
    ? cleanText(raw.subtitle) : null;
  let link_type = String(raw.link_type || 'none');
  if (!BANNER_LINK_TYPES.includes(link_type)) link_type = 'none';
  let link_target = raw.link_target != null ? String(raw.link_target).trim() : '';
  if (link_type === 'none') link_target = null;
  else if (!link_target) link_target = null;
  const sort_order = parseInt(raw.sort_order, 10);
  const is_active = raw.is_active === '0' || raw.is_active === 0 || raw.is_active === false ? 0 : 1;
  return { type, title, subtitle, link_type, link_target, sort_order: Number.isFinite(sort_order) ? sort_order : 0, is_active };
}

router.get('/home-summary', async (req, res) => {
  try {
    const viewer = parseOptionalUser(req);
    const userId = viewer && viewer.id != null ? parseInt(viewer.id, 10) : 0;
    const data = await getSquareHomeSummary(userId);
    res.status(200).json({ status: 0, message: '获取成功', data });
  } catch (error) {
    console.error('广场首页聚合错误:', error);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

router.get('/personalized-summary', async (req, res) => {
  try {
    const viewer = parseOptionalUser(req);
    const userId = viewer && viewer.id != null ? parseInt(viewer.id, 10) : 0;
    const data = await getSquarePersonalizedSummary(userId);
    res.status(200).json({ status: 0, message: 'èŽ·å–æˆåŠŸ', data });
  } catch (error) {
    console.error('å¹¿åœºä¸ªæ€§åŒ–æ‘˜è¦é”™è¯¯:', error);
    res.status(500).json({ status: -1, message: 'æœåŠ¡å™¨é”™è¯¯' });
  }
});

router.get('/recommendations', async (req, res) => {
  try {
    const viewer = parseOptionalUser(req);
    const userId = viewer && viewer.id != null ? parseInt(viewer.id, 10) : 0;
    const data = await getSquareRecommendations(userId);
    res.status(200).json({ status: 0, message: 'èŽ·å–æˆåŠŸ', data });
  } catch (error) {
    console.error('å¹¿åœºæŽ¨èæµé”™è¯¯:', error);
    res.status(500).json({ status: -1, message: 'æœåŠ¡å™¨é”™è¯¯' });
  }
});

// ============================================
// 热搜话题
// ============================================

// ---------- 热搜列表 ----------
router.get('/trending', async (req, res) => {
  try {
    const now = new Date();
    const rows = await query(
      `SELECT t.id, t.title, t.description, t.sort_order, t.created_at,
              (SELECT COUNT(*) FROM trending_posts WHERE topic_id = t.id AND deleted_at IS NULL AND hidden_by_admin = 0) AS post_count
       FROM trending_topics t
       WHERE t.is_active = 1
         AND (t.starts_at IS NULL OR t.starts_at <= ?)
         AND (t.ends_at IS NULL OR t.ends_at >= ?)
       ORDER BY t.sort_order ASC, t.id DESC
       LIMIT 20`,
      [now, now]
    );
    const list = (rows || []).map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description || '',
      post_count: r.post_count || 0,
      sort_order: r.sort_order,
    }));
    res.status(200).json({ status: 0, message: '获取成功', data: list });
  } catch (e) {
    console.error('热搜列表错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 热搜详情 ----------
router.get('/trending/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const rows = await query(
      `SELECT t.id, t.title, t.description, t.sort_order, t.created_at,
              (SELECT COUNT(*) FROM trending_posts WHERE topic_id = t.id AND deleted_at IS NULL AND hidden_by_admin = 0) AS post_count
       FROM trending_topics t WHERE t.id = ?`,
      [id]
    );
    if (!rows || rows.length === 0) return res.status(200).json({ status: -1, message: '话题不存在' });
    const r = rows[0];
    res.status(200).json({
      status: 0, message: '获取成功',
      data: { id: r.id, title: r.title, description: r.description || '', post_count: r.post_count || 0, sort_order: r.sort_order },
    });
  } catch (e) {
    console.error('热搜详情错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 热搜帖列表 ----------
router.get('/trending/:id/posts', async (req, res) => {
  try {
    const topicId = parseInt(req.params.id, 10);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(20, Math.max(1, parseInt(req.query.pageSize, 10) || 10));
    const offset = (page - 1) * pageSize;

    const viewerId = userBlocks.viewerIdFrom(req);
    const excluded = userBlocks.excludeSql('user_id', await userBlocks.blockedIds(viewerId));
    const countRows = await query(
      `SELECT COUNT(*) AS total FROM trending_posts WHERE topic_id = ? AND deleted_at IS NULL AND hidden_by_admin = 0${excluded.sql}`,
      [topicId, ...excluded.params]
    );
    const total = (countRows && countRows[0]) ? countRows[0].total : 0;

    const rows = await query(
      `SELECT p.id, p.content, p.created_at,
              u.id AS user_id, u.username, u.nickname, u.avatar
       FROM trending_posts p
       JOIN users u ON p.user_id = u.id
       WHERE p.topic_id = ? AND p.deleted_at IS NULL AND p.hidden_by_admin = 0${excluded.sql.replace(/user_id/g, 'p.user_id')}
       ORDER BY p.created_at DESC
       LIMIT ${pageSize} OFFSET ${offset}`,
      [topicId, ...excluded.params]
    );

    // 批量获取图片、点赞数、评论数
    const postIds = (rows || []).map((r) => r.id);
    const [imageRows, likeRows, commentRows, likedRows] = await Promise.all(
      postIds.length > 0
        ? [
            query(`SELECT post_id, file_path, sort_order FROM trending_post_images WHERE post_id IN (${postIds.join(',')}) ORDER BY sort_order ASC`),
            query(`SELECT post_id, COUNT(*) AS cnt FROM trending_post_likes WHERE post_id IN (${postIds.join(',')}) GROUP BY post_id`),
            query(`SELECT post_id, COUNT(*) AS cnt FROM trending_post_comments WHERE post_id IN (${postIds.join(',')}) AND deleted_at IS NULL GROUP BY post_id`),
            viewerId ? query(`SELECT post_id FROM trending_post_likes WHERE user_id = ? AND post_id IN (${postIds.join(',')})`, [viewerId]) : [],
          ]
        : [[], [], [], []]
    );

    const imagesMap = {};
    for (const img of imageRows || []) {
      if (!imagesMap[img.post_id]) imagesMap[img.post_id] = [];
      imagesMap[img.post_id].push({ url: assetUrl(img.file_path), sort_order: img.sort_order });
    }
    const likesMap = {};
    for (const l of likeRows || []) likesMap[l.post_id] = l.cnt;
    const commentsMap = {};
    for (const c of commentRows || []) commentsMap[c.post_id] = c.cnt;
    const likedIds = new Set((likedRows || []).map((r) => Number(r.post_id)));

    const list = (rows || []).map((r) => ({
      id: r.id,
      user_liked: likedIds.has(Number(r.id)),
      content: r.content,
      created_at: r.created_at,
      images: imagesMap[r.id] || [],
      like_count: likesMap[r.id] || 0,
      comment_count: commentsMap[r.id] || 0,
      author: {
        id: r.user_id,
        name: r.nickname || r.username || '匿名',
        avatar: assetUrl(r.avatar),
      },
    }));
    const hasMore = offset + pageSize < total;
    res.status(200).json({ status: 0, message: '获取成功', data: { list, total, page, pageSize, hasMore } });
  } catch (e) {
    console.error('热搜帖列表错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 发帖到热搜（支持图片） ----------
router.post('/trending/:id/posts', authenticateToken, requireCurrentTerms, checkSanction, (req, res, next) => {
  postImagesUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '图片上传失败' });
    next();
  });
}, sensitiveWordFilter, async (req, res) => {
  try {
    const topicId = parseInt(req.params.id, 10);
    const content = cleanText(req.body.content);
    if (!content) return res.status(200).json({ status: -1, message: '内容不能为空' });

    // 校验话题存在且生效
    const topics = await query('SELECT id FROM trending_topics WHERE id = ? AND is_active = 1', [topicId]);
    if (!topics || topics.length === 0) return res.status(200).json({ status: -1, message: '话题不存在或已下线' });

    const result = await query(
      'INSERT INTO trending_posts (topic_id, user_id, content) VALUES (?, ?, ?)',
      [topicId, req.user.id, content]
    );
    const postId = result.insertId;

    // 保存图片
    const files = req.files || [];
    for (let i = 0; i < files.length; i++) {
      const key = await saveTrendingPostImage(files[i], postId, i);
      await query('INSERT INTO trending_post_images (post_id, file_path, sort_order) VALUES (?, ?, ?)', [postId, key, i]);
    }

    let expResult = null;
    if (isPostContentEligible(null, content)) {
      expResult = await grantExp(req.user.id, {
        action: 'post',
        refType: 'trending_post',
        refId: postId,
      });
    }

    res.status(200).json(attachExp({ status: 0, message: '发布成功', data: { id: postId } }, expResult));
  } catch (e) {
    console.error('热搜发帖错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 热搜帖详情 ----------
router.get('/trending/posts/:id', async (req, res) => {
  try {
    const postId = parseInt(req.params.id, 10);
    const viewer = parseOptionalUser(req);
    const viewerUid = viewer && viewer.id != null ? parseInt(viewer.id, 10) : 0;
    const rows = await query(
      `SELECT p.id, p.topic_id, p.content, p.created_at,
              u.id AS user_id, u.username, u.nickname, u.avatar
       FROM trending_posts p
       JOIN users u ON p.user_id = u.id
       WHERE p.id = ? AND p.deleted_at IS NULL AND p.hidden_by_admin = 0`,
      [postId]
    );
    if (!rows || rows.length === 0) return res.status(200).json({ status: -1, message: '帖子不存在' });
    const r = rows[0];
    if ((await userBlocks.blockedIds(viewerUid)).includes(Number(r.user_id))) {
      return res.status(200).json({ status: -1, message: '帖子不存在' });
    }

    const [imgRows, likeRows, commentRows, userLikedRows] = await Promise.all([
      query('SELECT file_path, sort_order FROM trending_post_images WHERE post_id = ? ORDER BY sort_order ASC', [postId]),
      query('SELECT COUNT(*) AS cnt FROM trending_post_likes WHERE post_id = ?', [postId]),
      query('SELECT COUNT(*) AS cnt FROM trending_post_comments WHERE post_id = ? AND deleted_at IS NULL', [postId]),
      viewerUid > 0
        ? query('SELECT 1 AS v FROM trending_post_likes WHERE post_id = ? AND user_id = ? LIMIT 1', [postId, viewerUid])
        : Promise.resolve([]),
    ]);

    res.status(200).json({
      status: 0, message: '获取成功',
      data: {
        id: r.id,
        topic_id: r.topic_id,
        content: r.content,
        created_at: r.created_at,
        images: (imgRows || []).map((img) => ({ url: assetUrl(img.file_path), sort_order: img.sort_order })),
        like_count: (likeRows && likeRows[0]) ? likeRows[0].cnt : 0,
        comment_count: (commentRows && commentRows[0]) ? commentRows[0].cnt : 0,
        user_liked: !!(userLikedRows && userLikedRows.length > 0),
        author: {
          id: r.user_id,
          username: r.username,
          nickname: r.nickname,
          name: r.nickname || r.username || '匿名',
          avatar: assetUrl(r.avatar),
        },
      },
    });
  } catch (e) {
    console.error('热搜帖详情错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 热搜帖评论列表 ----------
router.get('/trending/posts/:id/comments', async (req, res) => {
  try {
    const postId = parseInt(req.params.id, 10);
    const rows = await query(
      `SELECT c.id, c.post_id, c.user_id, c.parent_id, c.content, c.created_at,
              u.username, u.nickname, u.avatar
       FROM trending_post_comments c
       LEFT JOIN users u ON c.user_id = u.id
       WHERE c.post_id = ? AND c.deleted_at IS NULL
       ORDER BY c.created_at ASC`,
      [postId]
    );
    const list = nestCommentRows(rows || []);
    res.status(200).json({ status: 0, message: '获取成功', data: userBlocks.filterComments(list, await userBlocks.blockedIds(userBlocks.viewerIdFrom(req))) });
  } catch (e) {
    console.error('热搜帖评论列表错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 发表热搜帖评论 ----------
router.post('/trending/posts/:id/comments', authenticateToken, checkSanction, sensitiveWordFilter, async (req, res) => {
  try {
    const postId = parseInt(req.params.id, 10);
    const content = cleanText(req.body.content);
    const parentId = req.body.parent_id ? parseInt(req.body.parent_id, 10) : null;
    if (!content) return res.status(200).json({ status: -1, message: '内容不能为空' });

    // 校验帖子存在
    const posts = await query('SELECT id FROM trending_posts WHERE id = ? AND deleted_at IS NULL AND hidden_by_admin = 0', [postId]);
    if (!posts || posts.length === 0) return res.status(200).json({ status: -1, message: '帖子不存在' });

    // 如果是回复，校验父评论存在且属于同一帖子
    if (parentId) {
      const parents = await query('SELECT id FROM trending_post_comments WHERE id = ? AND post_id = ? AND deleted_at IS NULL', [parentId, postId]);
      if (!parents || parents.length === 0) return res.status(200).json({ status: -1, message: '父评论不存在' });
    }

    const [postRow] = await query('SELECT user_id FROM trending_posts WHERE id = ?', [postId]);

    if (await userBlocks.hasBlocked(postRow?.user_id, req.user.id)) return res.status(403).json(userBlocks.REJECTED);
    if (parentId) {
      const [parent] = (await query('SELECT user_id FROM trending_post_comments WHERE id = ?', [parentId])) || [];
      if (await userBlocks.hasBlocked(parent?.user_id, req.user.id)) return res.status(403).json(userBlocks.REJECTED);
    }

    const result = await query(
      'INSERT INTO trending_post_comments (post_id, user_id, parent_id, content) VALUES (?, ?, ?, ?)',
      [postId, req.user.id, parentId, content]
    );

    let expResult = null;
    if (postRow && postRow.user_id !== req.user.id && isCommentEligible(content)) {
      expResult = await grantExp(req.user.id, {
        action: 'comment',
        refType: 'trending_post',
        refId: postId,
      });
      await checkAndGrantPostPopularRewards('trending', postId, postRow.user_id);
    }

    // 通知帖主
    if (postRow && postRow.user_id && postRow.user_id !== req.user.id) {
      createNotification({ userId: postRow.user_id, type: 'trending_comment', fromUserId: req.user.id, postId, commentId: result.insertId, extra: { content: content.slice(0, 80) } }).catch(() => {});
    }

    res.status(200).json(attachExp({ status: 0, message: '评论成功', data: { id: result.insertId } }, expResult));
  } catch (e) {
    console.error('热搜帖评论错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 热搜帖点赞/取消点赞 ----------
router.post('/trending/posts/:id/like', authenticateToken, async (req, res) => {
  try {
    const postId = parseInt(req.params.id, 10);
    const posts = await query('SELECT id FROM trending_posts WHERE id = ? AND deleted_at IS NULL AND hidden_by_admin = 0', [postId]);
    if (!posts || posts.length === 0) return res.status(200).json({ status: -1, message: '帖子不存在' });

    const [postAuthor] = await query('SELECT user_id FROM trending_posts WHERE id = ?', [postId]);
    const authorId = postAuthor && postAuthor.user_id;

    const existing = await query(
      'SELECT 1 FROM trending_post_likes WHERE post_id = ? AND user_id = ?',
      [postId, req.user.id]
    );
    let liked;
    let expResult = null;
    if (existing && existing.length > 0) {
      await query('DELETE FROM trending_post_likes WHERE post_id = ? AND user_id = ?', [postId, req.user.id]);
      liked = false;
      if (authorId && authorId !== req.user.id) {
        expResult = await revokeByRef(req.user.id, {
          action: 'like',
          refType: 'trending_post',
          refId: postId,
        });
      }
    } else {
      await query('INSERT INTO trending_post_likes (post_id, user_id) VALUES (?, ?)', [postId, req.user.id]);
      liked = true;
      if (authorId && authorId !== req.user.id) {
        expResult = await grantExp(req.user.id, {
          action: 'like',
          refType: 'trending_post',
          refId: postId,
        });
        await checkAndGrantPostPopularRewards('trending', postId, authorId);
      }
    }
    // 通知帖主
    if (liked && authorId && authorId !== req.user.id) {
      createNotification({ userId: authorId, type: 'trending_like', fromUserId: req.user.id, postId }).catch(() => {});
    }
    const [cntRow] = await query('SELECT COUNT(*) AS cnt FROM trending_post_likes WHERE post_id = ?', [postId]);
    res.status(200).json(attachExp({
      status: 0,
      message: liked ? '点赞成功' : '已取消点赞',
      data: { liked, like_count: (cntRow && cntRow.cnt) || 0 },
    }, expResult));
  } catch (e) {
    console.error('热搜帖点赞错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 管理员 CRUD 热搜话题 ----------
router.post('/trending', authenticateToken, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  try {
    const title = cleanText(req.body.title);
    if (!title) return res.status(200).json({ status: -1, message: '请输入标题' });
    const description = cleanText(req.body.description);
    const sortOrder = parseInt(req.body.sort_order, 10) || 0;

    const result = await query(
      'INSERT INTO trending_topics (title, description, sort_order, created_by) VALUES (?, ?, ?, ?)',
      [title, description, sortOrder, req.user.id]
    );
    res.status(200).json({ status: 0, message: '热搜创建成功', data: { id: result.insertId } });
  } catch (e) {
    console.error('创建热搜错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

router.patch('/trending/:id', authenticateToken, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  try {
    const id = parseInt(req.params.id, 10);
    const sets = [];
    const params = [];
    if (req.body.title !== undefined) { sets.push('title = ?'); params.push(cleanText(req.body.title)); }
    if (req.body.description !== undefined) { sets.push('description = ?'); params.push(cleanText(req.body.description)); }
    if (req.body.sort_order !== undefined) { sets.push('sort_order = ?'); params.push(parseInt(req.body.sort_order, 10) || 0); }
    if (req.body.is_active !== undefined) { sets.push('is_active = ?'); params.push(req.body.is_active ? 1 : 0); }
    if (req.body.starts_at !== undefined) { sets.push('starts_at = ?'); params.push(req.body.starts_at || null); }
    if (req.body.ends_at !== undefined) { sets.push('ends_at = ?'); params.push(req.body.ends_at || null); }
    if (sets.length === 0) return res.status(200).json({ status: -1, message: '无更新内容' });
    params.push(id);
    await query(`UPDATE trending_topics SET ${sets.join(', ')} WHERE id = ?`, params);
    res.status(200).json({ status: 0, message: '热搜更新成功' });
  } catch (e) {
    console.error('更新热搜错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

router.delete('/trending/:id', authenticateToken, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  try {
    const id = parseInt(req.params.id, 10);
    await query('DELETE FROM trending_topics WHERE id = ?', [id]);
    res.status(200).json({ status: 0, message: '热搜已删除' });
  } catch (e) {
    console.error('删除热搜错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ============================================
// 校园此刻
// ============================================

// ---------- 校园动态列表 ----------
// Shared visibility boundary for campus detail, comments/replies and likes.
// Legacy anonymous reads remain supported; new news requires a valid login.
const { createVisibilityGate, handleError: campusNewsError } = require('./campusNews');
router.use('/campus-posts/:id', createVisibilityGate({ query, authenticate: authenticateToken }));
router.use('/campus-posts/:id', campusNewsError);

router.get('/campus-feed', async (req, res) => {
  try {
    const tab = req.query.tab === 'college' ? 'college' : 'school';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(20, Math.max(1, parseInt(req.query.pageSize, 10) || 10));
    const offset = (page - 1) * pageSize;

    // school tab allows SchoolDepartment and Official; college tab allows College and Major.
    const orgTypeCondition = tab === 'college'
      ? "AND o.type IN ('College', 'Major')"
      : "AND o.type IN ('SchoolDepartment', 'Official')";

    const excluded = userBlocks.excludeSql('cp.author_user_id', await userBlocks.blockedIds(userBlocks.viewerIdFrom(req)));
    const countRows = await query(
      `SELECT COUNT(*) AS total
       FROM campus_posts cp
       JOIN organizations o ON cp.organization_id = o.id
       WHERE cp.source_kind = 'legacy' AND cp.lifecycle_status = 'published' AND cp.feed_tab = ? AND cp.deleted_at IS NULL AND cp.hidden_by_admin = 0 ${orgTypeCondition}${excluded.sql}`,
      [tab, ...excluded.params]
    );
    const total = (countRows && countRows[0]) ? countRows[0].total : 0;

    const rows = await query(
      `SELECT cp.id, cp.title, cp.content, cp.feed_tab, cp.created_at,
              o.id AS org_id, o.name AS org_name, o.type AS org_type, o.avatar AS org_avatar,
              u.id AS author_id, u.username, u.nickname
       FROM campus_posts cp
       JOIN organizations o ON cp.organization_id = o.id
       JOIN users u ON cp.author_user_id = u.id
       WHERE cp.source_kind = 'legacy' AND cp.lifecycle_status = 'published' AND cp.feed_tab = ? AND cp.deleted_at IS NULL AND cp.hidden_by_admin = 0 ${orgTypeCondition}${excluded.sql}
       ORDER BY cp.created_at DESC
       LIMIT ${pageSize} OFFSET ${offset}`,
      [tab, ...excluded.params]
    );
    // 批量获取图片
    const postIds = (rows || []).map((r) => r.id);
    const imgRows = postIds.length > 0
      ? await query(`SELECT post_id, file_path, sort_order FROM campus_post_images WHERE post_id IN (${postIds.join(',')}) ORDER BY sort_order ASC`)
      : [];
    const imagesMap = {};
    for (const img of imgRows || []) {
      if (!imagesMap[img.post_id]) imagesMap[img.post_id] = [];
      imagesMap[img.post_id].push({ url: assetUrl(img.file_path), sort_order: img.sort_order });
    }

    const list = (rows || []).map((r) => ({
      id: r.id,
      title: r.title,
      content: r.content,
      feed_tab: r.feed_tab,
      created_at: r.created_at,
      images: imagesMap[r.id] || [],
      organization: {
        id: r.org_id,
        name: r.org_name,
        type: r.org_type,
        avatar: assetUrl(r.org_avatar),
      },
      author: {
        id: r.author_id,
        name: r.nickname || r.username || '匿名',
      },
    }));
    const hasMore = offset + pageSize < total;
    res.status(200).json({ status: 0, message: '获取成功', data: { list, total, page, pageSize, hasMore } });
  } catch (e) {
    console.error('校园动态列表错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 发校园帖（组织身份，支持图片） ----------
router.post('/campus-posts', authenticateToken, checkCampusSanction, (req, res, next) => {
  postImagesUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '图片上传失败' });
    next();
  });
}, rejectLegacyCampusImages, sensitiveWordFilter.strict, async (req, res) => {
  try {
    const organizationId = parseInt(req.body.organization_id, 10);
    if (Object.keys(req.body).some(key => !['organization_id','feed_tab','title','content'].includes(key))) {
      return res.status(400).json({ status: -1, message: '旧组织发布入口不接受来源、生命周期或管理字段' });
    }
    const feedTab = req.body.feed_tab === 'college' ? 'college' : 'school';
    const title = cleanText(req.body.title);
    const content = cleanText(req.body.content);
    if (!organizationId || !title || !content) return res.status(200).json({ status: -1, message: '请填写完整信息' });

    // 校验用户是否为该组织成员
    const members = await query(
      'SELECT om.permission_level, o.type AS org_type FROM organization_memberships om JOIN organizations o ON om.organization_id = o.id WHERE om.organization_id = ? AND om.user_id = ? AND o.is_active = 1',
      [organizationId, req.user.id]
    );
    if (!members || members.length === 0) {
      return res.status(403).json({ status: -1, message: '你不在该组织中或无发帖权限' });
    }
    const m = members[0];
    if (Number(m.permission_level) < 1) {
      return res.status(403).json({ status: -1, message: '当前组织身份没有通知发布权限' });
    }

    // 校验组织类型与 tab 匹配
    if (feedTab === 'college' && !['College', 'Major'].includes(m.org_type)) {
      return res.status(403).json({ status: -1, message: '学院通知仅限 College/Major 类型组织发布' });
    }
    if (feedTab === 'school' && !['SchoolDepartment', 'Official'].includes(m.org_type)) {
      return res.status(403).json({ status: -1, message: '学校公告仅限 SchoolDepartment/Official 类型组织发布' });
    }

    const result = await query(
      "INSERT INTO campus_posts (organization_id, author_user_id, feed_tab, title, content, source_kind, lifecycle_status) VALUES (?, ?, ?, ?, ?, 'legacy', 'published')",
      [organizationId, req.user.id, feedTab, title, content]
    );
    const postId = result.insertId;

    // 保存图片
    const files = req.files || [];
    for (let i = 0; i < files.length; i++) {
      const key = await saveCampusPostImage(files[i], postId, i);
      await query('INSERT INTO campus_post_images (post_id, file_path, sort_order) VALUES (?, ?, ?)', [postId, key, i]);
    }

    res.status(200).json({ status: 0, message: '发布成功', data: { id: postId } });
  } catch (e) {
    console.error('发校园帖错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// ---------- 校园帖详情 ----------
router.get('/campus-posts/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const viewer = parseOptionalUser(req);
    const viewerUid = viewer && viewer.id != null ? parseInt(viewer.id, 10) : 0;
    const rows = await query(
      `SELECT cp.id, cp.title, cp.content, cp.feed_tab, cp.created_at, cp.source_kind, cp.category,
              o.id AS org_id, o.name AS org_name, o.type AS org_type, o.avatar AS org_avatar,
              u.id AS author_id, u.username, u.nickname, u.avatar AS author_avatar
       FROM campus_posts cp
       LEFT JOIN organizations o ON cp.organization_id = o.id
       JOIN users u ON cp.author_user_id = u.id
       WHERE cp.id = ? AND cp.deleted_at IS NULL AND cp.hidden_by_admin = 0 AND cp.lifecycle_status = 'published'`,
      [id]
    );
    if (!rows || rows.length === 0) return res.status(200).json({ status: -1, message: '帖子不存在' });
    const r = rows[0];
    if ((await userBlocks.blockedIds(viewerUid)).includes(Number(r.author_id))) return res.status(200).json({ status: -1, message: '帖子不存在' });

    const [imgRows, interactionMap] = await Promise.all([
      query('SELECT file_path, sort_order, 0 AS news_asset FROM campus_post_images WHERE post_id = ? UNION ALL SELECT a.object_key AS file_path, i.sort_order, 1 AS news_asset FROM campus_news_images i JOIN campus_news_assets a ON a.id=i.asset_id WHERE i.post_id=? ORDER BY sort_order ASC', [id, id]),
      campusLikeStats(query, [id], viewerUid > 0 ? viewerUid : null),
    ]);
    const interactions = interactionMap.get(String(id));

    res.status(200).json({
      status: 0, message: '获取成功',
      data: {
        id: r.id,
        title: r.title,
        content: r.content,
        feed_tab: r.feed_tab,
        source_kind: r.source_kind,
        category: r.category,
        created_at: r.created_at,
        images: (imgRows || []).map((img) => ({ url: img.news_asset ? require('../services/campusNews/assets').assetUrl(img.file_path, 'local', viewerUid) : assetUrl(img.file_path), sort_order: img.sort_order })),
        like_count: interactions.like_count,
        comment_count: interactions.comment_count,
        user_liked: interactions.liked === true,
        interactions,
        organization: { id: r.org_id, name: r.org_name, type: r.org_type, avatar: assetUrl(r.org_avatar) },
        author: {
          id: r.author_id,
          username: r.username,
          nickname: r.nickname,
          name: r.nickname || r.username || '匿名',
          avatar: assetUrl(r.author_avatar),
        },
      },
    });
  } catch (e) {
    if (e.code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({ status: -1, message: '请先执行数据库迁移 054 Run migration 054' });
    }
    console.error('校园帖详情错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// 校园帖评论是游标分页：过滤后某页可能偏少，但游标不受影响
async function hideBlockedCampusComments(viewerId, data) {
  const hidden = await userBlocks.blockedIds(viewerId);
  if (!hidden.length || !data) return data;
  if (Array.isArray(data)) return userBlocks.filterComments(data, hidden);
  return Array.isArray(data.items) ? { ...data, items: userBlocks.filterComments(data.items, hidden) } : data;
}

// ---------- 校园帖评论列表 ----------
const optionalCampusAuth = (req,res,next) => req.headers.authorization ? authenticateToken(req,res,next) : next();
router.get('/campus-posts/:id/comments', optionalCampusAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const data = await campusInteractions.comments(req.user?.id,req.params.id,{ threads:req.query.view==='threads',limit:req.query.limit,cursor:req.query.cursor });
    res.json({status:0,data:await hideBlockedCampusComments(req.user?.id,data)});
  } catch (error) { replyInteractionError(error,res); }
});
router.get('/campus-posts/:id/comments/:rootId/replies',optionalCampusAuth,async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  try { res.json({status:0,data:await hideBlockedCampusComments(req.user?.id,await campusInteractions.comments(req.user?.id,req.params.id,{threads:true,rootId:req.params.rootId,limit:req.query.limit,cursor:req.query.cursor}))}); }
  catch(error){replyInteractionError(error,res);}
});
router.delete('/campus-posts/:id/comments/:commentId',authenticateToken,async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  try { res.json({status:0,data:await campusInteractions.deleteComment(req.user.id,req.params.id,req.params.commentId,req.body)}); }
  catch(error){replyInteractionError(error,res);}
});

// ---------- Existing campus writes: same-connection permission/visibility transaction ----------
router.post('/campus-posts/:id/comments', authenticateToken, checkCampusSanction, sensitiveWordFilter.strict, async (req, res) => {
  try {
    res.setHeader('Cache-Control','private, no-store');
    if (!req.headers['idempotency-key']) { res.setHeader('X-API-Deprecated','true');res.setHeader('X-API-Retry-Safe','false'); }
    const [post] = (await query('SELECT author_user_id FROM campus_posts WHERE id = ?', [req.params.id])) || [];
    if (await userBlocks.hasBlocked(post?.author_user_id, req.user.id)) return res.status(403).json(userBlocks.REJECTED);
    const data = await campusInteractions.comment(req.user.id, req.params.id, req.body, req.headers['idempotency-key']);
    res.status(200).json({ status: 0, message: '评论成功', data });
  } catch (error) {
    replyInteractionError(error, res);
  }
});

// Explicit state/count reads and idempotent writes. Legacy toggle stays separate below.
router.get('/campus-posts/:id/interactions', (req, res, next) => req.headers.authorization ? authenticateToken(req, res, next) : next(), async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    res.json({ status: 0, data: await campusInteractions.interactions(req.user?.id, req.params.id) });
  } catch (error) { replyInteractionError(error, res); }
});
for (const [method, desired] of [['put', true], ['delete', false]]) {
  router[method]('/campus-posts/:id/like', authenticateToken, async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      if (req.body && Object.keys(req.body).length) return res.status(400).json({ status: -1, message: '显式点赞接口不接受状态覆盖字段' });
      const data = await campusInteractions.setLike(req.user.id, req.params.id, desired);
      res.json({ status: 0, data });
    } catch (error) { replyInteractionError(error, res); }
  });
}
router.post('/campus-posts/:id/like', authenticateToken, async (req, res) => {
  res.setHeader('X-API-Deprecated', 'true');
  res.setHeader('X-API-Retry-Safe', 'false');
  try {
    // No receipt table has been approved. Never silently execute a keyed toggle twice.
    const keys = Object.keys(req.body || {});
    if (!keys.length && req.headers['idempotency-key']) return res.status(503).json({ status: -1, code: 'CAMPUS_TOGGLE_RECEIPTS_UNAVAILABLE', message: '旧带标识切换接口尚未接入，请改用 PUT/DELETE' });
    if (keys.length && (keys.length !== 1 || keys[0] !== 'liked' || typeof req.body.liked !== 'boolean')) return res.status(400).json({ status: -1, message: '点赞参数无效' });
    const data = keys.length ? await campusInteractions.setLike(req.user.id, req.params.id, req.body.liked)
      : await campusInteractions.toggleLike(req.user.id, req.params.id, true);
    res.status(200).json({ status: 0, message: data.liked ? '点赞成功' : '已取消点赞', data });
  } catch (error) {
    replyInteractionError(error, res);
  }
});

// ============================================
// 广场轮播（与食堂轮播结构一致、数据独立；支持上传图片/gif）
// ============================================

router.get('/banners', async (req, res) => {
  try {
    const now = new Date();
    const rows = await simpleCache.getOrSet('square:banners:v1', 5 * 60 * 1000, async () => {
      return await query(
        `SELECT id, type, title, subtitle, image_url, link_type, link_target, sort_order
         FROM square_banners
         WHERE is_active = 1
           AND (starts_at IS NULL OR starts_at <= ?)
           AND (ends_at IS NULL OR ends_at >= ?)
           AND (
             type <> 'ad'
             OR (
               link_type = 'none'
               OR (
                 link_type = 'post'
                 AND EXISTS (
                 SELECT 1
                 FROM advertisement_posts ap
                 WHERE ap.post_id = CAST(link_target AS UNSIGNED)
                   AND ap.status = 'active'
                 )
               )
             )
           )
         ORDER BY sort_order ASC, id ASC
         LIMIT 10`,
        [now, now]
      );
    });
    const list = (rows || []).map((r) => ({
      id: r.id, type: r.type, title: r.title, subtitle: r.subtitle || '',
      image_url: assetUrl(r.image_url), link_type: r.link_type, link_target: r.link_target || '',
      sort_order: r.sort_order,
    }));
    res.status(200).json({ status: 0, message: '获取成功', data: list });
  } catch (e) {
    console.error('广场轮播获取错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// Admin: 全量列表（含未生效，供管理端）
router.get('/banners/admin', authenticateToken, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  try {
    const rows = await query(
      `SELECT sb.id, sb.type, sb.title, sb.subtitle, sb.image_url, sb.link_type, sb.link_target,
              sb.sort_order, sb.is_active,
              ap.post_id AS advertisement_id, p.title AS advertisement_title,
              ap.status AS advertisement_status
       FROM square_banners sb
       LEFT JOIN advertisement_posts ap
         ON sb.type = 'ad' AND sb.link_type = 'post'
        AND ap.post_id = CAST(sb.link_target AS UNSIGNED)
       LEFT JOIN posts p ON p.id = ap.post_id
       ORDER BY sb.sort_order ASC, sb.id ASC`
    );
    const list = (rows || []).map((r) => ({
      ...r, subtitle: r.subtitle || '', link_target: r.link_target || '',
      image_url: assetUrl(r.image_url),
      image_path: r.image_url,
    }));
    res.status(200).json({ status: 0, message: '获取成功', data: list });
  } catch (e) {
    console.error('广场轮播管理列表错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// 上传图片
router.post('/banners/upload', authenticateToken, (req, res, next) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  bannerImageUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '图片格式或大小不符合要求' });
    next();
  });
}, async (req, res) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ status: -1, message: '请选择图片' });
    // 先插入占位记录获取 id，用于生成 key
    const result = await query(
      'INSERT INTO square_banners (type, title, image_url) VALUES (?, ?, ?)',
      ['content', '_uploading', '']
    );
    const bannerId = result.insertId;
    const key = await saveSquareBannerImage(file, bannerId);
    await query('UPDATE square_banners SET image_url = ? WHERE id = ?', [key, bannerId]);
    invalidateSquareBannerCache();
    res.status(200).json({ status: 0, message: '上传成功', data: { id: bannerId, image_url: assetUrl(key) } });
  } catch (e) {
    console.error('广场轮播上传错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// 创建（支持 multipart 上传图片或填写 URL）
router.post('/banners', authenticateToken, (req, res, next) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  bannerImageUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '图片格式或大小不符合要求' });
    next();
  });
}, async (req, res) => {
  try {
    const parsed = parseBannerBody(req.body);
    if (!parsed.title) return res.status(400).json({ status: -1, message: '标题不能为空' });
    if (parsed.type === 'ad' && !['none', 'post'].includes(parsed.link_type)) {
      return res.status(400).json({ status: -1, message: '广告轮播只能不跳转或跳转广告帖' });
    }
    if (parsed.type === 'ad' && parsed.link_type === 'post') {
      const target = await validateAdvertisementTarget(parsed.link_target);
      if (!target.ok) return res.status(400).json({ status: -1, message: target.message });
    }
    let imagePath = req.body && req.body.image_url != null ? String(req.body.image_url).trim() : '';
    if (!imagePath && !req.file) return res.status(400).json({ status: -1, message: '请上传图片或填写图片地址' });
    const result = await query(
      `INSERT INTO square_banners (type, title, subtitle, image_url, link_type, link_target, sort_order, starts_at, ends_at, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [parsed.type, parsed.title, parsed.subtitle, imagePath, parsed.link_type, parsed.link_target, parsed.sort_order, parsed.starts_at, parsed.ends_at, parsed.is_active]
    );
    const bannerId = result.insertId;
    if (req.file) {
      const key = await saveSquareBannerImage(req.file, bannerId);
      await query('UPDATE square_banners SET image_url = ? WHERE id = ?', [key, bannerId]);
    }
    invalidateSquareBannerCache();
    res.status(200).json({ status: 0, message: '轮播创建成功', data: { id: bannerId } });
  } catch (e) {
    console.error('广场轮播创建错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

// 编辑（支持 multipart 上传新图片或填写新 URL）
router.patch('/banners/:id', authenticateToken, (req, res, next) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  bannerImageUpload(req, res, (err) => {
    if (err) return res.status(400).json({ status: -1, message: err.message || '图片格式或大小不符合要求' });
    next();
  });
}, async (req, res) => {
  try {
    const bannerId = parseInt(req.params.id, 10);
    if (!bannerId) return res.status(400).json({ status: -1, message: '轮播 ID 无效' });
    const existing = await query('SELECT id FROM square_banners WHERE id = ?', [bannerId]);
    if (!existing || !existing.length) return res.status(404).json({ status: -1, message: '轮播不存在' });
    const parsed = parseBannerBody(req.body);
    if (!parsed.title) return res.status(400).json({ status: -1, message: '标题不能为空' });
    if (parsed.type === 'ad' && !['none', 'post'].includes(parsed.link_type)) {
      return res.status(400).json({ status: -1, message: '广告轮播只能不跳转或跳转广告帖' });
    }
    if (parsed.type === 'ad' && parsed.link_type === 'post') {
      const target = await validateAdvertisementTarget(parsed.link_target);
      if (!target.ok) return res.status(400).json({ status: -1, message: target.message });
    }
    const sets = [];
    const params = [];
    sets.push('type = ?'); params.push(parsed.type);
    sets.push('title = ?'); params.push(parsed.title);
    sets.push('subtitle = ?'); params.push(parsed.subtitle || null);
    sets.push('link_type = ?'); params.push(parsed.link_type);
    sets.push('link_target = ?'); params.push(parsed.link_target);
    sets.push('sort_order = ?'); params.push(parsed.sort_order);
    sets.push('starts_at = ?'); params.push(parsed.starts_at);
    sets.push('ends_at = ?'); params.push(parsed.ends_at);
    sets.push('is_active = ?'); params.push(parsed.is_active);
    if (req.file) {
      const key = await saveSquareBannerImage(req.file, bannerId);
      sets.push('image_url = ?'); params.push(key);
    } else if (req.body && req.body.image_url != null) {
      sets.push('image_url = ?'); params.push(String(req.body.image_url).trim());
    }
    params.push(bannerId);
    await query(`UPDATE square_banners SET ${sets.join(', ')} WHERE id = ?`, params);
    invalidateSquareBannerCache();
    res.status(200).json({ status: 0, message: '轮播更新成功' });
  } catch (e) {
    console.error('广场轮播更新错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

router.delete('/banners/:id', authenticateToken, async (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ status: -1, message: '仅管理员' });
  try {
    await query('DELETE FROM square_banners WHERE id = ?', [parseInt(req.params.id, 10)]);
    invalidateSquareBannerCache();
    res.status(200).json({ status: 0, message: '轮播已删除' });
  } catch (e) {
    console.error('广场轮播删除错误:', e);
    res.status(500).json({ status: -1, message: '服务器错误' });
  }
});

module.exports = router;
