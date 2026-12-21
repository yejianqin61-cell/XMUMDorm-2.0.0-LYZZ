/**
 * 全局屏蔽（#210）。规则见 docs/specs/用户/全局屏蔽.md §3.3。
 *
 * - 内容与通知是单向的：我屏蔽了 B，我看不到 B。
 * - 私信与交友是双向的：任一方屏蔽，双方都看不到、发不了。
 * - 互动（评论、关注、接单…）：内容主人屏蔽了我，我的操作被通用错误拒绝。
 *
 * 087 迁移还没跑时一律按「没有屏蔽」处理，部署先于迁移不会让列表 500。
 */
const jwt = require('jsonwebtoken');
const { query, pool } = require('../database');
const { getJwtSecret } = require('../utils/jwtSecret');

/** 不透露「你被屏蔽了」。 */
const REJECTED = Object.freeze({ status: -1, code: 'ACTION_UNAVAILABLE', message: '暂时无法进行此操作' });
const MAX_ROWS = 2000;

const isMissingTable = (error) => error?.code === 'ER_NO_SUCH_TABLE';
const toId = (value) => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

async function safeQuery(sql, params) {
  try {
    return (await query(sql, params)) || [];
  } catch (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
}

/** 公开读接口上的可选身份，只用来决定过滤谁；令牌无效按游客处理。 */
function viewerIdFrom(req) {
  const token = String(req.headers?.authorization || '').split(' ')[1];
  if (!token) return 0;
  try {
    return toId(jwt.verify(token, getJwtSecret())?.id);
  } catch {
    return 0;
  }
}

/** 我屏蔽的人。游客返回空数组且不查库。 */
async function blockedIds(viewerId) {
  const me = toId(viewerId);
  if (!me) return [];
  const rows = await safeQuery(`SELECT blocked_id AS id FROM user_blocks WHERE blocker_id = ? LIMIT ${MAX_ROWS}`, [me]);
  return rows.map((r) => Number(r.id)).filter(Boolean);
}

/** 与我之间有任一方向屏蔽的人（私信、交友）。 */
async function blockedEitherIds(viewerId) {
  const me = toId(viewerId);
  if (!me) return [];
  const rows = await safeQuery(
    `SELECT blocked_id AS id FROM user_blocks WHERE blocker_id = ?
     UNION SELECT blocker_id AS id FROM user_blocks WHERE blocked_id = ? LIMIT ${MAX_ROWS}`,
    [me, me]
  );
  return rows.map((r) => Number(r.id)).filter(Boolean);
}

/** owner 是否屏蔽了 actor。 */
async function hasBlocked(ownerId, actorId) {
  const owner = toId(ownerId);
  const actor = toId(actorId);
  if (!owner || !actor || owner === actor) return false;
  const rows = await safeQuery('SELECT 1 AS hit FROM user_blocks WHERE blocker_id = ? AND blocked_id = ? LIMIT 1', [owner, actor]);
  return rows.length > 0;
}

async function blockedEitherWay(a, b) {
  return (await hasBlocked(a, b)) || (await hasBlocked(b, a));
}

/** 拼进 WHERE 的排除条件；column 只接受代码里的常量。 */
function excludeSql(column, ids) {
  if (!ids.length) return { sql: '', params: [] };
  return { sql: ` AND (${column} IS NULL OR ${column} NOT IN (${ids.map(() => '?').join(',')}))`, params: ids };
}

/** 评论树过滤：去掉被屏蔽者的评论（连同其下回复），不改原数组（列表可能来自缓存）。 */
function filterComments(list, ids, key = 'user_id') {
  if (!ids.length) return list;
  const hidden = new Set(ids);
  return (list || [])
    .filter((c) => !hidden.has(Number(c[key])))
    .map((c) => (Array.isArray(c.replies) ? { ...c, replies: filterComments(c.replies, ids, key) } : c));
}

/**
 * 屏蔽，并在同一事务里解除关注、清招呼（R3）。幂等。
 * 返回 { error } 或 {}。
 */
async function blockUser(blockerId, targetId) {
  const me = toId(blockerId);
  const target = toId(targetId);
  if (!target || target === me) return { error: { http: 400, message: '不能屏蔽自己' } };
  const rows = await query('SELECT role, status FROM users WHERE id = ? LIMIT 1', [target]);
  if (!rows?.[0]) return { error: { http: 404, message: '用户不存在' } };
  if (rows[0].role === 'admin') return { error: { http: 400, message: '管理员与官方账号不能屏蔽' } };

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('INSERT IGNORE INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)', [me, target]);
    for (const sql of [
      'DELETE FROM user_follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)',
      'DELETE FROM date_likes WHERE (from_user_id = ? AND to_user_id = ?) OR (from_user_id = ? AND to_user_id = ?)',
    ]) {
      try {
        await conn.execute(sql, [me, target, target, me]);
      } catch (error) {
        if (!isMissingTable(error)) throw error;
      }
    }
    await conn.commit();
    return {};
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function unblockUser(blockerId, targetId) {
  await query('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?', [toId(blockerId), toId(targetId)]);
  // 交友旧表同步清掉，避免回填脚本重跑时把解除过的屏蔽带回来
  await safeQuery('DELETE FROM date_blocks WHERE user_id = ? AND blocked_user_id = ?', [toId(blockerId), toId(targetId)]);
}

/** 游标 = 上一页最后一条的 "时间|id"。 */
async function listBlocks(blockerId, { cursor, limit = 20 } = {}) {
  const size = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));
  const params = [toId(blockerId)];
  let after = '';
  if (cursor) {
    const [time, id] = Buffer.from(String(cursor), 'base64url').toString().split('|');
    if (!time || !toId(id) || Number.isNaN(Date.parse(time))) return null;
    after = ' AND (b.created_at < ? OR (b.created_at = ? AND b.blocked_id < ?))';
    params.push(new Date(time), new Date(time), toId(id));
  }
  const rows = await query(
    `SELECT b.blocked_id AS id, b.created_at, u.username, u.nickname, u.avatar
       FROM user_blocks b JOIN users u ON u.id = b.blocked_id
      WHERE b.blocker_id = ?${after}
      ORDER BY b.created_at DESC, b.blocked_id DESC
      LIMIT ${size + 1}`,
    params
  );
  const page = (rows || []).slice(0, size);
  const last = page[page.length - 1];
  const hasMore = (rows || []).length > size;
  return {
    rows: page,
    hasMore,
    nextCursor: hasMore ? Buffer.from(`${new Date(last.created_at).toISOString()}|${last.id}`).toString('base64url') : null,
  };
}

module.exports = {
  REJECTED,
  viewerIdFrom,
  blockedIds,
  blockedEitherIds,
  hasBlocked,
  blockedEitherWay,
  excludeSql,
  filterComments,
  blockUser,
  unblockUser,
  listBlocks,
};
