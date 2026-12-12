/**
 * ============================================
 * md-pay 模块存储层（MelayuDuolingo 支付 / 权益）
 * ============================================
 *
 * 只使用 md_ 前缀的新表，**不读写本仓库任何已有表**。
 * 建表用 CREATE TABLE IF NOT EXISTS，并且在**首次用到时才惰性初始化**
 * （不进 server.js 启动流程，也不要求维护者手动跑迁移）。
 * 正式迁移脚本见 migrations/083_md_pay.sql（两边 schema 保持一致）。
 */

/** 建表语句：与 migrations/083_md_pay.sql 保持一致。 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS md_entitlements (
     cid VARCHAR(64) NOT NULL,
     plan VARCHAR(16) NOT NULL DEFAULT 'none',
     scope VARCHAR(1000) NOT NULL DEFAULT '*',
     expires_at BIGINT NOT NULL DEFAULT 0,
     code VARCHAR(64) NOT NULL DEFAULT '',
     source VARCHAR(16) NOT NULL DEFAULT '',
     updated_at BIGINT NOT NULL DEFAULT 0,
     PRIMARY KEY (cid)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 权益'`,
  `CREATE TABLE IF NOT EXISTS md_licenses (
     code VARCHAR(64) NOT NULL,
     plan VARCHAR(16) NOT NULL COMMENT '码里的档位缩写：ONCE / MON / SEM / YEAR / LIFE',
     scope VARCHAR(1000) NOT NULL DEFAULT '',
     grant_days INT NOT NULL DEFAULT 0,
     expires_at BIGINT NOT NULL DEFAULT 0,
     bound_cid VARCHAR(64) NOT NULL DEFAULT '',
     used_count INT NOT NULL DEFAULT 0,
     revoked TINYINT(1) NOT NULL DEFAULT 0,
     note VARCHAR(200) NOT NULL DEFAULT '',
     created_at BIGINT NOT NULL DEFAULT 0,
     updated_at BIGINT NOT NULL DEFAULT 0,
     PRIMARY KEY (code)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 兑换码'`,
  `CREATE TABLE IF NOT EXISTS md_trials (
     cid VARCHAR(64) NOT NULL,
     granted_at BIGINT NOT NULL DEFAULT 0,
     expires_at BIGINT NOT NULL DEFAULT 0,
     PRIMARY KEY (cid)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 试用记录（每个 cid 只能一次）'`,
  `CREATE TABLE IF NOT EXISTS md_orders (
     order_id VARCHAR(40) NOT NULL,
     cid VARCHAR(64) NOT NULL,
     plan VARCHAR(16) NOT NULL,
     scope VARCHAR(1000) NOT NULL DEFAULT '',
     amount DECIMAL(10,2) NOT NULL DEFAULT 0,
     tail INT NOT NULL DEFAULT 0,
     status VARCHAR(16) NOT NULL DEFAULT 'pending',
     channel VARCHAR(16) NOT NULL DEFAULT 'codepay',
     trade_no VARCHAR(64) NOT NULL DEFAULT '',
     created_at BIGINT NOT NULL DEFAULT 0,
     paid_at BIGINT NOT NULL DEFAULT 0,
     PRIMARY KEY (order_id),
     KEY idx_md_orders_cid (cid),
     KEY idx_md_orders_status (status, tail)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 支付订单'`,
  `CREATE TABLE IF NOT EXISTS md_free_usage (
     cid VARCHAR(64) NOT NULL,
     sid VARCHAR(191) NOT NULL,
     used_at BIGINT NOT NULL DEFAULT 0,
     PRIMARY KEY (cid, sid)
   ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='MelayuDuolingo 每句首评免费额度'`,
];

/**
 * 创建存储层（依赖注入 query，方便测试用假实现）。
 * @param {{ query: Function }} deps
 */
