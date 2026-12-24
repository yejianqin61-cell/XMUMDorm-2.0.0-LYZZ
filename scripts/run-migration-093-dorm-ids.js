// 只跑 093（DORM ID 换成六位数）。可重复执行；结束时报告还有几个账号没换。
const fs = require('fs');
const path = require('path');
const { pool } = require('../database');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '093_dorm_id_six_digits.sql'), 'utf8').replace(/^--.*$/gm, '');
  try {
    for (const statement of sql.split(';').map((s) => s.trim()).filter(Boolean)) await pool.query(statement);
    const [[left]] = await pool.query("SELECT COUNT(*) AS n FROM users WHERE status <> 'deactivated' AND dorm_id NOT REGEXP '^[0-9]{6}$'");
    const [[done]] = await pool.query('SELECT COUNT(*) AS n FROM user_dorm_id_backup');
    console.log(`093 完成：已备份旧号 ${done.n} 个，仍未换号 ${left.n} 个`);
    if (Number(left.n) > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
})().catch((err) => {
  console.error('093 失败:', err.message);
  process.exit(1);
});
