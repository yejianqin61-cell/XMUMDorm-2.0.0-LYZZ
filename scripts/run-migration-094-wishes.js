// 只跑 094（许愿池表）。可重复执行。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '094_wishes.sql'), 'utf8').replace(/^--.*$/gm, '');
  try {
    for (const statement of sql.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean)) await pool.query(statement);
    const [[row]] = await pool.query('SELECT COUNT(*) AS n FROM wishes');
    console.log(`094 完成：wishes 表就绪，现有 ${row.n} 条`);
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('094 失败:', err.message);
  process.exit(1);
});