function createStore({ query }) {
  // 建表只做一次；失败后把缓存清掉，下次请求再试（不缓存失败）。
  let schemaPromise = null;

  async function ensureSchema() {
    if (!schemaPromise) {
      schemaPromise = (async () => {
        for (const sql of SCHEMA) await query(sql);
      })().catch((err) => {
        schemaPromise = null;
        throw err;
      });
    }
    return schemaPromise;
  }

  /** 读某个 cid 的权益记录；没有返回 null。 */
  async function getEntitlement(cid) {
    await ensureSchema();
    const rows = await query('SELECT * FROM md_entitlements WHERE cid = ?', [cid]);
    return rows && rows[0] ? rows[0] : null;
  }

  /** 写入 / 更新某个 cid 的权益。 */
  async function saveEntitlement(row) {
    await ensureSchema();
    await query(
      `INSERT INTO md_entitlements (cid, plan, scope, expires_at, code, source, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE plan = VALUES(plan), scope = VALUES(scope), expires_at = VALUES(expires_at),
                               code = VALUES(code), source = VALUES(source), updated_at = VALUES(updated_at)`,
      [row.cid, row.plan, row.scope || '*', Number(row.expiresAt) || 0, row.code || '', row.source || '', Number(row.updatedAt) || 0]
    );
    return row;
  }

  /** 读兑换码；没有返回 null。 */
  async function getLicense(code) {
    await ensureSchema();
    const rows = await query('SELECT * FROM md_licenses WHERE code = ?', [code]);
    return rows && rows[0] ? rows[0] : null;
  }

  /**
   * 核销兑换码：只在还没被绑定时绑定给 cid（避免并发重复核销）。
   * @returns {Promise<boolean>} true = 这次真的绑上了；false = 已被别人绑定
   */
  async function claimLicense(code, cid, scope, now) {
    await ensureSchema();
    const result = await query(
      `UPDATE md_licenses SET bound_cid = ?, scope = ?, used_count = used_count + 1, updated_at = ?
        WHERE code = ? AND bound_cid = ''`,
      [cid, scope || '', Number(now) || 0, code]
    );
    return !!(result && result.affectedRows);
  }

  /** 读试用记录；没有返回 null。 */
  async function getTrial(cid) {
    await ensureSchema();
    const rows = await query('SELECT * FROM md_trials WHERE cid = ?', [cid]);
    return rows && rows[0] ? rows[0] : null;
  }

  /**
   * 登记试用（每个 cid 只能一次）。
   * @returns {Promise<boolean>} true = 这次是首次登记
   */
  async function claimTrial(cid, grantedAt, expiresAt) {
    await ensureSchema();
    const result = await query(
      'INSERT IGNORE INTO md_trials (cid, granted_at, expires_at) VALUES (?, ?, ?)',
      [cid, Number(grantedAt) || 0, Number(expiresAt) || 0]
    );
    return !!(result && result.affectedRows);
  }

  /** 读某 cid 某句的免费额度首次使用时间；没有返回 0。 */
  async function getFreeUsage(cid, sid) {
    await ensureSchema();
    const rows = await query('SELECT used_at FROM md_free_usage WHERE cid = ? AND sid = ?', [cid, sid]);
    return rows && rows[0] ? Number(rows[0].used_at) || 0 : 0;
  }

  /** 记下某 cid 某句的免费额度已用。 */
  async function markFreeUsage(cid, sid, usedAt) {
    await ensureSchema();
    await query(
      `INSERT INTO md_free_usage (cid, sid, used_at) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE used_at = VALUES(used_at)`,
      [cid, sid, Number(usedAt) || 0]
    );
  }

  /** 建一笔订单。 */
  async function createOrder(order) {
    await ensureSchema();
    await query(
      `INSERT INTO md_orders (order_id, cid, plan, scope, amount, tail, status, channel, trade_no, created_at, paid_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, 0)`,
      [order.orderId, order.cid, order.plan, order.scope || '', Number(order.amount) || 0,
        Number(order.tail) || 0, order.status || 'pending', order.channel || 'codepay', Number(order.createdAt) || 0]
    );
    return order;
  }

  /** 删掉还没付款的订单（建单失败时回收金额尾数）。 */
  async function deleteOrder(orderId) {
    await ensureSchema();
    await query('DELETE FROM md_orders WHERE order_id = ? AND status = ?', [orderId, 'pending']);
  }

  /** 读订单；没有返回 null。 */
  async function getOrder(orderId) {
    await ensureSchema();
    const rows = await query('SELECT * FROM md_orders WHERE order_id = ?', [orderId]);
    return rows && rows[0] ? rows[0] : null;
  }

  /** 标记订单已发货（幂等：只有 pending 会被改）。 */
  async function markOrderPaid(orderId, tradeNo, paidAt) {
    await ensureSchema();
    const result = await query(
      `UPDATE md_orders SET status = 'paid', trade_no = ?, paid_at = ? WHERE order_id = ? AND status <> 'paid'`,
      [String(tradeNo || ''), Number(paidAt) || 0, orderId]
    );
    return !!(result && result.affectedRows);
  }

  /** 已被未完成订单占用的金额尾数。 */
  async function pendingTails() {
    await ensureSchema();
    const rows = await query('SELECT tail FROM md_orders WHERE status = ? AND tail > 0', ['pending']);
    return (rows || []).map((r) => Number(r.tail) || 0).filter(Boolean);
  }

  return {
    ensureSchema,
    getEntitlement,
    saveEntitlement,
    getLicense,
    claimLicense,
    getTrial,
    claimTrial,
    getFreeUsage,
    markFreeUsage,
    createOrder,
    deleteOrder,
    getOrder,
    markOrderPaid,
    pendingTails,
  };
}

module.exports = { createStore, SCHEMA };
