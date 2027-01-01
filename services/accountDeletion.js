/**
 * 账号注销：申请（7 天冷静期）→ 撤销 / 到期执行（匿名化与删除）。
 * 处置规则见 docs/specs/账号/注销与数据处置.md §3.3、§3.4。
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query, pool } = require('../database');

const COOLING_DAYS = 7;
const DELETED_NAME = '已注销用户';
const ACTIVE_ORDER_STATUSES = ['pending_verification', 'confirmed', 'preparing', 'delivering'];

/** 表不存在 = 那里没有这个人的数据（个别环境没跑全部迁移）；其它错误照常抛出。 */
async function run(conn, sql, params) {
  try {
    const [result] = await conn.execute(sql, params);
    return result;
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return [];
    throw error;
  }
}

/** R4：阻止注销的事项。返回 [] 表示可以申请。 */
async function getBlockers(userId, role) {
  const blockers = [];
  if (role === 'merchant' || role === 'admin') {
    blockers.push({ code: 'ROLE_NOT_ALLOWED', message: '商家与管理员账号不能自助注销，请联系管理员' });
  }
  let orders = [];
  try {
    orders = await query(
      `SELECT COUNT(*) AS n FROM shop_orders WHERE user_id = ? AND status IN (${ACTIVE_ORDER_STATUSES.map(() => '?').join(',')})`,
      [userId, ...ACTIVE_ORDER_STATUSES]
    );
  } catch (error) {
    if (error?.code !== 'ER_NO_SUCH_TABLE') throw error;
  }
  const n = Number(orders?.[0]?.n) || 0;
  if (n > 0) blockers.push({ code: 'ACTIVE_ORDERS', message: `你有 ${n} 个进行中的订单，完成后才能注销`, count: n });
  // 注销会清掉联系方式，商家就没法退款了
  let refunds = [];
  try {
    refunds = await query("SELECT COUNT(*) AS n FROM shop_orders WHERE user_id = ? AND refund_status = 'due'", [userId]);
  } catch (error) {
    if (!['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error?.code)) throw error;
  }
  const due = Number(refunds?.[0]?.n) || 0;
  if (due > 0) blockers.push({ code: 'REFUND_DUE', message: `你有 ${due} 个订单等待商家退款，退款后才能注销`, count: due });
  return blockers;
}

async function getUser(userId) {
  const rows = await query(
    'SELECT id, role, password_hash, deletion_scheduled_at FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  return rows?.[0] || null;
}

/** 申请注销。失败时返回 { error: { http, code, message } }。 */
async function requestDeletion(userId, { password, deleteContent }) {
  const user = await getUser(userId);
  if (!user) return { error: { http: 404, code: 'USER_NOT_FOUND', message: '账号不存在' } };
  if (!(await bcrypt.compare(password, user.password_hash))) {
    return { error: { http: 401, code: 'WRONG_PASSWORD', message: '密码不正确，请重新输入' } };
  }
  const blockers = await getBlockers(userId, user.role);
  if (blockers.length) {
    const forbidden = blockers.find((b) => b.code === 'ROLE_NOT_ALLOWED');
    const first = forbidden || blockers[0];
    return { error: { http: forbidden ? 403 : 409, code: first.code, message: first.message, blockers } };
  }
  await query(
    `UPDATE users SET deletion_requested_at = NOW(), deletion_scheduled_at = DATE_ADD(NOW(), INTERVAL ${COOLING_DAYS} DAY),
       deletion_delete_content = ? WHERE id = ? AND deletion_completed_at IS NULL`,
    [deleteContent ? 1 : 0, userId]
  );
  const after = await getUser(userId);
  return { scheduledAt: after?.deletion_scheduled_at || null };
}

/** 撤销。只对尚在冷静期内的账号生效。 */
async function restoreAccount(userId) {
  const result = await query(
    `UPDATE users SET deletion_requested_at = NULL, deletion_scheduled_at = NULL, deletion_delete_content = 0
      WHERE id = ? AND deletion_scheduled_at IS NOT NULL AND deletion_completed_at IS NULL`,
    [userId]
  );
  return result.affectedRows > 0;
}

// B 类：社交关系与互动记录，删行
const RELATION_DELETES = [
  'DELETE FROM user_follows WHERE follower_id = ? OR following_id = ?',
  'DELETE FROM date_likes WHERE from_user_id = ? OR to_user_id = ?',
  'DELETE FROM date_blocks WHERE user_id = ?',
  'DELETE FROM user_blocks WHERE blocker_id = ?',
  'DELETE FROM post_likes WHERE user_id = ?',
  'DELETE FROM campus_post_likes WHERE user_id = ?',
  'DELETE FROM trending_post_likes WHERE user_id = ?',
  'DELETE FROM confession_likes WHERE user_id = ?',
  'DELETE FROM confession_comment_likes WHERE user_id = ?',
  'DELETE FROM confession_favorites WHERE user_id = ?',
  'DELETE FROM club_likes WHERE user_id = ?',
  'DELETE FROM club_follows WHERE user_id = ?',
  'DELETE FROM club_members WHERE user_id = ?',
  'DELETE FROM organization_memberships WHERE user_id = ?',
  'DELETE FROM handbook_article_likes WHERE user_id = ?',
  'DELETE FROM handbook_article_saves WHERE user_id = ?',
  'DELETE FROM handbook_comment_likes WHERE user_id = ?',
  'DELETE FROM marketplace_item_wants WHERE user_id = ?',
  'DELETE FROM marketplace_item_likes WHERE user_id = ?',
  'DELETE FROM material_saves WHERE user_id = ?',
  'DELETE FROM product_favorites WHERE user_id = ?',
  'DELETE FROM club_activity_registrations WHERE user_id = ?',
  'DELETE FROM shop_merchant_members WHERE user_id = ?',
];

// 删关系之前先把冗余计数减掉
const COUNTER_FIXES = [
  'UPDATE handbook_articles a JOIN handbook_article_likes x ON x.article_id = a.id AND x.user_id = ? SET a.likes_count = GREATEST(a.likes_count - 1, 0)',
  'UPDATE handbook_articles a JOIN handbook_article_saves x ON x.article_id = a.id AND x.user_id = ? SET a.saves_count = GREATEST(a.saves_count - 1, 0)',
  'UPDATE handbook_comments c JOIN handbook_comment_likes x ON x.comment_id = c.id AND x.user_id = ? SET c.likes_count = GREATEST(c.likes_count - 1, 0)',
  'UPDATE marketplace_items i JOIN marketplace_item_wants x ON x.item_id = i.id AND x.user_id = ? SET i.wants_count = GREATEST(i.wants_count - 1, 0)',
];

// A 类：个人私有数据，物理删除
const PRIVATE_DELETES = [
  'DELETE p FROM shop_payment_proofs p JOIN shop_orders o ON o.id = p.order_id WHERE o.user_id = ?',
  'DELETE FROM shop_addresses WHERE user_id = ?',
  'DELETE FROM shop_cart_items WHERE user_id = ?',
  'DELETE FROM todos WHERE user_id = ?',
  'DELETE FROM wishes WHERE user_id = ?',
  'DELETE FROM class_reminder_sent WHERE user_id = ?',
  'DELETE FROM club_activity_reminders WHERE user_id = ?',
  'DELETE FROM push_mutes WHERE user_id = ?',
  'DELETE n FROM native_class_reminder_sent n JOIN push_devices d ON d.installation_id = n.installation_id WHERE d.user_id = ?',
  'DELETE FROM push_devices WHERE user_id = ?',
  'DELETE FROM timetable_courses WHERE user_id = ?',
  'DELETE FROM timetable_import_logs WHERE user_id = ?',
  'DELETE FROM diaries WHERE user_id = ?',
  'DELETE FROM handbook_checklists WHERE user_id = ?',
  'DELETE FROM push_subscriptions WHERE user_id = ?',
  'DELETE FROM date_profiles WHERE user_id = ?',
  'DELETE FROM material_downloads WHERE user_id = ?',
  'DELETE FROM notifications WHERE user_id = ?',
  'DELETE FROM tag_visibility WHERE user_id = ?',
  'DELETE FROM exp_logs WHERE user_id = ?',
  'DELETE FROM user_exp_daily WHERE user_id = ?',
  'DELETE FROM post_exp_rewards WHERE user_id = ?',
];

// C 类：公开内容，仅当用户勾选「同时删除我发布的内容」时逻辑删除
const CONTENT_SOFT_DELETES = [
  ['posts', 'user_id'],
  ['comments', 'user_id'],
  ['confessions', 'user_id'],
  ['confession_comments', 'user_id'],
  ['campus_posts', 'author_user_id'],
  ['campus_post_comments', 'user_id'],
  ['trending_posts', 'user_id'],
  ['trending_post_comments', 'user_id'],
  ['marketplace_items', 'seller_user_id'],
  ['marketplace_item_comments', 'user_id'],
  ['materials', 'user_id'],
  ['course_reviews', 'created_by'],
  ['course_review_comments', 'user_id'],
  ['handbook_comments', 'user_id'],
  ['product_comments', 'user_id'],
  ['club_comments', 'user_id'],
];

// 无论是否删内容都要做的清理：联系方式、交易状态、合规记录去标识
const SCRUBS = [
  "UPDATE marketplace_items SET contact_wechat = NULL, contact_phone = NULL, contact_remark = NULL, status = 'sold' WHERE seller_user_id = ?",
  "UPDATE errands SET contact_info = '', status = 'done' WHERE owner_user_id = ?",
  `UPDATE shop_orders SET address_json = JSON_SET(address_json, '$.contact_name', '${DELETED_NAME}', '$.contact', '', '$.room', '') WHERE user_id = ?`,
  'UPDATE audit_logs SET ip = NULL, user_agent = NULL, meta = NULL WHERE user_id = ?',
  'UPDATE club_views SET viewer_user_id = NULL WHERE viewer_user_id = ?',
];

/**
 * 到期执行。单事务，失败整体回滚；已执行过或已撤销返回 false（可安全重试）。
 */
async function executeDeletion(userId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT id, email, avatar, deletion_delete_content FROM users
        WHERE id = ? AND deletion_completed_at IS NULL AND deletion_scheduled_at <= NOW() FOR UPDATE`,
      [userId]
    );
    const user = rows[0];
    if (!user) {
      await conn.rollback();
      return false;
    }

    for (const sql of COUNTER_FIXES) await run(conn, sql, [userId]);
    for (const sql of [...RELATION_DELETES, ...PRIVATE_DELETES]) {
      await run(conn, sql, Array(sql.split('?').length - 1).fill(userId));
    }
    if (user.email) await run(conn, 'DELETE FROM email_verification_codes WHERE email = ?', [user.email]);
    if (user.deletion_delete_content) {
      for (const [table, column] of CONTENT_SOFT_DELETES) {
        await run(conn, `UPDATE ${table} SET deleted_at = NOW() WHERE ${column} = ? AND deleted_at IS NULL`, [userId]);
      }
    }
    for (const sql of SCRUBS) await run(conn, sql, [userId]);

    // F：users 行保留（外键太多），个人字段清空，邮箱 / 学号释放给重新注册
    const suffix = crypto.randomBytes(4).toString('hex');
    const unusableHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    await conn.execute(
      `UPDATE users SET username = ?, nickname = ?, email = NULL, student_id = NULL, dorm_id = ?,
         college = NULL, grade = NULL, major = NULL, show_college = 0, show_grade = 0, show_major = 0,
         avatar = NULL, email_verified = 0, password_hash = ?, status = 'deactivated',
         deletion_scheduled_at = NULL, deletion_completed_at = NOW()
       WHERE id = ?`,
      [`${DELETED_NAME}_${suffix}`, DELETED_NAME, `DEL-${userId}-${suffix}`.slice(0, 21), unusableHash, userId]
    );
    await conn.execute(
      "INSERT INTO audit_logs (user_id, action, target_type, target_id) VALUES (?, 'ACCOUNT_DELETED', 'user', ?)",
      [userId, userId]
    );
    await conn.commit();
    return { avatar: user.avatar || null };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

/** 处理所有到期账号。单个失败不影响其它，下一轮重试。 */
async function runDueDeletions({ deleteFile } = {}) {
  let due;
  try {
    due = await query(
      'SELECT id FROM users WHERE deletion_completed_at IS NULL AND deletion_scheduled_at <= NOW() LIMIT 50'
    );
  } catch (error) {
    if (error?.code === 'ER_BAD_FIELD_ERROR') return 0; // 086 未执行
    throw error;
  }
  let done = 0;
  for (const { id } of due || []) {
    try {
      const result = await executeDeletion(id);
      if (!result) continue;
      done += 1;
      if (result.avatar && deleteFile) {
        await deleteFile(result.avatar).catch((e) => console.warn('[account-deletion] 头像删除失败', e.message));
      }
    } catch (error) {
      console.error(`[account-deletion] 账号 ${id} 执行失败，下一轮重试:`, error.message);
    }
  }
  return done;
}

module.exports = {
  COOLING_DAYS,
  getBlockers,
  requestDeletion,
  restoreAccount,
  executeDeletion,
  runDueDeletions,
  CONTENT_SOFT_DELETES,
};
