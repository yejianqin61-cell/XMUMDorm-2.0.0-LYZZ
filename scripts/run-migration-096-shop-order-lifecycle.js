// 只跑 096（订单付款期限、取消原因、退款状态，店铺联系方式）。可重复执行；只加列，不改已有数据。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '096_shop_order_lifecycle.sql'), 'utf8').replace(/^--.*$/gm, '');
  const conn = await pool.getConnection(); // @变量和 PREPARE 只在同一个连接里有效
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) await conn.query(statement);
    const [[row]] = await conn.query('SELECT COUNT(*) AS n, COUNT(pay_by) AS ready, (SELECT COUNT(contact) FROM shop_merchants) AS contacts FROM shop_orders');
    console.log(`096 完成：shop_orders 共 ${row.n} 张，其中 ${row.ready} 张有付款期限；${row.contacts} 家店填了联系方式`);
  } finally {
    conn.release();
    await pool.end();
  }
})().catch((err) => {
  console.error('096 失败:', err.message);
  process.exit(1);
});
