/**
 * 鉴权用的账号状态（#207）。
 *
 * 086 迁移还没跑的库上，查冷静期列会报 ER_BAD_FIELD_ERROR —— 此时退回只查 status，
 * 否则部署先于迁移会让所有登录态接口 503。
 */
async function loadAccountState(query, userId) {
  let rows;
  try {
    rows = await query('SELECT status, deletion_scheduled_at FROM users WHERE id = ? LIMIT 1', [userId]);
  } catch (error) {
    if (error?.code !== 'ER_BAD_FIELD_ERROR') throw error;
    console.error('users 缺少注销字段：请运行 scripts/run-migration-086-account-deletion.js');
    rows = await query('SELECT status FROM users WHERE id = ? LIMIT 1', [userId]);
  }
  if (!rows || rows.length !== 1) return null;
  return {
    status: rows[0].status,
    deactivated: rows[0].status === 'deactivated',
    pendingDeletion: Boolean(rows[0].deletion_scheduled_at),
  };
}

module.exports = { loadAccountState };
