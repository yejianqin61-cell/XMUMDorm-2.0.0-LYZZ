// 只跑 095（配送时段的开始接单时间）。可重复执行；只加一列，不改已有数据。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '095_shop_slot_order_window.sql'), 'utf8').replace(/^--.*$/gm, '');
  const conn = await pool.getConnection(); // @变量和 PREPARE 只在同一个连接里有效
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) await conn.query(statement);
    const [[row]] = await conn.query('SELECT COUNT(*) AS n, COUNT(order_open_at) AS ready FROM shop_slots');
    console.log(`095 完成：shop_slots 共 ${row.n} 个时段，其中 ${row.ready} 个设了开始接单时间`);
  } finally {
    conn.release();
    await pool.end();
  }
})().catch((err) => {
  console.error('095 失败:', err.message);
  process.exit(1);
});
